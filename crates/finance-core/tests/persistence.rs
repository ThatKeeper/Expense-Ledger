//! Persistencia, copias, exportación, importación, informes y datos de demostración.
mod common;
use common::*;
use finance_core::{db, App};
use serde_json::{json, Value};

fn seed(t: &mut T) -> (String, String) {
    let a = t.account("Banco", "DOP", 100_000);
    t.rate("USD", "DOP", "60", "2026-01-01");
    t.tx("income", &a, 50_000, "2026-03-01", Some("cat-salario"));
    t.ok("transaction_save", json!({ "type": "expense", "description": "=Café, \"bar\"\nñandú", "amount_minor": 1_999, "account_id": a, "date": "2026-03-02", "category_id": "cat-alimentacion", "notes": "-5 puntos" }));
    let s = t.sub(&a, 1_000, "USD", "monthly", "2026-02-10", "2026-02-10");
    t.pay(&s, "2026-02-10");
    (a, s)
}
fn list(t: &mut T) -> Value {
    t.ok("transactions_list", json!({}))
}

#[test]
fn data_survives_reopening() {
    let mut t = T::new();
    let (a, s) = seed(&mut t);
    let (bal, tx, sub) = (t.balance(&a), list(&mut t), t.get_sub(&s));
    let mut t = t.reopen();
    assert_eq!((t.balance(&a), list(&mut t), t.get_sub(&s)), (bal, tx, sub));
    assert_eq!(db::user_version(&t.app.conn).unwrap(), db::schema_version());
}

#[test]
fn a_newer_database_is_refused() {
    let t = T::new();
    t.app.conn.execute_batch("PRAGMA user_version = 999").unwrap();
    let T { app, dir } = t;
    drop(app);
    assert_eq!(App::open(dir.path()).err().unwrap().code, "schema");
}

#[test]
fn backup_and_restore() {
    let mut t = T::new();
    let (a, _) = seed(&mut t);
    let before = (t.balance(&a), list(&mut t));
    let name = t.ok("backup_create", json!({}))["name"].clone();
    t.tx("expense", &a, 77_777, "2026-03-10", None);
    let safety = t.ok("backup_restore", json!({ "name": name }))["safety_copy"].clone();
    assert_eq!((t.balance(&a), list(&mut t)), before);
    t.tx("expense", &a, 1, "2026-03-10", None); // la base restaurada admite escrituras
    let mut t = t.reopen();
    assert_eq!(t.balance(&a), before.0 - 1);
    t.ok("backup_restore", json!({ "name": safety }));
    assert_eq!(t.balance(&a), before.0 - 77_777);
}

#[test]
fn invalid_backups_change_nothing() {
    let mut t = T::new();
    let (a, _) = seed(&mut t);
    let dir = t.app.backup_dir().unwrap();
    let good = t.ok("backup_create", json!({}))["name"].as_str().unwrap().to_string();
    std::fs::write(dir.join("texto.fdbackup"), "no soy una base de datos").unwrap();
    rusqlite::Connection::open(dir.join("ajena.fdbackup")).unwrap().execute_batch("CREATE TABLE x (y)").unwrap();
    let mut bytes = std::fs::read(dir.join(&good)).unwrap();
    let mid = bytes.len() / 2;
    bytes[mid..mid + 9000].fill(0xAB);
    std::fs::write(dir.join("rota.fdbackup"), bytes).unwrap();
    let bal = t.balance(&a);
    for n in ["texto.fdbackup", "ajena.fdbackup", "rota.fdbackup"] {
        assert_eq!(t.err("backup_restore", json!({ "name": n })).code, "backup", "{n}");
        assert_eq!(t.balance(&a), bal);
    }
    for n in ["../finance-desk.db", "no-existe.fdbackup", "/etc/passwd"] {
        assert_eq!(t.err("backup_restore", json!({ "name": n })).code, "not_found");
    }
}

#[test]
fn full_export_round_trip() {
    let mut t = T::new();
    let (a, s) = seed(&mut t);
    let file = t.app.export(json!({ "what": "full" })).unwrap();
    let mut u = T::new();
    u.account("Otra", "DOP", 5);
    u.app.import("json", &file.bytes).unwrap();
    assert_eq!((u.balance(&a), list(&mut u), u.get_sub(&s)), (t.balance(&a), list(&mut t), t.get_sub(&s)));
    assert_eq!(u.count("SELECT count(*) FROM accounts"), 1);
    // Tras importar siguen vigentes las protecciones contra duplicados.
    assert_eq!(u.err("subscription_pay", json!({ "subscription_id": s, "due_date": "2026-02-10", "paid_date": "2026-02-10" })).code, "conflict");
}

#[test]
fn a_bad_import_is_rolled_back() {
    let mut t = T::new();
    let (a, _) = seed(&mut t);
    let good: Value = serde_json::from_slice(&t.app.export(json!({ "what": "full" })).unwrap().bytes).unwrap();
    let bal = t.balance(&a);
    let mut orphan = good.clone();
    orphan["tables"]["transactions"][0]["category_id"] = json!("no-existe");
    let mut negative = good.clone();
    negative["tables"]["transactions"][0]["amount_minor"] = json!(-5);
    let mut tampered = good.clone();
    tampered["tables"]["subscription_payments"][0]["account_amount_minor"] = json!(1);
    let mut newer = good.clone();
    newer["schema_version"] = json!(99);
    for x in [orphan, negative, tampered, newer, json!({ "format": "otro" })] {
        assert!(t.app.import("json", &serde_json::to_vec(&x).unwrap()).is_err());
        assert_eq!((t.balance(&a), t.count("SELECT count(*) FROM transactions")), (bal, 3));
    }
}

#[test]
fn csv_round_trip_without_duplicates() {
    let mut t = T::new();
    let (a, _) = seed(&mut t);
    let csv = t.app.export(json!({ "what": "transactions", "format": "csv", "filter": {} })).unwrap().bytes;
    assert!(String::from_utf8_lossy(&csv).contains("'=Café")); // fórmula neutralizada
    let r = t.app.import("csv", &csv).unwrap();
    assert_eq!((r["added"].as_i64(), r["skipped"].as_i64()), (Some(0), Some(3)));
    let mut u = T::new();
    let b = u.account("banco", "DOP", 100_000);
    assert_eq!(u.app.import("csv", &csv).unwrap()["added"], 3);
    assert_eq!(u.balance(&b), t.balance(&a));
    let l = u.ok("transactions_list", json!({ "search": "ñandú" }));
    assert_eq!((l["items"][0]["description"].as_str(), l["items"][0]["notes"].as_str()), (Some("=Café, \"bar\"\nñandú"), Some("-5 puntos")));
}

#[test]
fn handwritten_csv_is_atomic_and_explains_errors() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 0);
    let bad = "fecha;tipo;cantidad;cuenta;categoria\n2026-03-01;gasto;10.50;Banco;alimentacion\n2026-03-02;gasto;1.005;Banco;\n2026-03-03;gasto;5;Nadie;\n";
    let e = t.app.import("csv", bad.as_bytes()).unwrap_err();
    assert!(e.message.contains("Fila 3") && e.message.contains("Fila 4"), "{}", e.message);
    assert_eq!(t.balance(&a), 0);
    let good = "fecha,tipo,cantidad,cuenta\n2026-03-01,gasto,10.50,Banco\n2026-03-01,gasto,10.50,Banco\n";
    assert_eq!(t.app.import("csv", good.as_bytes()).unwrap()["added"], 2); // dos compras iguales son legítimas
    assert_eq!(t.app.import("csv", good.as_bytes()).unwrap()["skipped"], 2); // reimportar el archivo no duplica
    assert_eq!(t.balance(&a), -2_100);
}

#[test]
fn every_report_exports_in_every_format() {
    let mut t = T::new();
    t.ok("demo_load", json!({}));
    for kind in ["monthly_summary", "annual_summary", "income_expense", "expenses_by_category", "balance_evolution", "subscription_history", "recurring_costs", "budget_progress"] {
        let req = json!({ "kind": kind, "from": "2025-10-01", "to": "2026-03-31" });
        let r = t.ok("report", req.clone());
        assert!(!r["title"].as_str().unwrap().is_empty() && !r["kpis"].as_array().unwrap().is_empty());
        assert!(r["tables"].as_array().unwrap().iter().any(|t| !t["rows"].as_array().unwrap().is_empty()), "{kind}");
        for f in ["pdf", "csv", "json"] {
            let file = t.app.export(json!({ "what": "report", "format": f, "report": req })).unwrap();
            assert!(file.bytes.len() > 200);
            assert_eq!(f == "pdf", file.bytes.starts_with(b"%PDF-1.4"));
        }
    }
    assert!(t.app.export(json!({ "what": "report", "format": "exe", "report": { "kind": "recurring_costs", "from": "2026-01-01", "to": "2026-01-31" } })).is_err());
}

#[test]
fn reports_agree_with_overview() {
    let mut t = T::new();
    t.ok("demo_load", json!({}));
    let o = t.overview("2026-02-01", "2026-02-28");
    let r = t.ok("report", json!({ "kind": "monthly_summary", "from": "2026-02-01", "to": "2026-02-28" }));
    assert_eq!(r["kpis"][0]["value"]["v"]["minor"], o["current"]["income"]["minor"]);
    assert_eq!(r["kpis"][1]["value"]["v"]["minor"], o["current"]["expense"]["minor"]);
    let b = t.ok("report", json!({ "kind": "balance_evolution", "from": "2026-03-01", "to": "2026-03-31" }));
    assert_eq!(b["kpis"][1]["value"]["v"]["minor"], o["balance"]["total"]["minor"]);
}

#[test]
fn demo_data_is_consistent_and_fully_removable() {
    let mut t = T::new();
    let clean = |t: &T| -> Vec<i64> { ["accounts", "transactions", "subscriptions", "subscription_payments", "budgets", "savings_goals", "savings_contributions", "recurring_rules", "financial_events", "exchange_rates", "demo_records"]
        .iter().map(|x| t.count(&format!("SELECT count(*) FROM {x}"))).collect() };
    let empty = clean(&t);
    assert_eq!(t.ok("demo_load", json!({}))["is_loaded"], true);
    assert_eq!(t.err("demo_load", json!({})).code, "conflict");
    finance_core::transfer::check_integrity(&t.app.conn).unwrap();
    let a = t.ok("accounts_list", json!({}))[0]["id"].as_str().unwrap().to_string();
    t.tx("expense", &a, 100, "2026-03-10", None);
    assert_eq!(t.ok("demo_status", json!({}))["added_transactions"], 1);
    t.ok("demo_clear", json!({}));
    assert_eq!(clean(&t), empty);
}

#[test]
fn settings_are_validated_and_partial() {
    let mut t = T::new();
    assert_eq!(t.err("settings_update", json!({ "theme": "neon" })).code, "validation");
    assert_eq!(t.err("settings_update", json!({ "backup_dir": "/etc" })).field, Some("backup_dir"));
    assert_eq!(t.err("settings_update", json!({ "primary_currency": "XXX" })).field, Some("primary_currency"));
    t.ok("settings_update", json!({ "theme": "light", "number_format": "point" }));
    let mut t = t.reopen();
    let s = t.ok("settings_get", json!({}));
    assert_eq!((s["theme"].as_str(), s["date_format"].as_str()), (Some("light"), Some("dd/mm/yyyy")));
}
