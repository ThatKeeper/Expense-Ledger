//! Sirve los mismos comandos que la ventana de Tauri en 127.0.0.1:4180, solo para
//! desarrollo y pruebas E2E. Los diálogos de archivo se sustituyen por rutas fijas dentro
//! de la carpeta de datos (`exports/` e `import.csv` / `import.json`).
use finance_core::{api::App, backup, AppError};
use serde_json::{json, Value};
use std::{io::Read, path::PathBuf};
use tiny_http::{Header, Response, Server};

fn run(app: &mut App, cmd: &str, args: Value) -> Result<Value, AppError> {
    let dir = app.data_dir.clone();
    match cmd {
        "export_file" => {
            let f = app.export(args)?;
            std::fs::create_dir_all(dir.join("exports"))?;
            let p = dir.join("exports").join(f.name);
            std::fs::write(&p, f.bytes)?;
            Ok(json!(p.to_string_lossy()))
        }
        "import_file" => {
            let kind = args["kind"].as_str().unwrap_or("").to_string();
            let bytes = std::fs::read(dir.join(format!("import.{}", if kind == "json" { "json" } else { "csv" })))?;
            app.import(&kind, &bytes)
        }
        "backup_restore_file" => app.restore(&dir.join(format!("external.{}", backup::EXT))),
        "backup_choose_dir" => app.set_backup_dir(Some(&dir.join("otra-carpeta"))),
        "backup_reset_dir" => app.set_backup_dir(None),
        "open_subscription_url" => Ok(json!(app.subscription_url(args["id"].as_str().unwrap_or(""))?)),
        "open_backup_dir" | "deliver_notifications" => Ok(json!({})),
        _ => app.call(cmd, args),
    }
}

fn main() {
    let dir = std::env::var_os("FINANCE_DESK_DATA").map_or_else(|| PathBuf::from(".dev-data"), PathBuf::from);
    let mut app = App::open(&dir).expect("abrir la base de datos");
    let port = std::env::var("FINANCE_DESK_PORT").unwrap_or_else(|_| "4180".into());
    let server = Server::http(format!("127.0.0.1:{port}")).expect("puerto libre");
    println!("Datos en {}", dir.display());
    for mut req in server.incoming_requests() {
        let mut body = String::new();
        let _ = req.as_reader().take(32 << 20).read_to_string(&mut body);
        let cmd = req.url().trim_start_matches("/api/").to_string();
        let args = serde_json::from_str(&body).unwrap_or(json!({}));
        let (status, out) = match run(&mut app, &cmd, args) {
            Ok(v) => (200, v),
            Err(e) => (422, serde_json::to_value(e).unwrap_or_default()),
        };
        let h = Header::from_bytes("Content-Type", "application/json").expect("cabecera");
        let _ = req.respond(Response::from_string(out.to_string()).with_status_code(status).with_header(h));
    }
}
