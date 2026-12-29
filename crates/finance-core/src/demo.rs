//! Datos de demostración. Se crean con las mismas operaciones que los reales y quedan
//! registrados en `demo_records` para poder eliminarlos por completo.
use crate::{accounts::{self, AccountInput}, budgets, calendar, currencies, db, error::{AppError, Result}, recurring, savings, schedule, subscriptions, transactions::{self, Origin, TxInput}};
use chrono::{Datelike, Days, NaiveDate};
use rusqlite::Connection;
use serde_json::{from_value, json, Value};
use std::collections::HashSet;

/// Orden de borrado: primero las tablas dependientes.
const TRACKED: &[&str] = &["subscription_payments", "transactions", "savings_contributions", "savings_goals", "budgets", "recurring_rules", "subscriptions", "financial_events", "exchange_rates", "accounts"];

const DEMO_ACC: &str = "SELECT record_id FROM demo_records WHERE table_name = 'accounts'";

pub fn status(conn: &Connection) -> Result<Value> {
    let loaded = db::count(conn, "SELECT count(*) FROM demo_records", [])? > 0;
    let extra = db::count(
        conn,
        &format!("SELECT count(*) FROM transactions WHERE (account_id IN ({DEMO_ACC}) OR to_account_id IN ({DEMO_ACC}))
                  AND deleted_at IS NULL AND id NOT IN (SELECT record_id FROM demo_records)"),
        [],
    )?;
    let accounts = db::count(conn, "SELECT count(*) FROM accounts", [])?;
    Ok(json!({ "is_loaded": loaded, "added_transactions": extra, "can_load": !loaded && accounts == 0 }))
}

fn ids(conn: &Connection, table: &str) -> Result<HashSet<String>> {
    Ok(conn.prepare(&format!("SELECT id FROM {table}"))?.query_map([], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?)
}

pub fn load(conn: &Connection, today: NaiveDate) -> Result<Value> {
    if status(conn)?["can_load"] == false {
        return Err(AppError::conflict("Los datos de demostración solo se cargan cuando todavía no hay cuentas"));
    }
    let before: Vec<HashSet<String>> = TRACKED.iter().map(|t| ids(conn, t)).collect::<Result<_>>()?;
    fill(conn, today)?;
    for (t, b) in TRACKED.iter().zip(before) {
        for id in ids(conn, t)?.difference(&b) {
            conn.execute("INSERT INTO demo_records (table_name, record_id) VALUES (?1, ?2)", [*t, id])?;
        }
    }
    status(conn)
}

fn id_of(v: Value) -> String {
    v["id"].as_str().unwrap_or("").to_string()
}

fn fill(conn: &Connection, today: NaiveDate) -> Result<()> {
    let month = |back: u32| {
        let mut m = schedule::month_range(today).0;
        for _ in 0..back {
            m = schedule::month_range(m - Days::new(1)).0;
        }
        m
    };
    let at = |back: u32, day: u32| schedule::add_months(month(back), 0, day);
    let acc = |name: &str, typ: &str, cur: &str, initial: i64, color: &str, icon: &str| -> Result<String> {
        Ok(id_of(accounts::save(conn, AccountInput { id: None, name: name.into(), r#type: typ.into(), custom_type: None, currency: cur.into(), initial_balance_minor: initial, color: color.into(), icon: icon.into() })?))
    };
    for (back, rate) in [(5, "58.75"), (3, "59.40"), (1, "60.10")] {
        currencies::save_rate(conn, currencies::RateInput { base_currency: "USD".into(), quote_currency: "DOP".into(), rate: rate.into(), effective_date: month(back).to_string() })?;
    }
    let cash = acc("Efectivo (demo)", "cash", "DOP", 350_000, "#0aac23", "banknote")?;
    let bank = acc("Cuenta corriente (demo)", "bank", "DOP", 4_200_000, "#338ced", "landmark")?;
    let card = acc("Tarjeta (demo)", "card", "DOP", 0, "#e24d8b", "credit-card")?;
    let usd = acc("Ahorros USD (demo)", "savings", "USD", 85_000, "#00a888", "piggy-bank")?;

    let tx = |typ: &str, desc: &str, minor: i64, a: &str, to: Option<&str>, cat: Option<&str>, date: NaiveDate| -> Result<()> {
        if date > today {
            return Ok(());
        }
        let i = TxInput { id: None, r#type: typ.into(), description: desc.into(), amount_minor: minor, currency: None, account_amount_minor: None, account_id: a.into(), to_account_id: to.map(Into::into),
            to_amount_minor: None, category_id: cat.map(|c| format!("cat-{c}")), date: date.to_string(), payment_method: None, notes: None };
        transactions::create(conn, &i, Origin::default()).map(|_| ())
    };
    for back in 0..6u32 {
        let k = back as i64;
        tx("income", "Salario mensual", 6_800_000, &bank, None, Some("salario"), at(back, 1))?;
        if back % 2 == 0 {
            tx("income", "Diseño de logotipo", 1_250_000 + k * 90_000, &bank, None, Some("trabajos"), at(back, 12))?;
        }
        tx("transfer", "Retiro de cajero", 800_000, &bank, Some(&cash), None, at(back, 2))?;
        tx("transfer", "Compra de dólares", 600_000, &bank, Some(&usd), None, at(back, 5))?;
        for (d, m) in [(3, 412_000), (11, 385_500), (19, 448_250), (26, 367_000)] {
            tx("expense", "Supermercado", m + k * 11_300, &card, None, Some("alimentacion"), at(back, d))?;
        }
        for (d, m) in [(4, 35_000), (9, 42_000), (16, 38_500), (23, 40_000)] {
            tx("expense", "Transporte público", m, &cash, None, Some("transporte"), at(back, d))?;
        }
        tx("expense", "Factura eléctrica", 285_000 + k * 17_400, &bank, None, Some("servicios"), at(back, 8))?;
        tx("expense", "Cena con amigos", 215_000 + k * 9_000, &card, None, Some("entretenimiento"), at(back, 14))?;
        if back % 3 == 1 {
            tx("expense", "Consulta médica", 300_000, &bank, None, Some("salud"), at(back, 17))?;
            tx("expense", "Libros del curso", 460_000, &card, None, Some("estudios"), at(back, 21))?;
        }
        tx("transfer", "Pago de tarjeta", 1_900_000, &bank, Some(&card), None, at(back, 27))?;
    }

    let sub = |name: &str, provider: &str, price: i64, cur: &str, freq: &str, start: NaiveDate, account: &str, cat: &str, color: &str, icon: &str| -> Result<String> {
        Ok(id_of(subscriptions::save(conn, from_value(json!({
            "name": name, "provider": provider, "price_minor": price, "currency": cur, "frequency": freq, "start_date": start.to_string(), "next_due_date": start.to_string(),
            "account_id": account, "category_id": format!("cat-{cat}"), "color": color, "icon": icon,
        }))?, today)?))
    };
    // Los pagos se registran ciclo a ciclo con la operación real, para que cada uno tenga su gasto.
    let pay_until = |id: &str, until: NaiveDate| -> Result<()> {
        for _ in 0..200 {
            let due = subscriptions::get(conn, id, today)?["next_due_date"].as_str().unwrap_or("").to_string();
            if due >= until.to_string() {
                break;
            }
            subscriptions::pay(conn, from_value(json!({ "subscription_id": id, "due_date": due, "paid_date": due }))?, today)?;
        }
        Ok(())
    };
    let soon = |days: u64| { let d = schedule::plus_days(today, days); at(5, d.day()) };
    let video = sub("Streaming de series", "Proveedor de ejemplo", 1_299, "USD", "monthly", soon(2), &card, "entretenimiento", "#eb6263", "tv")?;
    let net = sub("Internet del hogar", "Proveedor de ejemplo", 219_500, "DOP", "monthly", soon(9), &bank, "servicios", "#338ced", "wifi")?;
    let gym = sub("Gimnasio", "Proveedor de ejemplo", 250_000, "DOP", "monthly", soon(17), &card, "salud", "#0aac23", "dumbbell")?;
    let cloud = sub("Almacenamiento en la nube", "Proveedor de ejemplo", 2_999, "USD", "annual", at(4, 20), &card, "tecnologia", "#9887ef", "cloud")?;
    let music = sub("Música", "Proveedor de ejemplo", 599, "USD", "monthly", at(5, 6), &card, "entretenimiento", "#0aac23", "music")?;
    for s in [&video, &net, &gym, &cloud] {
        pay_until(s, today)?;
    }
    pay_until(&music, month(1))?;
    subscriptions::pause(conn, &music)?;

    for (cat, m) in [("alimentacion", 1_800_000), ("transporte", 200_000), ("entretenimiento", 320_000)] {
        budgets::save(conn, from_value(json!({ "category_id": format!("cat-{cat}"), "period": "monthly", "amount_minor": m, "currency": "DOP" }))?)?;
    }
    let goal = id_of(savings::save(conn, from_value(json!({ "name": "Fondo de emergencia", "description": "Tres meses de gastos", "target_minor": 12_000_000, "currency": "DOP",
        "deadline": schedule::add_months(today, 8, today.day()).to_string(), "color": "#00a888", "icon": "shield" }))?)?);
    let trip = id_of(savings::save(conn, from_value(json!({ "name": "Viaje", "target_minor": 150_000, "currency": "USD", "color": "#d28e05", "icon": "plane" }))?)?);
    for back in (0..5).rev() {
        for (g, m) in [(&goal, 1_050_000), (&trip, 12_500)] {
            if at(back, 6) <= today {
                savings::contribute(conn, from_value(json!({ "goal_id": g, "kind": "deposit", "amount_minor": m, "date": at(back, 6).to_string() }))?)?;
            }
        }
    }
    recurring::save(conn, from_value(json!({ "type": "income", "description": "Salario mensual", "amount_minor": 6_800_000, "account_id": bank, "category_id": "cat-salario", "frequency": "monthly",
        "next_date": schedule::add_months(month(0), 1, 1).to_string() }))?, today)?;
    calendar::save_event(conn, from_value(json!({ "title": "Renovar seguro del vehículo", "date": schedule::plus_days(today, 12).to_string(), "amount_minor": 1_450_000, "currency": "DOP" }))?)?;
    Ok(())
}

/// Elimina los datos de demostración y todo lo registrado sobre sus cuentas y suscripciones.
pub fn clear(conn: &Connection) -> Result<Value> {
    conn.execute_batch("PRAGMA defer_foreign_keys = ON")?;
    let demo = |t: &str| format!("(SELECT record_id FROM demo_records WHERE table_name = '{t}')");
    let (acc, subs) = (demo("accounts"), demo("subscriptions"));
    conn.execute_batch(&format!(
        "DELETE FROM subscription_payments WHERE subscription_id IN {subs} OR account_id IN {acc};
         DELETE FROM transactions WHERE subscription_id IN {subs} OR account_id IN {acc} OR to_account_id IN {acc};
         DELETE FROM recurring_rules WHERE account_id IN {acc} OR to_account_id IN {acc};
         DELETE FROM subscription_payments WHERE subscription_id IN (SELECT id FROM subscriptions WHERE account_id IN {acc});
         DELETE FROM transactions WHERE subscription_id IN (SELECT id FROM subscriptions WHERE account_id IN {acc});
         DELETE FROM subscriptions WHERE account_id IN {acc};
         DELETE FROM savings_contributions WHERE goal_id IN {};",
        demo("savings_goals")
    ))?;
    for t in TRACKED {
        conn.execute(&format!("DELETE FROM {t} WHERE id IN {}", demo(t)), [])?;
    }
    conn.execute_batch(
        "DELETE FROM demo_records; DELETE FROM notification_states;
         DELETE FROM app_settings WHERE key = 'default_account_id' AND json_extract(value, '$') NOT IN (SELECT id FROM accounts);",
    )?;
    Ok(json!({}))
}
