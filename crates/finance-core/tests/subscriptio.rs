//! Frecuencias, pagos, duplicados e integración con el libro.
mod common;
use chrono::NaiveDate;
use common::*;
use finance_core::schedule::{previous, Frequency, Unit};
use rust_decimal::Decimal;
use serde_json::json;

fn d(s: &str) -> NaiveDate {
    s.parse().unwrap()
}
fn run(f: Frequency, start: &str, anchor: u32, n: usize) -> Vec<String> {
    let mut x = d(start);
    (0..n).map(|_| { x = f.next(x, anchor); x.to_string() }).collect()
}

#[test]
fn renewal_dates() {
    use Frequency::*;
    assert_eq!(run(Weekly, "2026-02-25", 25, 2), ["2026-03-04", "2026-03-11"]);
    assert_eq!(run(Monthly, "2026-01-31", 31, 4), ["2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31"]);
    assert_eq!(run(Monthly, "2023-12-31", 31, 2), ["2024-01-31", "2024-02-29"]);
    assert_eq!(run(Quarterly, "2025-11-30", 30, 2), ["2026-02-28", "2026-05-30"]);
    assert_eq!(run(Semiannual, "2025-08-31", 31, 2), ["2026-02-28", "2026-08-31"]);
    assert_eq!(run(Annual, "2024-02-29", 29, 4), ["2025-02-28", "2026-02-28", "2027-02-28", "2028-02-29"]);
    assert_eq!(run(Semimonthly, "2026-01-15", 15, 4), ["2026-01-30", "2026-02-15", "2026-02-28", "2026-03-15"]);
    assert_eq!(run(Semimonthly, "2026-01-31", 31, 4), ["2026-02-15", "2026-02-28", "2026-03-15", "2026-03-31"]);
    assert_eq!(run(Semimonthly, "2026-01-05", 5, 3), ["2026-01-20", "2026-02-05", "2026-02-20"]);
    assert_eq!(run(Custom(10, Unit::Day), "2026-02-25", 25, 1), ["2026-03-07"]);
    assert_eq!(run(Custom(2, Unit::Week), "2026-02-25", 25, 1), ["2026-03-11"]);
    assert_eq!(run(Custom(5, Unit::Month), "2025-09-30", 30, 1), ["2026-02-28"]);
    assert_eq!(run(Custom(2, Unit::Year), "2026-02-25", 25, 1), ["2028-02-25"]);
}

#[test]
fn equivalent_costs() {
    use Frequency::*;
    let p = Decimal::from(120);
    let m = |f: Frequency| f.monthly_cost(p).round_dp(2).to_string().parse::<f64>().unwrap();
    assert_eq!([m(Weekly), m(Semimonthly), m(Monthly), m(Quarterly), m(Semiannual), m(Annual)], [520.0, 240.0, 120.0, 40.0, 20.0, 10.0]);
    assert_eq!([m(Custom(30, Unit::Day)), m(Custom(4, Unit::Week)), m(Custom(2, Unit::Month)), m(Custom(2, Unit::Year))], [121.67, 130.0, 60.0, 5.0]);
    assert_eq!(Weekly.annual_cost(p), Decimal::from(6240));
}

#[test]
fn previous_periods() {
    let p = |a, b| { let (x, y) = previous(d(a), d(b)); (x.to_string(), y.to_string()) };
    assert_eq!(p("2026-03-01", "2026-03-31"), ("2026-02-01".into(), "2026-02-28".into()));
    assert_eq!(p("2026-01-01", "2026-12-31"), ("2025-01-01".into(), "2025-12-31".into()));
    assert_eq!(p("2026-03-09", "2026-03-15"), ("2026-03-02".into(), "2026-03-08".into()));
}

#[test]
fn paying_creates_payment_expense_and_advances() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 100_000);
    let s = t.sub(&a, 25_000, "DOP", "monthly", "2025-12-31", "2026-01-31");
    assert_eq!(t.get_sub(&s)["effective_status"], "expired");
    assert_eq!(t.get_sub(&s)["pending_cycles"], 2);
    let p = t.pay(&s, "2026-01-31");
    let x = t.ok("transaction_get", json!({ "id": p["transaction_id"] }));
    assert_eq!((x["source"].as_str(), x["subscription_id"].as_str(), x["payment_id"].as_str()), (Some("subscription"), Some(s.as_str()), p["id"].as_str()));
    assert_eq!((x["type"].as_str(), x["category_id"].as_str(), x["amount_minor"].as_i64()), (Some("expense"), Some("cat-tecnologia"), Some(25_000)));
    assert_eq!(t.balance(&a), 75_000);
    assert_eq!(t.get_sub(&s)["next_due_date"], "2026-02-28");
    t.pay(&s, "2026-02-28");
    assert_eq!(t.get_sub(&s)["next_due_date"], "2026-03-31"); // conserva el día 31
    assert_eq!(t.get_sub(&s)["effective_status"], "active");
}

#[test]
fn the_same_due_date_cannot_be_paid_twice() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 100_000);
    let s = t.sub(&a, 10_000, "DOP", "monthly", "2026-02-10", "2026-02-10");
    t.pay(&s, "2026-02-10");
    let again = json!({ "subscription_id": s, "due_date": "2026-02-10", "paid_date": "2026-02-11" });
    assert_eq!(t.err("subscription_pay", again).code, "conflict");
    assert_eq!((t.count("SELECT count(*) FROM transactions"), t.balance(&a)), (1, 90_000));
    // La restricción de la base de datos lo impide aunque fallara la validación.
    let direct = t.app.conn.execute(
        "INSERT INTO subscription_payments (id, subscription_id, due_date, amount_minor, currency, status, created_at, updated_at) VALUES ('x', ?1, '2026-02-10', 1, 'DOP', 'skipped', '', '')", [&s]);
    assert!(direct.is_err());
    assert_eq!(t.err("subscription_pay", json!({ "subscription_id": s, "due_date": "2026-04-10", "paid_date": "2026-03-10" })).field, Some("due_date"));
    assert_eq!(t.err("subscription_pay", json!({ "subscription_id": s, "due_date": "2026-03-10", "paid_date": "2026-03-16" })).field, Some("paid_date"));
}

#[test]
fn a_failed_payment_leaves_no_trace() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 100_000);
    let s = t.sub(&a, 1_000, "USD", "monthly", "2026-03-01", "2026-03-01");
    let e = t.err("subscription_pay", json!({ "subscription_id": s, "due_date": "2026-03-01", "paid_date": "2026-03-01" }));
    assert_eq!(e.field, Some("account_amount_minor"));
    // Fallo provocado al final de la operación: la transacción SQL deshace también el gasto.
    t.rate("USD", "DOP", "60", "2026-01-01");
    t.app.conn.execute_batch("CREATE TRIGGER boom BEFORE UPDATE OF next_due_date ON subscriptions BEGIN SELECT RAISE(ABORT, 'boom'); END").unwrap();
    t.err("subscription_pay", json!({ "subscription_id": s, "due_date": "2026-03-01", "paid_date": "2026-03-01" }));
    assert_eq!((t.count("SELECT count(*) FROM transactions"), t.count("SELECT count(*) FROM subscription_payments"), t.balance(&a)), (0, 0, 100_000));
}

#[test]
fn foreign_subscription_paid_from_local_account() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 100_000);
    t.rate("USD", "DOP", "60", "2026-01-01");
    let s = t.sub(&a, 1_000, "USD", "monthly", "2026-02-01", "2026-02-01");
    t.pay(&s, "2026-02-01");
    let p = t.get_sub(&s)["payments"][0].clone();
    assert_eq!((p["amount_minor"].as_i64(), p["currency"].as_str(), p["account_amount_minor"].as_i64()), (Some(1_000), Some("USD"), Some(60_000)));
    t.rate("USD", "DOP", "70", "2026-02-01");
    assert_eq!((t.get_sub(&s)["payments"][0].clone(), t.balance(&a)), (p, 40_000));
}

#[test]
fn price_change_and_cancel_preserve_history() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 0);
    let s = t.sub(&a, 1_000, "DOP", "monthly", "2026-02-01", "2026-02-01");
    t.pay(&s, "2026-02-01");
    t.ok("subscription_save", json!({ "id": s, "name": "Servicio Plus", "price_minor": 9_999, "currency": "DOP", "frequency": "monthly", "start_date": "2026-02-01", "next_due_date": "2026-03-01", "account_id": a, "color": "#338ced", "icon": "tv" }));
    t.ok("subscription_cancel", json!({ "id": s }));
    let x = t.get_sub(&s);
    assert_eq!((x["status"].as_str(), x["payments"][0]["amount_minor"].as_i64(), x["payments"][0]["status"].as_str()), (Some("cancelled"), Some(1_000), Some("completed")));
    assert_eq!(t.balance(&a), -1_000);
    assert_eq!(t.err("subscription_delete", json!({ "id": s })).code, "conflict");
}

#[test]
fn void_restores_cycle_and_repaying_does_not_collide() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 0);
    let s = t.sub(&a, 1_000, "DOP", "monthly", "2026-01-05", "2026-01-05");
    let p1 = t.pay(&s, "2026-01-05");
    t.pay(&s, "2026-02-05");
    t.ok("payment_void", json!({ "id": p1["id"] }));
    assert_eq!((t.get_sub(&s)["next_due_date"].as_str(), t.balance(&a)), (Some("2026-01-05"), -1_000));
    t.pay(&s, "2026-01-05");
    assert_eq!((t.get_sub(&s)["next_due_date"].as_str(), t.balance(&a)), (Some("2026-03-05"), -2_000));
    assert_eq!(t.get_sub(&s)["payments"].as_array().unwrap().len(), 3); // el anulado permanece
    assert_eq!(t.err("payment_void", json!({ "id": p1["id"] })).code, "conflict");
}

#[test]
fn ledger_respects_ownership_of_subscription_expenses() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 0);
    let s = t.sub(&a, 1_000, "DOP", "monthly", "2026-02-05", "2026-02-05");
    let p = t.pay(&s, "2026-02-05");
    let tx = p["transaction_id"].clone();
    assert_eq!(t.err("transaction_save", json!({ "id": tx, "type": "expense", "amount_minor": 1, "account_id": a, "date": "2026-02-05" })).code, "conflict");
    t.ok("payment_update", json!({ "id": p["id"], "paid_date": "2026-02-07", "amount_minor": 1_500, "account_id": a }));
    assert_eq!((t.count("SELECT count(*) FROM transactions"), t.balance(&a)), (1, -1_500));
    assert_eq!(t.ok("transaction_get", json!({ "id": tx }))["date"], "2026-02-07");
    // Duplicar crea un gasto manual, no otro pago.
    let dup = id(t.ok("transaction_duplicate", json!({ "id": tx, "date": "2026-03-01" })));
    assert_eq!(t.ok("transaction_get", json!({ "id": dup }))["source"], "manual");
    // Eliminar el gasto anula el pago.
    t.ok("transaction_delete", json!({ "id": tx }));
    let x = t.get_sub(&s);
    assert_eq!((x["payments"][0]["status"].as_str(), x["next_due_date"].as_str()), (Some("voided"), Some("2026-02-05")));
    assert_eq!(t.err("transaction_restore", json!({ "id": tx })).code, "conflict");
    t.ok("trash_empty", json!({}));
    assert_eq!(t.count("SELECT count(*) FROM subscription_payments"), 1);
}

#[test]
fn skip_pause_and_resume() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 0);
    let s = t.sub(&a, 1_000, "DOP", "monthly", "2026-01-31", "2026-01-31");
    t.ok("subscription_skip", json!({ "id": s, "date": "2026-01-31" }));
    assert_eq!((t.get_sub(&s)["next_due_date"].as_str(), t.balance(&a)), (Some("2026-02-28"), 0));
    t.ok("subscription_pause", json!({ "id": s }));
    assert_eq!(t.ok("subscriptions_dashboard", json!({ "from": "2026-03-01", "to": "2026-03-31" }))["monthly"]["minor"], 0);
    t.ok("subscription_resume", json!({ "id": s }));
    assert_eq!((t.get_sub(&s)["next_due_date"].as_str(), t.get_sub(&s)["status"].as_str()), (Some("2026-03-31"), Some("active")));
    assert_eq!(t.err("subscription_resume", json!({ "id": s })).code, "conflict");
    assert_eq!(t.err("account_set_active", json!({ "id": a, "value": false })).code, "conflict");
}

#[test]
fn dashboard_uses_equivalents_and_real_payments() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 0);
    t.rate("USD", "DOP", "60", "2026-01-01");
    let y = t.sub(&a, 12_000, "USD", "annual", "2026-03-20", "2026-03-20");
    let m = t.sub(&a, 30_000, "DOP", "monthly", "2026-02-10", "2026-02-10");
    t.pay(&m, "2026-02-10");
    t.pay(&m, "2026-03-10");
    let x = t.ok("subscriptions_dashboard", json!({ "from": "2026-03-01", "to": "2026-03-31" }));
    assert_eq!((x["monthly"]["minor"].as_i64(), x["annual"]["minor"].as_i64()), (Some(90_000), Some(1_080_000)));
    assert_eq!((x["paid"]["minor"].as_i64(), x["paid_previous"]["minor"].as_i64()), (Some(30_000), Some(30_000)));
    assert_eq!((x["upcoming"][0]["id"].as_str(), x["top"][0]["minor"].as_i64()), (Some(y.as_str()), Some(60_000)));
    assert_eq!(x["history"].as_array().unwrap()[10]["minor"], 30_000);
}

#[test]
fn calendar_and_notifications_reflect_state() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 0);
    let s = t.sub(&a, 1_000, "DOP", "weekly", "2026-03-03", "2026-03-10");
    t.ok("event_save", json!({ "title": "Declaración", "date": "2026-03-17" }));
    let c = t.ok("calendar", json!({ "from": "2026-03-01", "to": "2026-03-31" }));
    let got: Vec<_> = c.as_array().unwrap().iter().map(|e| (e["date"].as_str().unwrap(), e["status"].as_str().unwrap())).collect();
    assert_eq!(got, [("2026-03-10", "overdue"), ("2026-03-17", "upcoming"), ("2026-03-17", "upcoming"), ("2026-03-24", "upcoming"), ("2026-03-31", "upcoming")]);
    let n = t.ok("notifications_list", json!({}));
    let keys: Vec<_> = n.as_array().unwrap().iter().map(|x| x["key"].as_str().unwrap().to_string()).collect();
    assert_eq!(n.as_array().unwrap().len(), 3, "{n:#}");
    assert_eq!(keys[0], format!("sub-due:{s}:2026-03-10"));
    t.ok("notifications_mark", json!({ "keys": [keys[0]], "state": "dismissed" }));
    assert_eq!(t.ok("notifications_list", json!({})).as_array().unwrap().len(), 2);
    t.pay(&s, "2026-03-10");
    let c = t.ok("calendar", json!({ "from": "2026-03-01", "to": "2026-03-16" }));
    assert_eq!((c.as_array().unwrap().len(), c[0]["kind"].as_str()), (1, Some("payment")));
}

#[test]
fn payments_list_is_limited_to_the_requested_period() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 100_000);
    let s = t.sub(&a, 1_000, "DOP", "monthly", "2026-01-10", "2026-01-10");
    for due in ["2026-01-10", "2026-02-10", "2026-03-10"] {
        t.pay(&s, due);
    }
    let feb = t.ok("payments_list", json!({ "from": "2026-02-01", "to": "2026-02-28" }));
    assert_eq!(feb.as_array().unwrap().len(), 1);
    assert_eq!(feb[0]["due_date"], "2026-02-10");
    t.err("payments_list", json!({ "from": "2026-03-01", "to": "2026-02-01" }));
}
