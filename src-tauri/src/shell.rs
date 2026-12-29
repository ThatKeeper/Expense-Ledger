//! Capa nativa: ventana, diálogos de archivo, avisos y enlaces. No contiene reglas
//! financieras; las rutas de archivo siempre proceden de un diálogo del sistema.
use finance_core::{api::App, backup, notifications, settings, sync::{self, Sync}, AppError};
use serde_json::{json, Value};
use std::{path::PathBuf, sync::{Mutex, MutexGuard}};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

type Res<T = Value> = Result<T, AppError>;
const MAX_IMPORT: u64 = 256 << 20;

/// Si la base de datos no abre, el error llega a la interfaz en vez de cerrar la ventana.
struct Core(Mutex<Result<App, AppError>>);

impl Core {
    fn lock(&self) -> MutexGuard<'_, Result<App, AppError>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn with<T>(&self, f: impl FnOnce(&mut App) -> Res<T>) -> Res<T> {
        match &mut *self.lock() {
            Ok(app) => f(app),
            Err(e) => Err(e.clone()),
        }
    }
}

/// El token de GitHub vive en el Administrador de credenciales de Windows, no en los datos.
fn vault() -> Res<keyring::Entry> {
    keyring::Entry::new("Finance Desk", "github-sync").map_err(vault_error)
}
fn vault_error(e: keyring::Error) -> AppError {
    AppError::new("vault", format!("No se pudo usar el almacén de credenciales del sistema: {e}"))
}

impl sync::Host for Core {
    fn with(&self, f: &mut dyn FnMut(&mut App) -> Res<()>) -> Res<()> {
        Core::with(self, f)
    }
    fn token(&self) -> Res<Option<String>> {
        match vault()?.get_password() {
            Ok(t) => Ok(Some(t)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(vault_error(e)),
        }
    }
    fn set_token(&self, token: Option<&str>) -> Res<()> {
        match token {
            Some(t) => vault()?.set_password(t).map_err(vault_error),
            None => match vault()?.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(e) => Err(vault_error(e)),
            },
        }
    }
}

fn native(e: impl std::fmt::Display) -> AppError {
    AppError::new("system", format!("El sistema no pudo completar la operación: {e}"))
}

#[tauri::command(async)]
fn call(core: State<Core>, cmd: String, args: Value) -> Res {
    core.with(|a| a.call(&cmd, args))
}

/// Sincronización con el repositorio privado. La red no bloquea el resto de comandos.
#[tauri::command(async)]
fn sync_call(core: State<Core>, sync: State<Sync>, cmd: String, args: Value) -> Res {
    sync.call(&*core, &cmd, args)
}

/// Abre en el navegador una de las dos páginas de GitHub que hacen falta para conectarse.
#[tauri::command(async)]
fn open_github(handle: AppHandle, page: String) -> Res {
    let url = match page.as_str() {
        "new_repo" => "https://github.com/new?visibility=private",
        "token" => "https://github.com/settings/personal-access-tokens/new",
        _ => return Err(AppError::new("unknown_command", "Página desconocida")),
    };
    handle.opener().open_url(url, None::<&str>).map_err(native)?;
    Ok(json!({}))
}

/// Genera el archivo y pide dónde guardarlo. Devuelve `null` si se cancela.
#[tauri::command(async)]
fn export_file(handle: AppHandle, core: State<Core>, args: Value) -> Res {
    let file = core.with(|a| a.export(args))?;
    let ext = file.name.rsplit('.').next().unwrap_or("").to_string();
    let picked = handle.dialog().file().set_title("Guardar exportación").set_file_name(&file.name).add_filter(ext.to_uppercase(), &[&ext]).blocking_save_file();
    let Some(path) = picked else { return Ok(Value::Null) };
    let path = path.into_path().map_err(native)?;
    std::fs::write(&path, file.bytes)?;
    Ok(json!(path.to_string_lossy()))
}

fn pick(handle: &AppHandle, title: &str, label: &str, ext: &str) -> Res<Option<PathBuf>> {
    let f = handle.dialog().file().set_title(title).add_filter(label, &[ext]).blocking_pick_file();
    f.map(|p| p.into_path().map_err(native)).transpose()
}

#[tauri::command(async)]
fn import_file(handle: AppHandle, core: State<Core>, kind: String) -> Res {
    let ext = if kind == "json" { "json" } else { "csv" };
    let Some(path) = pick(&handle, "Importar datos", &ext.to_uppercase(), ext)? else { return Ok(Value::Null) };
    if std::fs::metadata(&path)?.len() > MAX_IMPORT {
        return Err(AppError::new("import", "El archivo es demasiado grande (máximo 256 MB)"));
    }
    let bytes = std::fs::read(&path)?;
    core.with(|a| a.import(ext, &bytes))
}

#[tauri::command(async)]
fn backup_restore_file(handle: AppHandle, core: State<Core>) -> Res {
    let Some(path) = pick(&handle, "Restaurar copia de seguridad", "Copia de Finance Desk", backup::EXT)? else { return Ok(Value::Null) };
    core.with(|a| a.restore(&path))
}

#[tauri::command(async)]
fn backup_choose_dir(handle: AppHandle, core: State<Core>) -> Res {
    let Some(p) = handle.dialog().file().set_title("Carpeta de copias de seguridad").blocking_pick_folder() else { return Ok(Value::Null) };
    let p = p.into_path().map_err(native)?;
    core.with(|a| a.set_backup_dir(Some(&p)))
}

#[tauri::command(async)]
fn backup_reset_dir(core: State<Core>) -> Res {
    core.with(|a| a.set_backup_dir(None))
}

#[tauri::command(async)]
fn open_backup_dir(handle: AppHandle, core: State<Core>) -> Res {
    let dir = core.with(|a| a.backup_dir())?;
    std::fs::create_dir_all(&dir)?;
    handle.opener().open_path(dir.to_string_lossy(), None::<&str>).map_err(native)?;
    Ok(json!({}))
}

/// Abre la web guardada en una suscripción. La interfaz envía el id, nunca la dirección.
#[tauri::command(async)]
fn open_subscription_url(handle: AppHandle, core: State<Core>, id: String) -> Res {
    let url = core.with(|a| a.subscription_url(&id))?;
    handle.opener().open_url(url, None::<&str>).map_err(native)?;
    Ok(json!({}))
}

/// Muestra en el escritorio los avisos nuevos, una sola vez cada uno.
#[tauri::command(async)]
fn deliver_notifications(handle: AppHandle, core: State<Core>) -> Res {
    let fresh: Vec<Value> = core.with(|a| {
        if !settings::load(&a.conn)?.notifications.desktop {
            return Ok(vec![]);
        }
        let today = a.today();
        let list = notifications::list(&a.conn, today)?;
        Ok(list.into_iter().filter(|n| n["is_delivered"] == false && n["is_read"] == false).collect())
    })?;
    if fresh.is_empty() {
        return Ok(json!({}));
    }
    let show = |title: &str, body: &str| handle.notification().builder().title(title).body(body).show().map_err(native);
    if fresh.len() > 3 {
        let names: Vec<&str> = fresh.iter().take(3).filter_map(|n| n["title"].as_str()).collect();
        show(&format!("{} avisos en Finance Desk", fresh.len()), &names.join("\n"))?;
    } else {
        for n in &fresh {
            show(n["title"].as_str().unwrap_or(""), n["body"].as_str().unwrap_or(""))?;
        }
    }
    let keys: Vec<&Value> = fresh.iter().map(|n| &n["key"]).collect();
    core.with(|a| a.call("notifications_mark", json!({ "keys": keys, "state": "delivered" })))
}

pub fn run() {
    tauri::Builder::default()
        // Una sola instancia: dos ventanas no deben escribir a la vez en los mismos datos.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let dir = app.path().app_data_dir();
            app.manage(Sync::new(dir.as_deref().unwrap_or(std::path::Path::new("."))));
            let core = dir.map_err(native).and_then(|d| App::open(&d));
            app.manage(Core(Mutex::new(core)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            call, sync_call, open_github, export_file, import_file, backup_restore_file, backup_choose_dir, backup_reset_dir, open_backup_dir, open_subscription_url, deliver_notifications
        ])
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar Finance Desk");
}
