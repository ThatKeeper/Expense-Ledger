use crate::{db, error::{AppError, Result}, money::Converter, settings, validate as v};
use chrono::NaiveDate;
use rusqlite::{params, Connection};
use rust_decimal::Decimal;
use serde::Deserialize;
use serde_json::{json, Value};

pub fn ensure(conn: &Connection, field: &'static str, code: &str) -> Result<()> {
    if db::count(conn, "SELECT count(*) FROM currencies WHERE code = ?1", [code])? == 0 {
        return Err(AppError::invalid(field, format!("La moneda {code} no está configurada")));
    }
    Ok(())
}

fn is_displayed(conn: &Connection, code: &str) -> Result<bool> {
    let s = settings::load(conn)?;
    Ok(s.primary_currency == code || s.secondary_currency.as_deref() == Some(code))
}

pub fn list(conn: &Connection) -> Result<Vec<Value>> {
    db::rows(
        conn,
        "SELECT c.code, c.name, c.symbol, c.decimals, c.is_active,
                EXISTS (SELECT 1 FROM accounts WHERE currency = c.code)
                OR EXISTS (SELECT 1 FROM subscriptions WHERE currency = c.code)
                OR EXISTS (SELECT 1 FROM subscription_payments WHERE currency = c.code)
                OR EXISTS (SELECT 1 FROM transactions WHERE original_currency = c.code)
                OR EXISTS (SELECT 1 FROM budgets WHERE currency = c.code)
                OR EXISTS (SELECT 1 FROM savings_goals WHERE currency = c.code)
                OR EXISTS (SELECT 1 FROM financial_events WHERE currency = c.code) AS is_used
         FROM currencies c ORDER BY c.code",
        [],
    )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CurrencyInput {
    pub code: String,
    pub name: String,
    pub symbol: String,
    #[serde(default = "two")]
    pub decimals: u32,
    #[serde(default = "yes")]
    pub is_active: bool,
}
fn two() -> u32 {
    2
}
fn yes() -> bool {
    true
}

pub fn save(conn: &Connection, i: CurrencyInput) -> Result<Value> {
    let code = i.code.trim().to_uppercase();
    if code.len() != 3 || !code.bytes().all(|b| b.is_ascii_uppercase()) {
        return Err(AppError::invalid("code", "Usa el código ISO de tres letras, por ejemplo EUR"));
    }
    if i.decimals > 4 {
        return Err(AppError::invalid("decimals", "Se admiten entre 0 y 4 decimales"));
    }
    if !i.is_active && is_displayed(conn, &code)? {
        return Err(AppError::conflict("No se puede desactivar la moneda principal ni la secundaria"));
    }
    let used = list(conn)?.iter().any(|c| c["code"] == code.as_str() && c["is_used"] == true && c["decimals"] != i.decimals);
    if used {
        return Err(AppError::invalid("decimals", "La moneda ya tiene importes registrados: sus decimales no pueden cambiar"));
    }
    conn.execute(
        "INSERT INTO currencies (code, name, symbol, decimals, is_active, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(code) DO UPDATE SET name = excluded.name, symbol = excluded.symbol,
           decimals = excluded.decimals, is_active = excluded.is_active",
        params![code, v::text("name", "Nombre", &i.name, 60)?, v::text("symbol", "Símbolo", &i.symbol, 6)?, i.decimals, i.is_active, db::now()],
    )?;
    Ok(json!({ "code": code }))
}

pub fn delete(conn: &Connection, code: &str) -> Result<Value> {
    if is_displayed(conn, code)? {
        return Err(AppError::conflict("No se puede eliminar la moneda principal ni la secundaria. Elige otra antes"));
    }
    if list(conn)?.iter().any(|c| c["code"] == code && c["is_used"] == true) {
        return Err(AppError::conflict("La moneda está en uso. Puedes desactivarla para ocultarla de los formularios"));
    }
    conn.execute("DELETE FROM exchange_rates WHERE base_currency = ?1 OR quote_currency = ?1", [code])?;
    conn.execute("DELETE FROM currencies WHERE code = ?1", [code])?;
    Ok(json!({}))
}

pub fn rates(conn: &Connection) -> Result<Vec<Value>> {
    db::rows(
        conn,
        "SELECT id, base_currency, quote_currency, rate, effective_date FROM exchange_rates
         ORDER BY effective_date DESC, base_currency, quote_currency",
        [],
    )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RateInput {
    pub base_currency: String,
    pub quote_currency: String,
    pub rate: String,
    pub effective_date: String,
}

/// Guarda la tasa de un día. Repetir par y fecha corrige esa tasa; las fechas
/// anteriores conservan la suya.
pub fn save_rate(conn: &Connection, i: RateInput) -> Result<Value> {
    ensure(conn, "base_currency", &i.base_currency)?;
    ensure(conn, "quote_currency", &i.quote_currency)?;
    if i.base_currency == i.quote_currency {
        return Err(AppError::invalid("quote_currency", "Elige dos monedas distintas"));
    }
    let date = v::date("effective_date", &i.effective_date)?;
    let rate: Decimal = i.rate.trim().parse().map_err(|_| AppError::invalid("rate", "La tasa debe ser un número, por ejemplo 59.25"))?;
    if rate <= Decimal::ZERO || rate > Decimal::from(1_000_000_000) || rate.normalize().scale() > 10 {
        return Err(AppError::invalid("rate", "La tasa debe ser mayor que cero y tener como máximo 10 decimales"));
    }
    conn.execute(
        "INSERT INTO exchange_rates (id, base_currency, quote_currency, rate, effective_date, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(base_currency, quote_currency, effective_date) DO UPDATE SET rate = excluded.rate",
        params![db::new_id(), i.base_currency, i.quote_currency, rate.normalize().to_string(), date.to_string(), db::now()],
    )?;
    Ok(json!({}))
}

pub fn delete_rate(conn: &Connection, id: &str) -> Result<Value> {
    if conn.execute("DELETE FROM exchange_rates WHERE id = ?1", [id])? == 0 {
        return Err(AppError::not_found("Tasa"));
    }
    Ok(json!({}))
}

pub fn convert(conn: &Connection, minor: i64, from: &str, to: &str, date: NaiveDate) -> Result<Value> {
    Ok(json!({ "minor": Converter::load(conn)?.convert_minor(minor, from, to, date) }))
}
