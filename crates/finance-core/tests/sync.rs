//! Sincronización entre dos equipos contra un servidor git real con autenticación.
mod common;
#[path = "common/git_http.rs"]
mod git_http;
use common::*;
use finance_core::{sync::{Host, Sync}, App, AppError};
use serde_json::{json, Value};
use std::{path::PathBuf, process::Command, sync::Mutex};
use tempfile::TempDir;

struct Server {
    root: TempDir,
    port: u16,
}
impl Server {
    fn new() -> Self {
        let root = tempfile::tempdir().unwrap();
        for r in ["privado.git", "publico.git", "otro.git"] {
            git_http::init(root.path(), r);
        }
        let port = git_http::serve(root.path().to_path_buf(), 0);
        Self { root, port }
    }
    fn git(&self, args: &[&str]) -> String {
        let out = Command::new("git").arg("-C").arg(self.root.path().join("privado.git")).args(args).output().unwrap();
        String::from_utf8(out.stdout).unwrap()
    }
}

/// Un equipo: su aplicación, su almacén de credenciales y su estado de sincronización.
struct Pc {
    t: Mutex<T>,
    token: Mutex<Option<String>>,
    port: Mutex<u16>,
    sync: Sync,
}
impl Host for Pc {
    fn with(&self, f: &mut dyn FnMut(&mut App) -> Result<(), AppError>) -> Result<(), AppError> {
        f(&mut self.t.lock().unwrap().app)
    }
    fn token(&self) -> Result<Option<String>, AppError> {
        Ok(self.token.lock().unwrap().clone())
    }
    fn set_token(&self, t: Option<&str>) -> Result<(), AppError> {
        *self.token.lock().unwrap() = t.map(str::to_string);
        Ok(())
    }
    fn url(&self, repo: &str) -> String {
        format!("http://127.0.0.1:{}/{}.git", self.port.lock().unwrap(), repo.split_once('/').unwrap().1)
    }
}
impl Pc {
    fn new(s: &Server) -> Self {
        let t = T::new();
        let sync = Sync::new(t.dir.path());
        Self { t: Mutex::new(t), token: Mutex::new(None), port: Mutex::new(s.port), sync }
    }
    fn call(&self, cmd: &str, args: Value) -> Result<Value, AppError> {
        self.sync.call(self, cmd, args)
    }
    fn connect(&self, repo: &str, token: &str) -> Result<Value, AppError> {
        self.call("sync_connect", json!({ "repo": repo, "token": token, "device": "PC" }))
    }
    #[track_caller]
    fn sync(&self) -> Value {
        let v = self.call("sync_now", json!({})).unwrap();
        assert_eq!(v["state"], "synced", "{v}");
        v
    }
    fn app<R>(&self, f: impl FnOnce(&mut T) -> R) -> R {
        f(&mut self.t.lock().unwrap())
    }
    fn data(&self) -> finance_core::sync::merge::Doc {
        self.app(|t| finance_core::sync::snapshot(&t.app.conn).unwrap())
    }
}
/// Dos equipos conectados que parten de los mismos datos: una cuenta y una suscripción.
fn pair() -> (Server, Pc, Pc, String, String) {
    let s = Server::new();
    let (a, b) = (Pc::new(&s), Pc::new(&s));
    let (acc, sub) = a.app(|t| {
        let acc = t.account("Banco", "DOP", 100_000);
        let sub = t.sub(&acc, 1_000, "DOP", "monthly", "2026-01-10", "2026-03-10");
        (acc, sub)
    });
    for p in [&a, &b] {
        p.connect("yo/privado", git_http::TOKEN).unwrap();
        p.sync();
    }
    assert_eq!(a.data(), b.data());
    (s, a, b, acc, sub)
}
fn settle(a: &Pc, b: &Pc) {
    a.sync();
    b.sync();
    a.sync();
    assert_eq!(a.data(), b.data());
    for p in [a, b] {
        p.app(|t| finance_core::transfer::check_integrity(&t.app.conn).unwrap());
    }
}

#[test]
fn changes_travel_both_ways_and_history_is_kept() {
    let (s, a, b, acc, _) = pair();
    let old = a.app(|t| t.tx("expense", &acc, 500, "2026-03-01", None));
    settle(&a, &b);
    a.app(|t| t.tx("expense", &acc, 1_000, "2026-03-02", None));
    b.app(|t| {
        t.tx("income", &acc, 7_000, "2026-03-03", Some("cat-salario"));
        t.ok("transaction_delete", json!({ "id": old }));
    });
    settle(&a, &b);
    assert_eq!(a.app(|t| t.balance(&acc)), 106_000);
    assert_eq!(b.app(|t| t.balance(&acc)), 106_000);
    // Sin cambios no se crean commits.
    let n = s.git(&["rev-list", "--count", "main"]);
    a.sync();
    b.sync();
    assert_eq!(s.git(&["rev-list", "--count", "main"]), n);
    assert_eq!(s.git(&["fsck", "--full"]).trim(), "");
}

#[test]
fn different_fields_of_one_record_are_combined() {
    let (_s, a, b, _acc, sub) = pair();
    let edit = |t: &mut T, k: &str, v: Value| {
        let s = t.get_sub(&sub);
        let mut o = json!({});
        for f in ["id", "name", "price_minor", "currency", "frequency", "start_date", "next_due_date", "account_id", "category_id", "color", "icon", "notes"] {
            o[f] = s[f].clone();
        }
        o[k] = v;
        t.ok("subscription_save", o);
    };
    a.app(|t| edit(t, "price_minor", json!(2_500)));
    b.app(|t| {
        t.pay(&sub, "2026-03-10");
        edit(t, "notes", json!("Plan familiar"));
    });
    settle(&a, &b);
    let s = a.app(|t| t.get_sub(&sub));
    assert_eq!((s["price_minor"].clone(), s["notes"].clone(), s["next_due_date"].clone()), (json!(2_500), json!("Plan familiar"), json!("2026-04-10")));
}

#[test]
fn a_contradiction_keeps_the_latest_edit_and_is_reported() {
    let (_s, a, b, acc, _) = pair();
    let name = |t: &mut T, n: &str| t.ok("account_save", json!({ "id": acc, "name": n, "type": "bank", "currency": "DOP", "initial_balance_minor": 100_000, "color": "#338ced", "icon": "landmark" }));
    a.app(|t| name(t, "Primero"));
    std::thread::sleep(std::time::Duration::from_millis(5));
    b.app(|t| name(t, "Segundo"));
    b.sync();
    assert_eq!(a.sync()["conflicts"], 1);
    settle(&a, &b);
    assert_eq!(a.data()["accounts"][&acc]["name"], "Segundo");
}

#[test]
fn the_same_payment_on_both_computers_counts_once() {
    let (_s, a, b, acc, sub) = pair();
    let rule = a.app(|t| id(t.ok("recurring_save", json!({ "type": "income", "description": "Salario", "amount_minor": 9_000, "account_id": acc, "frequency": "", "pay_days": "15,31", "next_date": "2026-02-28", "is_auto": true }))));
    settle(&a, &b);
    for p in [&a, &b] {
        p.app(|t| {
            t.pay(&sub, "2026-03-10");
            assert_eq!(t.ok("recurring_run_due", json!({}))["posted"], 2);
        });
    }
    b.app(|t| t.ok("subscription_pay", json!({ "subscription_id": sub, "due_date": "2026-04-10", "paid_date": "2026-03-15" })));
    settle(&a, &b);
    assert_eq!(a.app(|t| t.balance(&acc)), 100_000 + 18_000 - 2_000);
    assert_eq!(a.app(|t| t.get_sub(&sub))["next_due_date"], "2026-05-10");
    assert_eq!(a.data()["recurring_rules"][&rule]["next_date"], "2026-03-31");
}

#[test]
fn something_deleted_here_but_used_there_is_recovered() {
    let (_s, a, b, acc, _) = pair();
    let cat = a.app(|t| id(t.ok("category_save", json!({ "name": "Mascotas", "kind": "expense", "color": "#338ced", "icon": "paw" }))));
    let spare = a.app(|t| t.account("Efectivo", "DOP", 0));
    settle(&a, &b);
    a.app(|t| {
        t.ok("category_delete", json!({ "id": cat }));
        t.ok("account_delete", json!({ "id": spare }));
    });
    b.app(|t| t.tx("expense", &spare, 300, "2026-03-05", Some(&cat)));
    // La misma categoría creada por separado en los dos equipos queda una sola vez.
    for p in [&a, &b] {
        p.app(|t| {
            let c = id(t.ok("category_save", json!({ "name": "Viajes", "kind": "expense", "color": "#338ced", "icon": "plane" })));
            t.tx("expense", &acc, 100, "2026-03-06", Some(&c));
        });
    }
    settle(&a, &b);
    assert_eq!(a.app(|t| t.balance(&spare)), -300);
    assert_eq!(a.data()["categories"].values().filter(|c| c["name"] == "Viajes").count(), 1);
    assert!(a.data()["categories"].contains_key(&cat));
}

#[test]
fn first_meeting_of_two_histories_asks_before_touching_anything() {
    let s = Server::new();
    let (a, b) = (Pc::new(&s), Pc::new(&s));
    let x = a.app(|t| t.account("Banco A", "DOP", 1));
    let y = b.app(|t| t.account("Banco B", "DOP", 2));
    a.connect("yo/privado", git_http::TOKEN).unwrap();
    a.sync();
    b.connect("yo/privado", git_http::TOKEN).unwrap();
    let before = b.data();
    let r = b.call("sync_now", json!({})).unwrap();
    assert_eq!((r["state"].clone(), r["remote"]["accounts"].clone()), (json!("choose"), json!(1)));
    assert_eq!(b.data(), before);
    b.call("sync_now", json!({ "choice": "merge" })).unwrap();
    assert_eq!(b.data()["accounts"].len(), 2);
    a.sync();
    assert_eq!(a.data(), b.data());
    // Sustituir por lo del repositorio deja antes una copia recuperable.
    let c = Pc::new(&s);
    let z = c.app(|t| t.account("Banco C", "DOP", 3));
    c.connect("yo/privado", git_http::TOKEN).unwrap();
    c.call("sync_now", json!({ "choice": "keep_remote" })).unwrap();
    assert_eq!(c.data(), a.data());
    let copy = c.app(|t| t.ok("backups_list", json!({}))[0]["name"].clone());
    c.app(|t| t.ok("backup_restore", json!({ "name": copy })));
    assert_eq!(c.data()["accounts"].keys().collect::<Vec<_>>(), [&z]);
    assert!(a.data()["accounts"].contains_key(&x) && a.data()["accounts"].contains_key(&y));
}

#[test]
fn public_foreign_or_unauthorised_repositories_are_refused() {
    let s = Server::new();
    let a = Pc::new(&s);
    a.app(|t| t.account("Banco", "DOP", 1));
    assert_eq!(a.connect("yo/publico", git_http::TOKEN).unwrap_err().code, "public");
    assert_eq!(a.connect("yo/privado", "token-equivocado").unwrap_err().code, "credentials");
    assert_eq!(a.connect("yo/no-existe", git_http::TOKEN).unwrap_err().code, "credentials");
    assert_eq!(a.connect("solo-nombre", git_http::TOKEN).unwrap_err().field, Some("repo"));
    assert_eq!(a.connect("yo/../otro", git_http::TOKEN).unwrap_err().field, Some("repo"));
    // Un repositorio con otro proyecto no se toca.
    let work = tempfile::tempdir().unwrap();
    let sh = |args: &[&str]| assert!(Command::new("git").arg("-C").arg(work.path()).args(["-c", "user.name=x", "-c", "user.email=x@x"]).args(args).output().unwrap().status.success());
    std::fs::write(work.path().join("main.rs"), "fn main() {}").unwrap();
    sh(&["init", "-q", "-b", "main"]);
    sh(&["add", "."]);
    sh(&["commit", "-qm", "x"]);
    sh(&["push", "-q", s.root.path().join("otro.git").to_str().unwrap(), "main"]);
    assert!(a.connect("yo/otro", git_http::TOKEN).unwrap_err().message.contains("otros archivos"));
    assert_eq!(a.call("sync_status", json!({})).unwrap()["is_connected"], false);
}

#[test]
fn offline_changes_wait_and_no_secret_leaves_the_vault() {
    let (s, a, b, acc, _) = pair();
    let good = *a.port.lock().unwrap();
    *a.port.lock().unwrap() = 1;
    a.app(|t| t.tx("expense", &acc, 1_234, "2026-03-04", None));
    assert_eq!(a.call("sync_now", json!({})).unwrap_err().code, "offline");
    assert!(a.call("sync_status", json!({})).unwrap()["last_error"].is_string());
    *a.port.lock().unwrap() = good;
    a.sync();
    b.sync();
    assert_eq!(b.app(|t| t.balance(&acc)), 98_766);
    let dir: PathBuf = a.app(|t| t.dir.path().to_path_buf());
    fn walk(d: &std::path::Path, f: &mut dyn FnMut(&std::path::Path)) {
        for e in std::fs::read_dir(d).unwrap().flatten() {
            if e.path().is_dir() { walk(&e.path(), f) } else { f(&e.path()) }
        }
    }
    let mut n = 0;
    walk(&dir, &mut |p| {
        n += 1;
        let raw = std::fs::read(p).unwrap();
        assert!(!raw.windows(git_http::TOKEN.len()).any(|w| w == git_http::TOKEN.as_bytes()), "{}", p.display());
    });
    assert!(n > 5);
    assert!(!s.git(&["show", "main:data/app_settings.json"]).contains("backup_dir"));
    // Desconectar no borra datos ni en el equipo ni en el repositorio.
    let before = a.data();
    a.call("sync_disconnect", json!({})).unwrap();
    assert_eq!((a.data(), a.token().unwrap()), (before, None));
    assert!(s.git(&["show", "main:data/accounts.json"]).contains("Banco"));
}

#[test]
fn demo_data_and_newer_versions_do_not_mix() {
    let (s, a, _b, _, _) = pair();
    let c = Pc::new(&s);
    c.app(|t| t.ok("demo_load", json!({})));
    c.connect("yo/privado", git_http::TOKEN).unwrap();
    assert!(c.call("sync_now", json!({})).unwrap_err().message.contains("demostración"));
    let work = tempfile::tempdir().unwrap();
    let origin = s.root.path().join("privado.git");
    let sh = |args: &[&str]| assert!(Command::new("git").arg("-C").arg(work.path()).args(["-c", "user.name=x", "-c", "user.email=x@x"]).args(args).output().unwrap().status.success(), "{args:?}");
    sh(&["clone", "-q", "-b", "main", origin.to_str().unwrap(), "."]);
    let meta = std::fs::read_to_string(work.path().join("finance-desk.json")).unwrap();
    std::fs::write(work.path().join("finance-desk.json"), meta.replace("\"schema_version\": 2", "\"schema_version\": 99")).unwrap();
    sh(&["commit", "-qam", "x"]);
    sh(&["push", "-q"]);
    let before = a.data();
    assert!(a.call("sync_now", json!({})).unwrap_err().message.contains("más reciente"));
    assert_eq!(a.data(), before);
}
