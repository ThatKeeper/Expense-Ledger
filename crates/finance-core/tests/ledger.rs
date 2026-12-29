//! Saldos, transferencias, monedas, categorías, presupuestos, metas y recurrentes.
mod common;
use common::*;
use serde_json::json;

#[test]
fn balances_come_from_records_and_stay_independent() {
    let mut t = T::new();
    let (a, b) = (t.account("Banco", "DOP", 100_000), t.account("Efectivo", "DOP", -5_000));
    t.tx("income", &a, 50_010, "2026-03-01", Some("cat-salario"));
    let e = t.tx("expense", &a, 20_005, "2026-03-02", Some("cat-alimentacion"));
    assert_eq!((t.balance(&a), t.balance(&b)), (130_005, -5_000));
    t.ok("transaction_save", json!({ "id": e, "type": "expense", "amount_minor": 30_005, "account_id": b, "date": "2026-03-02" }));
    assert_eq!((t.balance(&a), t.balance(&b)), (150_010, -35_005));
    t.ok("transaction_delete", json!({ "id": e }));
    assert_eq!(t.balance(&b), -5_000);
    t.ok("transaction_restore", json!({ "id": e }));
    assert_eq!(t.balance(&b), -35_005);
}

#[test]
fn many_cents_do_not_drift() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 0);
    for _ in 0..300 {
        t.tx("income", &a, 10, "2026-03-01", None);
        t.tx("expense", &a, 7, "2026-03-01", None);
    }
    assert_eq!(t.balance(&a), 900);
}

#[test]
fn future_movements_are_scheduled_not_current() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 1_000);
    t.tx("income", &a, 500, "2026-03-15", None);
    t.tx("expense", &a, 300, "2026-03-16", None);
    let l = t.ok("accounts_list", json!({}));
    assert_eq!((l[0]["balance_minor"].as_i64(), l[0]["scheduled_minor"].as_i64()), (Some(1_500), Some(-300)));
}

#[test]
fn transfers_move_money_without_counting_as_flow() {
    let mut t = T::new();
    let (a, b) = (t.account("A", "DOP", 100_000), t.account("B", "DOP", 0));
    t.ok("transaction_save", json!({ "type": "transfer", "amount_minor": 40_000, "account_id": a, "to_account_id": b, "date": "2026-03-10" }));
    assert_eq!((t.balance(&a), t.balance(&b)), (60_000, 40_000));
    let o = t.overview("2026-03-01", "2026-03-31");
    assert_eq!((o["current"]["income"]["minor"].as_i64(), o["current"]["expense"]["minor"].as_i64()), (Some(0), Some(0)));
    assert_eq!(o["balance"]["total"]["minor"], 100_000);
    let e = t.err("transaction_save", json!({ "type": "transfer", "amount_minor": 1, "account_id": a, "to_account_id": a, "date": "2026-03-10" }));
    assert_eq!(e.field, Some("to_account_id"));
}

#[test]
fn transfer_between_currencies_uses_rate_or_explicit_amount() {
    let mut t = T::new();
    let (d, u) = (t.account("DOP", "DOP", 10_000_000), t.account("USD", "USD", 0));
    let tr = |x: Option<i64>| json!({ "type": "transfer", "amount_minor": 600_000, "account_id": d, "to_account_id": u, "to_amount_minor": x, "date": "2026-03-10" });
    assert_eq!(t.err("transaction_save", tr(None)).field, Some("to_amount_minor"));
    t.rate("USD", "DOP", "60", "2026-01-01");
    t.ok("transaction_save", tr(None));
    assert_eq!(t.balance(&u), 10_000); // 6,000 DOP / 60 = 100 USD
    t.ok("transaction_save", tr(Some(9_950)));
    assert_eq!(t.balance(&u), 19_950);
}

#[test]
fn changing_rates_never_touches_originals_nor_earlier_equivalents() {
    let mut t = T::new();
    let u = t.account("USD", "USD", 0);
    t.rate("USD", "DOP", "58.5", "2026-01-01");
    let x = t.tx("expense", &u, 1_000, "2026-02-10", None);
    let before = t.ok("transaction_get", json!({ "id": x }));
    assert_eq!(before["converted_minor"], 58_500);
    t.rate("USD", "DOP", "62.25", "2026-03-01");
    let after = t.ok("transaction_get", json!({ "id": x }));
    assert_eq!(before, after);
    let y = t.tx("expense", &u, 1_000, "2026-03-02", None);
    assert_eq!(t.ok("transaction_get", json!({ "id": y }))["converted_minor"], 62_250);
}

#[test]
fn currencies_without_rate_are_reported_not_mixed() {
    let mut t = T::new();
    t.account("DOP", "DOP", 1_000);
    t.account("USD", "USD", 5_000);
    let b = t.overview("2026-03-01", "2026-03-31")["balance"].clone();
    assert_eq!(b["total"], json!({ "minor": 1_000, "missing": ["USD"] }));
    assert_eq!(b["by_currency"], json!([{ "currency": "DOP", "minor": 1_000 }, { "currency": "USD", "minor": 5_000 }]));
}

#[test]
fn conversion_is_exact_inverse_and_through_primary() {
    let mut t = T::new();
    t.ok("currency_save", json!({ "code": "EUR", "name": "Euro", "symbol": "€" }));
    t.ok("currency_save", json!({ "code": "JPY", "name": "Yen", "symbol": "¥", "decimals": 0 }));
    t.rate("USD", "DOP", "60", "2026-01-01");
    t.rate("EUR", "DOP", "66", "2026-01-01");
    t.rate("USD", "JPY", "150.125", "2026-01-01");
    let mut conv = |m: i64, a: &str, b: &str| t.ok("convert", json!({ "minor": m, "from": a, "to": b, "date": "2026-02-01" }))["minor"].as_i64();
    assert_eq!(conv(100_00, "USD", "DOP"), Some(6_000_00));
    assert_eq!(conv(6_000_00, "DOP", "USD"), Some(100_00));
    assert_eq!(conv(100_00, "EUR", "USD"), Some(110_00));
    assert_eq!(conv(10_00, "USD", "JPY"), Some(1_501)); // 1501.25 → 1501
    assert_eq!(conv(1_00, "DOP", "USD"), Some(2)); // 0.01666… → 0.02
}

#[test]
fn foreign_charge_keeps_original_and_hits_account_in_its_currency() {
    let mut t = T::new();
    let d = t.account("DOP", "DOP", 1_000_000);
    let x = id(t.ok("transaction_save", json!({ "type": "expense", "amount_minor": 1_299, "currency": "USD", "account_amount_minor": 78_000, "account_id": d, "date": "2026-03-01" })));
    let r = t.ok("transaction_get", json!({ "id": x }));
    assert_eq!((r["original_amount_minor"].as_i64(), r["original_currency"].as_str()), (Some(1_299), Some("USD")));
    assert_eq!((r["amount_minor"].as_i64(), r["currency"].as_str()), (Some(78_000), Some("DOP")));
    assert_eq!(t.balance(&d), 922_000);
}

#[test]
fn input_is_validated_and_sql_is_inert() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 0);
    let base = |k: &str, v: serde_json::Value| { let mut j = json!({ "type": "expense", "amount_minor": 100, "account_id": a, "date": "2026-03-01" }); j[k] = v; j };
    for (k, v, field) in [("amount_minor", json!(0), "amount_minor"), ("amount_minor", json!(-5), "amount_minor"), ("date", json!("2026-02-30"), "date"), ("date", json!("2026-3-1"), "date"),
        ("account_id", json!("x"), "account_id"), ("category_id", json!("cat-salario"), "category_id"), ("type", json!("robo"), "type")] {
        assert_eq!(t.err("transaction_save", base(k, v)).field, Some(field));
    }
    assert_eq!(t.err("transaction_save", base("sorpresa", json!(1))).code, "validation");
    t.ok("transaction_save", base("description", json!("'); DROP TABLE transactions;--")));
    assert_eq!(t.ok("transactions_list", json!({ "search": "drop table" }))["count"], 1);
    assert_eq!(t.ok("transactions_list", json!({ "search": "' OR 1=1 --" }))["count"], 0);
    assert_eq!(t.err("transactions_list", json!({ "sort": "date; DROP TABLE accounts" })).code, "validation");
    assert_eq!(t.err("execute_sql", json!({})).code, "unknown");
}

#[test]
fn filters_combine_and_totals_cover_every_page() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 0);
    for d in 1..=30 {
        t.tx("expense", &a, 100, &format!("2026-01-{d:02}"), Some("cat-alimentacion"));
    }
    t.tx("income", &a, 999, "2026-01-05", Some("cat-salario"));
    let l = t.ok("transactions_list", json!({ "search": "alimentacion", "from": "2026-01-11", "page_size": 7, "page": 2, "is_desc": true }));
    assert_eq!((l["count"].as_i64(), l["items"].as_array().unwrap().len()), (Some(20), 6));
    assert_eq!((l["expense"]["minor"].as_i64(), l["income"]["minor"].as_i64()), (Some(2_000), Some(0)));
}

#[test]
fn accounts_and_categories_with_history_are_protected() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 0);
    let x = t.tx("expense", &a, 100, "2026-03-01", Some("cat-salud"));
    assert_eq!(t.err("account_delete", json!({ "id": a })).code, "conflict");
    assert_eq!(t.err("category_delete", json!({ "id": "cat-salud" })).code, "conflict");
    let e = t.err("account_save", json!({ "id": a, "name": "Banco", "type": "bank", "currency": "USD", "color": "#338ced", "icon": "landmark" }));
    assert_eq!(e.field, Some("currency"));
    t.ok("category_delete", json!({ "id": "cat-estudios" }));
    t.ok("account_set_active", json!({ "id": a, "value": false }));
    assert_eq!(t.err("transaction_save", json!({ "type": "expense", "amount_minor": 1, "account_id": a, "date": "2026-03-01" })).field, Some("account_id"));
    t.ok("transaction_delete", json!({ "id": x }));
    t.ok("trash_empty", json!({}));
    t.ok("account_delete", json!({ "id": a }));
}

#[test]
fn duplicate_creates_an_equal_independent_movement() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 0);
    let x = t.tx("expense", &a, 1_234, "2026-03-01", Some("cat-salud"));
    let y = id(t.ok("transaction_duplicate", json!({ "id": x, "date": "2026-03-15" })));
    assert_ne!(x, y);
    assert_eq!(t.balance(&a), -2_468);
}

#[test]
fn budget_updates_with_expenses_across_currencies() {
    let mut t = T::new();
    let (d, u) = (t.account("DOP", "DOP", 0), t.account("USD", "USD", 0));
    t.rate("USD", "DOP", "60", "2026-01-01");
    t.ok("budget_save", json!({ "category_id": "cat-alimentacion", "period": "monthly", "amount_minor": 500_000, "currency": "DOP" }));
    t.tx("expense", &d, 130_000, "2026-03-01", Some("cat-alimentacion"));
    t.tx("expense", &u, 2_000, "2026-03-31", Some("cat-alimentacion"));
    t.tx("expense", &d, 99_999, "2026-02-28", Some("cat-alimentacion"));
    t.tx("expense", &d, 99_999, "2026-03-03", Some("cat-salud"));
    let b = t.ok("budgets_list", json!({ "date": "2026-03-15" }))[0].clone();
    assert_eq!((b["spent_minor"].as_i64(), b["remaining_minor"].as_i64(), b["percent"].as_f64(), b["state"].as_str()), (Some(250_000), Some(250_000), Some(50.0), Some("ok")));
    let x = t.tx("expense", &d, 150_000, "2026-03-04", Some("cat-alimentacion"));
    assert_eq!(t.ok("budgets_list", json!({ "date": "2026-03-15" }))[0]["state"], "warning");
    t.tx("expense", &d, 100_001, "2026-03-04", Some("cat-alimentacion"));
    assert_eq!(t.ok("budgets_list", json!({ "date": "2026-03-15" }))[0]["state"], "over");
    t.ok("transaction_delete", json!({ "id": x }));
    assert_eq!(t.ok("budgets_list", json!({ "date": "2026-03-15" }))[0]["spent_minor"], 350_001);
    assert_eq!(t.err("budget_save", json!({ "category_id": "cat-alimentacion", "period": "monthly", "amount_minor": 1, "currency": "DOP" })).field, Some("category_id"));
}

#[test]
fn goals_track_deposits_and_withdrawals() {
    let mut t = T::new();
    let g = id(t.ok("goal_save", json!({ "name": "Viaje", "target_minor": 10_000, "currency": "USD", "color": "#338ced", "icon": "plane" })));
    let add = |k: &str, m: i64| json!({ "goal_id": g, "kind": k, "amount_minor": m, "date": "2026-03-01" });
    let first = id(t.ok("goal_contribute", add("deposit", 8_000)));
    assert_eq!(t.err("goal_contribute", add("withdrawal", 8_001)).field, Some("amount_minor"));
    t.ok("goal_contribute", add("withdrawal", 500));
    t.ok("goal_contribute", add("deposit", 2_500));
    let x = t.ok("goal_get", json!({ "id": g }));
    assert_eq!((x["saved_minor"].as_i64(), x["is_reached"].as_bool()), (Some(10_000), Some(true)));
    t.ok("contribution_delete", json!({ "id": first }));
    assert_eq!(t.err("goal_delete", json!({ "id": g })).code, "conflict");
    let n = t.ok("notifications_list", json!({}));
    assert!(n.as_array().unwrap().iter().all(|n| !n["key"].as_str().unwrap().starts_with("goal:")));
}

#[test]
fn recurring_movements_post_once_per_occurrence() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 0);
    let r = id(t.ok("recurring_save", json!({ "type": "income", "description": "Sueldo", "amount_minor": 1_000, "account_id": a, "frequency": "semimonthly", "next_date": "2026-02-15" })));
    let occ = json!({ "id": r, "date": "2026-02-15" });
    t.ok("recurring_post", occ.clone());
    assert_eq!(t.err("recurring_post", occ).code, "conflict");
    let next = |t: &mut T| t.ok("recurring_list", json!({}))[0]["next_date"].as_str().unwrap().to_string();
    assert_eq!(next(&mut t), "2026-02-28");
    t.ok("recurring_skip", json!({ "id": r, "date": "2026-02-28" }));
    assert_eq!((next(&mut t).as_str(), t.balance(&a)), ("2026-03-15", 1_000));
    t.ok("recurring_delete", json!({ "id": r }));
    assert_eq!(t.balance(&a), 1_000);
}

#[test]
fn automatic_rules_catch_up_exactly_once() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 0);
    t.ok("recurring_save", json!({ "type": "expense", "description": "Alquiler", "amount_minor": 100, "account_id": a, "frequency": "monthly", "next_date": "2025-12-31", "end_date": "2026-02-28", "is_auto": true }));
    assert_eq!(t.ok("recurring_run_due", json!({}))["posted"], 3);
    assert_eq!(t.ok("recurring_run_due", json!({}))["posted"], 0);
    let l = t.ok("transactions_list", json!({}));
    let dates: Vec<_> = l["items"].as_array().unwrap().iter().map(|x| x["date"].as_str().unwrap()).collect();
    assert_eq!(dates, ["2025-12-31", "2026-01-31", "2026-02-28"]);
    assert_eq!(t.ok("recurring_list", json!({}))[0]["status"], "finished");
}

#[test]
fn overview_compares_with_previous_month_and_builds_balance() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 1_000);
    t.tx("income", &a, 500, "2026-02-28", None);
    t.tx("income", &a, 800, "2026-03-01", None);
    t.tx("expense", &a, 300, "2026-03-15", Some("cat-salud"));
    let o = t.overview("2026-03-01", "2026-03-31");
    assert_eq!((o["previous_from"].as_str(), o["previous_to"].as_str()), (Some("2026-02-01"), Some("2026-02-28")));
    assert_eq!((o["current"]["net"]["minor"].as_i64(), o["previous"]["income"]["minor"].as_i64()), (Some(500), Some(500)));
    let p = o["series"]["points"].as_array().unwrap();
    assert_eq!((p.len(), p[0]["balance"].as_i64(), p[14]["balance"].as_i64(), p[15]["balance"].is_null()), (31, Some(2_300), Some(2_000), true));
    assert_eq!((o["by_category"][0]["name"].as_str(), o["by_category"][0]["percent"].as_f64()), (Some("Salud"), Some(100.0)));
    let y = t.overview("2026-01-01", "2026-12-31");
    assert_eq!((y["series"]["points"].as_array().unwrap().len(), y["previous_from"].as_str()), (12, Some("2025-01-01")));
}

#[test]
fn secondary_currency_total_is_optional_and_reports_missing_rates() {
    let mut t = T::new();
    t.account("Banco", "DOP", 600_000);
    t.account("Dólares", "USD", 10_000);
    let bal = |t: &mut T| t.ok("overview", json!({ "from": "2026-03-01", "to": "2026-03-31" }))["balance"].clone();
    // Sin tasa: cada total indica la moneda que no pudo sumar.
    let b = bal(&mut t);
    assert_eq!((&b["secondary"]["total"]["minor"], &b["secondary"]["total"]["missing"][0]), (&json!(10_000), &json!("DOP")));
    t.rate("USD", "DOP", "60", "2026-01-01");
    let b = bal(&mut t);
    assert_eq!((&b["total"]["minor"], &b["secondary"]["total"]["minor"]), (&json!(1_200_000), &json!(20_000)));
    t.err("currency_delete", json!({ "id": "USD" }));
    t.err("settings_update", json!({ "secondary_currency": "XXX" }));
    t.ok("settings_update", json!({ "secondary_currency": null }));
    assert!(bal(&mut t)["secondary"].is_null());
}

#[test]
fn salary_falls_on_the_chosen_days() {
    let mut t = T::new();
    let a = t.account("Banco", "DOP", 0);
    let prev = |t: &mut T, d: &str, w: &str| t.ok("pay_days_preview", json!({ "pay_days": d, "weekend_rule": w }));
    // Hoy es domingo 15 de marzo de 2026; el 31 es siempre el último día del mes.
    assert_eq!(prev(&mut t, "31,15", "none"), json!(["2026-03-15", "2026-03-31", "2026-04-15", "2026-04-30", "2026-05-15", "2026-05-31"]));
    assert_eq!(prev(&mut t, "15,31", "before"), json!(["2026-03-31", "2026-04-15", "2026-04-30", "2026-05-15", "2026-05-29", "2026-06-15"]));
    // El 31 de mayo es domingo: con «día hábil siguiente» se cobra en junio.
    assert_eq!(prev(&mut t, "31", "after"), json!(["2026-03-31", "2026-04-30", "2026-06-01", "2026-06-30", "2026-07-31", "2026-08-31"]));
    for bad in ["", "0", "32", "15,,30", "quince"] {
        assert_eq!(t.err("pay_days_preview", json!({ "pay_days": bad, "weekend_rule": "none" })).field, Some("pay_days"));
    }
    let base = json!({ "type": "income", "description": "Salario", "amount_minor": 1_000, "account_id": a, "category_id": "cat-salario", "frequency": "", "pay_days": "30,15,15", "weekend_rule": "before", "next_date": "" });
    let r = id(t.ok("recurring_save", base));
    let rule = |t: &mut T| t.ok("recurring_list", json!({}))[0].clone();
    assert_eq!((rule(&mut t)["pay_days"].clone(), rule(&mut t)["next_date"].clone()), (json!("15,30"), json!("2026-03-30")));
    let cal = t.ok("calendar", json!({ "from": "2026-03-01", "to": "2026-05-31" }));
    let days: Vec<&str> = cal.as_array().unwrap().iter().map(|i| i["date"].as_str().unwrap()).collect();
    assert_eq!(days, ["2026-03-30", "2026-04-15", "2026-04-30", "2026-05-15", "2026-05-29"]);
    // Este mes llegó antes y con otro importe: la regla sigue su calendario.
    t.ok("recurring_post", json!({ "id": r, "date": "2026-03-30", "actual_date": "2026-03-14", "amount_minor": 1_250 }));
    assert_eq!((t.balance(&a), rule(&mut t)["next_date"].clone()), (1_250, json!("2026-04-15")));
    assert_eq!(t.ok("transactions_list", json!({}))["items"][0]["date"], "2026-03-14");
}
