//! Copias de seguridad: archivos SQLite completos y verificados.
use crate::{db, error::{AppError, Result}, settings, transfer};
use rusqlite::{backup::Backup, Connection, OpenFlags};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

pub const EXT: &str = "fdbackup";
const KEEP_AUTO: usize = 10;

pub fn dir(conn: &Connection, data_dir: &Path) -> Result<PathBuf> {
    Ok(settings::load(conn)?.backup_dir.map(PathBuf::from).unwrap_or_else(|| data_dir.join("backups")))
}

/// Crea una copia coherente con `VACUUM INTO` y la comprueba antes de darla por buena.
pub fn create(conn: &Connection, dir: &Path, auto: bool) -> Result<Value> {
    std::fs::create_dir_all(dir).map_err(|e| AppError::new("io", format!("No se pudo crear la carpeta de copias: {e}")))?;
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S-%3f");
    let name = format!("{}-{stamp}.{EXT}", if auto { "auto" } else { "finance-desk" });
    let path = dir.join(&name);
    let target = path.to_str().ok_or_else(|| AppError::new("io", "La ruta de la carpeta de copias contiene caracteres no admitidos"))?;
    conn.execute("VACUUM INTO ?1", [target])?;
    if let Err(e) = inspect(&path) {
        let _ = std::fs::remove_file(&path);
        return Err(e);
    }
    if auto {
        prune(dir);
    }
    Ok(json!({ "name": name, "path": target }))
}

/// Conserva las últimas copias automáticas. Nunca toca las manuales.
fn prune(dir: &Path) {
    let mut autos: Vec<PathBuf> = std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == EXT) && p.file_name().is_some_and(|n| n.to_string_lossy().starts_with("auto-"))).collect();
    autos.sort();
    for p in autos.iter().rev().skip(KEEP_AUTO) {
        let _ = std::fs::remove_file(p);
    }
}

pub fn list(dir: &Path) -> Vec<Value> {
    let mut out: Vec<Value> = std::fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|e| {
        let name = e.file_name().into_string().ok()?;
        let meta = e.metadata().ok().filter(|m| m.is_file() && name.ends_with(&format!(".{EXT}")))?;
        let at: chrono::DateTime<chrono::Utc> = meta.modified().ok()?.into();
        Some(json!({ "name": name, "size": meta.len(), "created_at": at.to_rfc3339(), "is_auto": name.starts_with("auto-") }))
    }).collect();
    out.sort_by(|a, b| b["created_at"].as_str().cmp(&a["created_at"].as_str()));
    out
}

/// Resuelve el nombre de una copia listada, sin permitir salir de la carpeta.
pub fn resolve(dir: &Path, name: &str) -> Result<PathBuf> {
    if name.contains(['/', '\\', ':']) || !name.ends_with(&format!(".{EXT}")) || !dir.join(name).is_file() {
        return Err(AppError::not_found("Copia"));
    }
    Ok(dir.join(name))
}

/// Abre la copia en solo lectura y comprueba formato, integridad y versión.
pub fn inspect(path: &Path) -> Result<Connection> {
    let bad = |m: &str| AppError::new("backup", m.to_string());
    let c = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX).map_err(|_| bad("No se pudo abrir la copia"))?;
    let app: i64 = c.query_row("PRAGMA application_id", [], |r| r.get(0)).map_err(|_| bad("El archivo no es una copia de Finance Desk"))?;
    if app != db::APPLICATION_ID {
        return Err(bad("El archivo no es una copia de Finance Desk"));
    }
    let ok: String = c.query_row("PRAGMA integrity_check", [], |r| r.get(0)).map_err(|_| bad("La copia está dañada"))?;
    if ok != "ok" {
        return Err(bad("La copia está dañada"));
    }
    if !(1..=db::schema_version()).contains(&db::user_version(&c)?) {
        return Err(bad("La copia procede de una versión más reciente de Finance Desk"));
    }
    Ok(c)
}

fn copy(src: &Connection, dst: &mut Connection) -> Result<()> {
    Ok(Backup::new(src, dst)?.run_to_completion(1000, std::time::Duration::ZERO, None)?)
}

/// Restaura una copia. Antes guarda el estado actual y, si la copia no supera las
/// comprobaciones, lo recupera.
pub fn restore(conn: &mut Connection, path: &Path, backups: &Path) -> Result<Value> {
    let src = inspect(path)?;
    let keep = settings::load(conn)?.backup_dir;
    let safety = create(conn, backups, true)?;
    let result = copy(&src, conn).and_then(|_| {
        db::migrate(conn)?;
        transfer::check_integrity(conn)?;
        settings::put(conn, "backup_dir", &json!(keep))
    });
    conn.flush_prepared_statement_cache();
    if let Err(e) = result {
        let previous = inspect(&backups.join(safety["name"].as_str().unwrap_or("")))?;
        copy(&previous, conn)?;
        return Err(e);
    }
    Ok(json!({ "safety_copy": safety["name"] }))
}
