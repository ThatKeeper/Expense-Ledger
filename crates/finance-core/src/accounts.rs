use crate::{db, error::{AppError, Result}, money::{Acc, Converter}, validate as v};
use chrono::NaiveDate;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};

pub const TYPES: &[&str] = &["cash", "bank", "card", "savings", "other"];

/// Cuentas con saldo calculado. El saldo actual suma los asientos hasta hoy; los
/// movimientos con fecha futura se informan aparte en `scheduled_minor`.
pub fn list(conn: &Connection, today: NaiveDate) -> Result<Vec<Value>> {
    let conv = Converter::load(conn)?;
    let mut rows = db::rows(
        conn,
        "SELECT a.id, a.name, a.type, a.custom_type, a.currency, a.initial_balance_minor, a.color, a.icon, a.is_active,
                a.initial_balance_minor + coalesce(sum(CASE WHEN e.date <= ?1 THEN e.signed_minor END), 0) AS balance_minor,
                coalesce(sum(CASE WHEN e.date > ?1 THEN e.signed_minor END), 0) AS scheduled_minor,
                count(e.transaction_id) AS transaction_count
         FROM accounts a LEFT JOIN ledger_entries e ON e.account_id = a.id
         GROUP BY a.id ORDER BY a.is_active DESC, a.created_at, a.name",
        [today.to_string()],
    )?;
    for a in &mut rows {
        let bal = a["balance_minor"].as_i64().unwrap_or(0);
        let cur = a["currency"].as_str().unwrap_or("").to_string();
        a["converted_minor"] = json!(conv.convert_minor(bal, &cur, &conv.primary, today));
    }
    Ok(rows)
}

/// Total en la moneda principal y en la secundaria, más el desglose por moneda original.
pub fn totals(conn: &Connection, conv: &Converter, today: NaiveDate) -> Result<Value> {
    let by_currency = db::rows(
        conn,
        "SELECT currency, sum(balance) AS minor FROM (
            SELECT a.currency, a.initial_balance_minor + coalesce(
              (SELECT sum(signed_minor) FROM ledger_entries e WHERE e.account_id = a.id AND e.date <= ?1), 0) AS balance
            FROM accounts a WHERE a.is_active = 1)
         GROUP BY currency ORDER BY currency",
        [today.to_string()],
    )?;
    // Cada total parte de los saldos originales: convertir el ya redondeado acumularía error.
    let total_in = |to: &str| {
        let mut acc = Acc::default();
        for r in &by_currency {
            conv.add(&mut acc, r["minor"].as_i64().unwrap_or(0), r["currency"].as_str().unwrap_or(""), to, today);
        }
        conv.total(&acc, to)
    };
    let secondary = crate::settings::load(conn)?.secondary_currency.filter(|c| *c != conv.primary);
    let secondary = secondary.map(|c| json!({ "currency": c, "total": total_in(&c) }));
    Ok(json!({ "total": total_in(&conv.primary), "secondary": secondary, "by_currency": by_currency }))
}

pub fn currency_of(conn: &Connection, field: &'static str, id: &str) -> Result<String> {
    conn.query_row("SELECT currency FROM accounts WHERE id = ?1", [id], |r| r.get(0))
        .optional()?
        .ok_or_else(|| AppError::invalid(field, "Selecciona una cuenta"))
}

/// Como `currency_of`, pero rechaza cuentas inactivas salvo la que ya estaba asignada.
pub fn usable_currency(conn: &Connection, field: &'static str, id: &str, previous: Option<&str>) -> Result<String> {
    let cur = currency_of(conn, field, id)?;
    if previous != Some(id) && db::count(conn, "SELECT is_active FROM accounts WHERE id = ?1", [id])? == 0 {
        return Err(AppError::invalid(field, "La cuenta está inactiva. Actívala o elige otra"));
    }
    Ok(cur)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AccountInput {
    pub id: Option<String>,
    pub name: String,
    pub r#type: String,
    pub custom_type: Option<String>,
    pub currency: String,
    #[serde(default)]
    pub initial_balance_minor: i64,
    pub color: String,
    pub icon: String,
}

pub fn save(conn: &Connection, i: AccountInput) -> Result<Value> {
    let name = v::text("name", "Nombre", &i.name, 80)?;
    let typ = v::one_of("type", &i.r#type, TYPES)?;
    let custom = if typ == "other" { v::opt_text("custom_type", "Tipo", &i.custom_type, 40)? } else { None };
    crate::currencies::ensure(conn, "currency", &i.currency)?;
    if i.initial_balance_minor.abs() > v::MAX_MINOR {
        return Err(AppError::invalid("initial_balance_minor", "El saldo supera el máximo permitido"));
    }
    let (color, icon, now) = (v::color(&i.color)?, v::icon(&i.icon)?, db::now());
    let id = match i.id {
        Some(id) => {
            if currency_of(conn, "id", &id)? != i.currency
                && db::count(conn, "SELECT count(*) FROM transactions WHERE account_id = ?1 OR to_account_id = ?1", [&id])? > 0
            {
                return Err(AppError::invalid("currency", "La cuenta ya tiene movimientos: su moneda no puede cambiar"));
            }
            conn.execute(
                "UPDATE accounts SET name=?2, type=?3, custom_type=?4, currency=?5, initial_balance_minor=?6, color=?7, icon=?8, updated_at=?9 WHERE id=?1",
                params![id, name, typ, custom, i.currency, i.initial_balance_minor, color, icon, now],
            )?;
            id
        }
        None => {
            let id = db::new_id();
            conn.execute(
                "INSERT INTO accounts (id, name, type, custom_type, currency, initial_balance_minor, color, icon, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
                params![id, name, typ, custom, i.currency, i.initial_balance_minor, color, icon, now],
            )?;
            id
        }
    };
    Ok(json!({ "id": id }))
}

pub fn set_active(conn: &Connection, id: &str, active: bool) -> Result<Value> {
    if !active {
        let n = db::count(conn, "SELECT count(*) FROM subscriptions WHERE account_id = ?1 AND status = 'active'", [id])?
            + db::count(conn, "SELECT count(*) FROM recurring_rules WHERE (account_id = ?1 OR to_account_id = ?1) AND status = 'active'", [id])?;
        if n > 0 {
            return Err(AppError::conflict(format!(
                "La cuenta paga {n} suscripción(es) o movimiento(s) recurrente(s). Asígnales otra cuenta antes de desactivarla"
            )));
        }
    }
    if conn.execute("UPDATE accounts SET is_active = ?2, updated_at = ?3 WHERE id = ?1", params![id, active, db::now()])? == 0 {
        return Err(AppError::not_found("Cuenta"));
    }
    Ok(json!({}))
}

pub fn delete(conn: &Connection, id: &str) -> Result<Value> {
    let n = db::count(
        conn,
        "SELECT (SELECT count(*) FROM transactions WHERE account_id = ?1 OR to_account_id = ?1)
              + (SELECT count(*) FROM subscriptions WHERE account_id = ?1)
              + (SELECT count(*) FROM subscription_payments WHERE account_id = ?1)
              + (SELECT count(*) FROM recurring_rules WHERE account_id = ?1 OR to_account_id = ?1)",
        [id],
    )?;
    if n > 0 {
        return Err(AppError::conflict(
            "La cuenta tiene historial (incluida la papelera) y no se puede eliminar. Desactívala para dejar de usarla",
        ));
    }
    if conn.execute("DELETE FROM accounts WHERE id = ?1", [id])? == 0 {
        return Err(AppError::not_found("Cuenta"));
    }
    conn.execute("DELETE FROM app_settings WHERE key = 'default_account_id' AND value = ?1", [json!(id).to_string()])?;
    conn.execute("DELETE FROM demo_records WHERE record_id = ?1", [id])?;
    Ok(json!({}))
}
