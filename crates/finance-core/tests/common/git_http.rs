//! Servidor git por HTTP para pruebas: `git http-backend` detrás de autenticación básica.
//! Se comporta como GitHub: `publico*.git` se lee sin identificarse y el resto pide el token.
use std::{io::Write, path::PathBuf, process::{Command, Stdio}, sync::Arc};
use tiny_http::{Header, Request, Response, Server};

#[allow(dead_code)] // el puente de desarrollo solo sirve; quien se identifica es la interfaz
pub const TOKEN: &str = "token-de-prueba";
// base64("x-access-token:token-de-prueba")
const BASIC: &str = "Basic eC1hY2Nlc3MtdG9rZW46dG9rZW4tZGUtcHJ1ZWJh";

pub fn init(root: &std::path::Path, name: &str) {
    let dir = root.join(name);
    let ok = |a: &[&str]| assert!(Command::new("git").args(a).stdout(Stdio::null()).stderr(Stdio::null()).status().unwrap().success(), "git {a:?}");
    let d = dir.to_str().unwrap();
    ok(&["init", "--bare", "-q", d]);
    ok(&["-C", d, "config", "http.receivepack", "true"]);
}

/// Atiende en segundo plano y devuelve el puerto.
pub fn serve(root: PathBuf, port: u16) -> u16 {
    let server = Arc::new(Server::http(format!("127.0.0.1:{port}")).expect("puerto libre"));
    let port = server.server_addr().to_ip().unwrap().port();
    for _ in 0..4 {
        let (server, root) = (server.clone(), root.clone());
        std::thread::spawn(move || {
            while let Ok(r) = server.recv() {
                handle(r, &root);
            }
        });
    }
    port
}

fn handle(mut req: Request, root: &std::path::Path) {
    let head = |r: &Request, k: &str| r.headers().iter().find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(k)).map(|h| h.value.to_string());
    let url = req.url().to_string();
    let (path, query) = url.split_once('?').unwrap_or((&url, ""));
    let auth = head(&req, "Authorization");
    if auth.as_deref() != Some(BASIC) && !(path.starts_with("/publico") && !query.contains("receive-pack") && !path.contains("receive-pack")) {
        let h = Header::from_bytes("WWW-Authenticate", "Basic realm=\"git\"").unwrap();
        let _ = req.respond(Response::from_string("").with_status_code(401).with_header(h));
        return;
    }
    let mut body = Vec::new();
    let _ = req.as_reader().read_to_end(&mut body);
    let mut child = Command::new("git").arg("http-backend")
        .env("GIT_PROJECT_ROOT", root).env("GIT_HTTP_EXPORT_ALL", "1").env("REMOTE_USER", "prueba")
        .env("PATH_INFO", path).env("QUERY_STRING", query).env("REQUEST_METHOD", req.method().to_string())
        .env("CONTENT_TYPE", head(&req, "Content-Type").unwrap_or_default()).env("CONTENT_LENGTH", body.len().to_string())
        .env("HTTP_CONTENT_ENCODING", head(&req, "Content-Encoding").unwrap_or_default())
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().expect("git http-backend");
    let mut stdin = child.stdin.take().unwrap();
    let w = std::thread::spawn(move || drop(stdin.write_all(&body)));
    let out = child.wait_with_output().unwrap().stdout;
    let _ = w.join();
    let cut = out.windows(4).position(|w| w == b"\r\n\r\n").unwrap_or(0);
    let (mut status, mut headers) = (200, Vec::new());
    for l in String::from_utf8_lossy(&out[..cut]).lines() {
        let Some((k, v)) = l.split_once(": ") else { continue };
        if k == "Status" {
            status = v[..3].parse().unwrap_or(500);
        } else {
            headers.push(Header::from_bytes(k, v).unwrap());
        }
    }
    let mut res = Response::from_data(out.get(cut + 4..).unwrap_or_default().to_vec()).with_status_code(status);
    headers.into_iter().for_each(|h| res.add_header(h));
    let _ = req.respond(res);
}
