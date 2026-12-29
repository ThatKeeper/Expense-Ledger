//! Sincronización opcional entre equipos a través de un repositorio git privado.
//!
//! Está apagada hasta que la persona conecta un repositorio. Las descargas y subidas se hacen
//! sin bloquear la base; solo la combinación, que es local y rápida, la ocupa.
pub mod merge;
pub mod store;

use crate::{api::App, backup, db, error::{AppError, Result}, recurring, settings, subscriptions, transfer};
use merge::{Doc, Link, Row, Table};
use rusqlite::{params_from_iter, types::Value as Sql, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::HashSet, path::{Path, PathBuf}, sync::{Mutex, TryLockError}};
use store::{Push, Remote, Store};

/// Tablas compartidas y su clave, en orden de dependencia. Los avisos leídos y los datos de
/// demostración pertenecen a cada equipo.
pub const TABLES: &[(&str, &str)] = &[
    ("currencies", "code"), ("exchange_rates", "id"), ("accounts", "id"), ("categories", "id"), ("recurring_rules", "id"), ("subscriptions", "id"),
    ("transactions", "id"), ("subscription_payments", "id"), ("budgets", "id"), ("savings_goals", "id"), ("savings_contributions", "id"),
    ("financial_events", "id"), ("app_settings", "key"),
];
/// Ajustes propios de cada equipo.
const LOCAL_SETTINGS: &[&str] = &["backup_dir", "is_sidebar_collapsed", "is_compact"];

pub(crate) fn is_shared(table: &str, id: &str) -> bool {
    table != "app_settings" || !LOCAL_SETTINGS.contains(&id)
}

/// Lo que la sincronización necesita de quien aloja el núcleo: acceso a los datos y un lugar
/// seguro para el token.
pub trait Host {
    fn with(&self, f: &mut dyn FnMut(&mut App) -> Result<()>) -> Result<()>;
    fn token(&self) -> Result<Option<String>>;
    /// `None` lo elimina.
    fn set_token(&self, token: Option<&str>) -> Result<()>;
    fn url(&self, repo: &str) -> String {
        format!("https://github.com/{repo}.git")
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Config {
    /// `propietario/nombre`.
    pub repo: String,
    pub device: String,
    pub auto: bool,
    pub last_sync: Option<String>,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Choice {
    Merge,
    KeepLocal,
    KeepRemote,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Connect {
    repo: String,
    token: String,
    device: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Now {
    choice: Option<Choice>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Patch {
    device: Option<String>,
    auto: Option<bool>,
}

/// Admite `propietario/nombre` o la dirección de GitHub copiada del navegador.
pub fn parse_repo(s: &str) -> Result<String> {
    let bad = || AppError::invalid("repo", "Escribe el repositorio como usuario/nombre");
    let s = s.trim().trim_end_matches('/');
    let s = ["https://github.com/", "http://github.com/", "github.com/", "git@github.com:"].iter().find_map(|p| s.strip_prefix(p)).unwrap_or(s);
    let s = s.strip_suffix(".git").unwrap_or(s);
    let ok = |p: &str| (1..=100).contains(&p.len()) && !p.starts_with('.') && p.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b));
    match s.split_once('/') {
        Some((owner, name)) if ok(owner) && ok(name) => Ok(s.to_string()),
        _ => Err(bad()),
    }
}

fn device_name(s: &str) -> Result<String> {
    let s: String = s.trim().chars().filter(|c| !c.is_control()).collect();
    if (1..=60).contains(&s.chars().count()) { Ok(s) } else { Err(AppError::invalid("device", "Pon un nombre a este equipo, de hasta 60 caracteres")) }
}
fn default_device() -> String {
    ["COMPUTERNAME", "HOSTNAME"].iter().find_map(|k| std::env::var(k).ok()).and_then(|s| device_name(&s).ok()).unwrap_or_else(|| "Este equipo".into())
}

pub struct Sync {
    dir: PathBuf,
    busy: Mutex<()>,
}

impl Sync {
    pub fn new(data_dir: &Path) -> Self {
        Self { dir: data_dir.join("sync"), busy: Mutex::new(()) }
    }
    fn config(&self) -> Option<Config> {
        serde_json::from_slice(&std::fs::read(self.dir.join("config.json")).ok()?).ok()
    }
    fn save(&self, c: &Config) -> Result<()> {
        std::fs::create_dir_all(&self.dir)?;
        let tmp = self.dir.join("config.tmp");
        std::fs::write(&tmp, serde_json::to_vec_pretty(c)?)?;
        Ok(std::fs::rename(tmp, self.dir.join("config.json"))?)
    }
    fn status(&self) -> Value {
        match self.config() {
            Some(c) => json!({ "is_connected": true, "repo": c.repo, "device": c.device, "auto": c.auto, "last_sync": c.last_sync, "last_error": c.last_error }),
            None => json!({ "is_connected": false, "repo": "", "device": default_device(), "auto": true, "last_sync": null, "last_error": null }),
        }
    }

    pub fn call(&self, host: &dyn Host, cmd: &str, args: Value) -> Result<Value> {
        if cmd == "sync_status" {
            return Ok(self.status());
        }
        // Una sola operación a la vez: dos combinaciones cruzadas partirían de bases distintas.
        let _guard = match self.busy.try_lock() {
            Ok(g) => g,
            Err(TryLockError::Poisoned(p)) => p.into_inner(),
            Err(TryLockError::WouldBlock) => return Err(AppError::new("busy", "Ya hay una sincronización en curso")),
        };
        match cmd {
            "sync_connect" => {
                let a: Connect = serde_json::from_value(args)?;
                let c = Config { repo: parse_repo(&a.repo)?, device: device_name(&a.device)?, auto: true, ..Default::default() };
                let token = a.token.trim();
                if token.len() < 8 || token.len() > 500 || token.bytes().any(|b| b.is_ascii_whitespace() || b.is_ascii_control()) {
                    return Err(AppError::invalid("token", "Pega el token de acceso completo"));
                }
                let remote = Remote { url: host.url(&c.repo), token: token.into() };
                let git = self.dir.join("repo.git");
                // Otro repositorio no comparte historia con el anterior.
                if self.config().is_none_or(|old| old.repo != c.repo) && git.exists() {
                    std::fs::remove_dir_all(&git)?;
                }
                std::fs::create_dir_all(&self.dir)?;
                let store = Store::open(&git)?;
                store.ensure_private(&remote)?;
                if let Some(id) = store.fetch(&remote)? {
                    store.read(id)?;
                }
                host.set_token(Some(token))?;
                self.save(&c)?;
                Ok(self.status())
            }
            "sync_update" => {
                let a: Patch = serde_json::from_value(args)?;
                let mut c = self.config().ok_or_else(not_connected)?;
                if let Some(d) = a.device {
                    c.device = device_name(&d)?;
                }
                c.auto = a.auto.unwrap_or(c.auto);
                self.save(&c)?;
                Ok(self.status())
            }
            // No borra nada del repositorio ni de este equipo, solo el vínculo.
            "sync_disconnect" => {
                host.set_token(None)?;
                if self.dir.exists() {
                    std::fs::remove_dir_all(&self.dir)?;
                }
                Ok(self.status())
            }
            "sync_now" => {
                let a: Now = serde_json::from_value(args)?;
                let mut c = self.config().ok_or_else(not_connected)?;
                let result = host.token()?.ok_or_else(|| AppError::new("credentials", "Falta el token de GitHub en este equipo. Vuelve a conectar el repositorio")).and_then(|token| {
                    let remote = Remote { url: host.url(&c.repo), token };
                    run(host, &Store::open(&self.dir.join("repo.git"))?, &remote, &c.device, a.choice)
                });
                match &result {
                    Ok(v) if v["state"] == "synced" => (c.last_sync, c.last_error) = (Some(db::now()), None),
                    Ok(_) => c.last_error = Some("Elige qué datos conservar para terminar la primera sincronización".into()),
                    Err(e) => c.last_error = Some(e.message.clone()),
                }
                self.save(&c)?;
                result
            }
            _ => Err(AppError::new("unknown_command", "Operación desconocida")),
        }
    }
}
fn not_connected() -> AppError {
    AppError::new("not_connected", "No hay ningún repositorio conectado")
}

fn has_data(d: &Doc) -> bool {
    ["accounts", "savings_goals", "financial_events"].iter().any(|t| d.get(*t).is_some_and(|t| !t.is_empty()))
}
fn summary(d: &Doc) -> Value {
    let n = |t: &str| d.get(t).map_or(0, Table::len);
    json!({ "accounts": n("accounts"), "transactions": n("transactions"), "subscriptions": n("subscriptions") })
}
fn changed(a: &Doc, b: &Doc) -> usize {
    let empty = Table::new();
    TABLES.iter().map(|(t, _)| {
        let (a, b) = (a.get(*t).unwrap_or(&empty), b.get(*t).unwrap_or(&empty));
        b.iter().filter(|(k, v)| a.get(*k) != Some(v)).count() + a.keys().filter(|k| !b.contains_key(*k)).count()
    }).sum()
}

fn run(host: &dyn Host, store: &Store, remote: &Remote, device: &str, mut choice: Option<Choice>) -> Result<Value> {
    // En cada sincronización: el repositorio pudo hacerse público después de conectarlo.
    store.ensure_private(remote)?;
    let (mut received, mut conflicts, mut duplicates) = (0, 0, 0);
    for _ in 0..4 {
        let head = store.fetch(remote)?;
        let theirs = head.map(|id| store.read(id)).transpose()?.flatten();
        let base = store.base(head).map(|id| store.read(id)).transpose()?.flatten();
        let mut ready: Option<Doc> = None;
        let mut ask: Option<Value> = None;
        host.with(&mut |app| {
            if db::count(&app.conn, "SELECT count(*) FROM demo_records", [])? > 0 {
                return Err(AppError::conflict("Elimina los datos de demostración antes de sincronizar"));
            }
            let ours = snapshot(&app.conn)?;
            let Some(theirs) = &theirs else {
                ready = Some(ours);
                return Ok(());
            };
            let target = match choice {
                Some(Choice::KeepLocal) => ours.clone(),
                Some(Choice::KeepRemote) => theirs.clone(),
                None if base.is_none() && has_data(&ours) && has_data(theirs) && ours != *theirs => {
                    ask = Some(json!({ "state": "choose", "local": summary(&ours), "remote": summary(theirs) }));
                    return Ok(());
                }
                _ => {
                    let m = merge::merge(base.as_ref().unwrap_or(&Doc::new()), &ours, theirs, &links(&app.conn)?)
                        .map_err(|what| AppError::new("merge", format!("No se pudieron combinar los datos: falta {what}")))?;
                    conflicts += m.conflicts;
                    duplicates += m.duplicates;
                    m.doc
                }
            };
            if target != ours {
                backup::create(&app.conn, &app.backup_dir()?, true)?;
                app.write(|c| replace(c, &target)).map_err(|e| AppError::new("merge", format!("Los cambios de los dos equipos no se pueden combinar ({}). No se ha modificado nada", e.message)))?;
                let now = snapshot(&app.conn)?;
                received += changed(&ours, &now);
                ready = Some(now);
            } else {
                ready = Some(ours);
            }
            // Desde aquí lo común es lo descargado, aunque la subida falle.
            head.map_or(Ok(()), |id| store.set_base(id))
        })?;
        if let Some(a) = ask {
            return Ok(a);
        }
        // La elección solo vale para el primer encuentro; si hay que repetir, se combina.
        choice = None;
        let doc = ready.unwrap_or_default();
        let done = |sent: usize| json!({ "state": "synced", "received": received, "sent": sent, "conflicts": conflicts, "duplicates": duplicates });
        if theirs.as_ref() == Some(&doc) {
            return Ok(done(0));
        }
        let sent = changed(theirs.as_ref().unwrap_or(&Doc::new()), &doc);
        let id = store.commit(&doc, head, device)?;
        if let Push::Done = store.push(remote, id)? {
            store.set_base(id)?;
            return Ok(done(sent));
        }
    }
    Err(AppError::new("sync", "El otro equipo está sincronizando a la vez. Vuelve a intentarlo en un momento"))
}

pub fn snapshot(conn: &Connection) -> Result<Doc> {
    let mut doc = Doc::new();
    for (t, pk) in TABLES {
        let mut st = conn.prepare_cached(&format!("SELECT * FROM {t}"))?;
        let names: Vec<String> = st.column_names().into_iter().map(str::to_string).collect();
        let mut rs = st.query([])?;
        let mut rows = Table::new();
        while let Some(r) = rs.next()? {
            let mut m = Row::new();
            for (i, n) in names.iter().enumerate() {
                m.insert(n.clone(), match r.get::<_, Sql>(i)? {
                    Sql::Integer(x) => x.into(),
                    Sql::Text(x) => x.into(),
                    Sql::Null | Sql::Real(_) | Sql::Blob(_) => Value::Null,
                });
            }
            let id = m[*pk].as_str().unwrap_or("").to_string();
            if is_shared(t, &id) {
                rows.insert(id, m);
            }
        }
        doc.insert(t.to_string(), rows);
    }
    Ok(doc)
}

fn links(conn: &Connection) -> Result<Vec<Link>> {
    let mut out = Vec::new();
    for (t, _) in TABLES {
        for r in db::rows(conn, &format!("PRAGMA foreign_key_list({t})"), [])? {
            let s = |k: &str| r[k].as_str().unwrap_or("").to_string();
            out.push(Link { table: t.to_string(), column: s("from"), target: s("table"), nullable: s("on_delete") == "SET NULL" });
        }
    }
    Ok(out)
}

/// Sustituye las tablas compartidas dentro de la transacción de quien llama.
fn replace(conn: &Connection, doc: &Doc) -> Result<()> {
    conn.execute_batch("PRAGMA defer_foreign_keys = ON")?;
    for (t, pk) in TABLES.iter().rev() {
        let keep = if *t == "app_settings" { format!(" WHERE {pk} NOT IN ('{}')", LOCAL_SETTINGS.join("','")) } else { String::new() };
        conn.execute(&format!("DELETE FROM {t}{keep}"), [])?;
    }
    let bad = |t: &str| AppError::new("sync", format!("«{t}» contiene un valor no válido"));
    for (t, _) in TABLES {
        // Los nombres de columna solo se usan si existen en el esquema.
        let known: HashSet<String> = db::rows(conn, &format!("PRAGMA table_info({t})"), [])?.iter().filter_map(|c| c["name"].as_str().map(str::to_string)).collect();
        for r in doc.get(*t).into_iter().flat_map(|t| t.values()) {
            let cols: Vec<&String> = r.keys().filter(|k| known.contains(*k)).collect();
            let vals: Vec<Sql> = cols.iter().map(|k| match &r[*k] {
                Value::Null => Ok(Sql::Null),
                Value::Number(n) => n.as_i64().map(Sql::Integer).ok_or_else(|| bad(t)),
                Value::String(s) => Ok(Sql::Text(s.clone())),
                _ => Err(bad(t)),
            }).collect::<Result<_>>()?;
            let marks: Vec<String> = (1..=cols.len()).map(|i| format!("?{i}")).collect();
            let names: Vec<&str> = cols.iter().map(|s| s.as_str()).collect();
            conn.prepare_cached(&format!("INSERT INTO {t} ({}) VALUES ({})", names.join(","), marks.join(",")))?.execute(params_from_iter(vals))?;
        }
    }
    conn.execute("DELETE FROM app_settings WHERE key = 'default_account_id' AND json_extract(value, '$') NOT IN (SELECT id FROM accounts)", [])?;
    subscriptions::skip_paid_cycles(conn)?;
    recurring::skip_posted(conn)?;
    settings::load(conn)?;
    transfer::check_integrity(conn)
}
