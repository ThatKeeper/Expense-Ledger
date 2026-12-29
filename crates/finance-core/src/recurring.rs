//! Movimientos recurrentes del libro (salario, alquiler...), ajenos a las suscripciones.
use crate::{accounts, categories, db, error::{AppError, Result}, schedule::{self, Frequency, Weekend, FREQUENCIES}, transactions::{self, Origin, TxInput}, validate as v};
use chrono::{Datelike, NaiveDate};
use rusqlite::{params, Connection};
use serde::Deserialize;
use serde_json::{json, Value};

pub fn list(conn: &Connection, today: NaiveDate) -> Result<Vec<Value>> {
    db::rows(
        conn,
        "SELECT r.*, a.name AS account_name, a.currency, b.name AS to_account_name, b.currency AS to_currency,
                c.name AS category_name, c.color AS category_color, c.icon AS category_icon,
                (r.status = 'active' AND r.next_date <= ?1) AS is_due
         FROM recurring_rules r JOIN accounts a ON a.id = r.account_id
         LEFT JOIN accounts b ON b.id = r.to_account_id LEFT JOIN categories c ON c.id = r.category_id
         ORDER BY r.status = 'finished', r.status = 'paused', r.next_date",
        [today.to_string()],
    )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RuleInput {
    pub id: Option<String>,
    pub r#type: String,
    pub description: String,
    pub amount_minor: i64,
    pub account_id: String,
    pub to_account_id: Option<String>,
    pub to_amount_minor: Option<i64>,
    pub category_id: Option<String>,
    pub payment_method: Option<String>,
    pub notes: Option<String>,
    pub frequency: String,
    #[serde(default = "one")]
    pub interval_count: i64,
    #[serde(default = "month")]
    pub interval_unit: String,
    /// Días del mes elegidos («15,31»). Si están, sustituyen a la frecuencia.
    pub pay_days: Option<String>,
    #[serde(default = "none")]
    pub weekend_rule: String,
    /// Con días elegidos puede ir vacía: se calcula la primera a partir de hoy.
    pub next_date: String,
    pub end_date: Option<String>,
    #[serde(default)]
    pub is_auto: bool,
}
fn none() -> String {
    "none".into()
}
fn one() -> i64 {
    1
}
fn month() -> String {
    "month".into()
}

/// Próximas fechas de cobro desde `from`, incluida. Alimenta la vista previa del formulario.
pub fn preview(days: &str, weekend: &str, from: NaiveDate) -> Result<Vec<String>> {
    let (days, weekend) = (schedule::parse_days(days)?, Weekend::parse(weekend)?);
    let mut d = from.pred_opt().unwrap_or(from);
    Ok((0..6).map(|_| { d = schedule::next_pay_day(&days, weekend, d); d.to_string() }).collect())
}

pub fn save(conn: &Connection, mut i: RuleInput, today: NaiveDate) -> Result<Value> {
    let weekend = Weekend::parse(&i.weekend_rule)?;
    let days = i.pay_days.as_deref().filter(|d| !d.is_empty()).map(schedule::parse_days).transpose()?;
    if let Some(days) = &days {
        (i.frequency, i.interval_count, i.interval_unit) = ("custom".into(), 1, month());
        if i.next_date.is_empty() {
            i.next_date = schedule::next_pay_day(days, weekend, today.pred_opt().unwrap_or(today)).to_string();
        }
    } else {
        i.weekend_rule = none();
    }
    let pay_days = days.map(|d| d.iter().map(u32::to_string).collect::<Vec<_>>().join(","));
    v::one_of("type", &i.r#type, &["income", "expense", "transfer"])?;
    v::one_of("frequency", &i.frequency, FREQUENCIES)?;
    Frequency::parse(&i.frequency, i.interval_count, &i.interval_unit)?;
    let description = v::text("description", "Descripción", &i.description, 200)?;
    let amount = v::amount("amount_minor", i.amount_minor)?;
    let prev = i.id.as_ref().map(|id| db::one(conn, "Movimiento recurrente", "SELECT * FROM recurring_rules WHERE id = ?1", [id])).transpose()?;
    let old = |k: &str| prev.as_ref().and_then(|p| p[k].as_str());
    let cur = accounts::usable_currency(conn, "account_id", &i.account_id, old("account_id"))?;
    let next = v::date("next_date", &i.next_date)?;
    let end = v::opt_date("end_date", &i.end_date)?;
    if end.is_some_and(|e| e < next) {
        return Err(AppError::invalid("end_date", "La fecha final debe ser posterior a la próxima fecha"));
    }
    let transfer = i.r#type == "transfer";
    let to = i.to_account_id.clone().filter(|t| transfer && !t.is_empty());
    let mut to_amount = None;
    if transfer {
        let t = to.as_deref().ok_or_else(|| AppError::invalid("to_account_id", "Selecciona la cuenta de destino"))?;
        if t == i.account_id {
            return Err(AppError::invalid("to_account_id", "Las cuentas de origen y destino deben ser distintas"));
        }
        if accounts::usable_currency(conn, "to_account_id", t, old("to_account_id"))? != cur {
            to_amount = i.to_amount_minor.map(|a| v::amount("to_amount_minor", a)).transpose()?;
        }
    }
    let category = i.category_id.clone().filter(|c| !c.is_empty() && !transfer);
    if let Some(c) = &category {
        categories::ensure(conn, c, &i.r#type)?;
    }
    let method = i.payment_method.as_deref().filter(|m| !m.is_empty()).map(|m| v::one_of("payment_method", m, transactions::METHODS)).transpose()?;
    let notes = v::opt_text("notes", "Notas", &i.notes, 2000)?;
    // Conservar el ancla si no cambió la fecha evita perder el día 31 al editar en febrero.
    let anchor = match &prev {
        Some(p) if p["next_date"] == i.next_date.as_str() => p["anchor_day"].as_i64().unwrap_or(next.day() as i64),
        _ => next.day() as i64,
    };
    let is_new = i.id.is_none();
    let id = i.id.unwrap_or_else(db::new_id);
    if is_new {
        conn.execute(
            "INSERT INTO recurring_rules (id, type, description, amount_minor, account_id, frequency, anchor_day, next_date, to_account_id, created_at, updated_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?10)",
            params![id, i.r#type, description, amount, i.account_id, i.frequency, anchor, next.to_string(), to, db::now()],
        )?;
    }
    conn.execute(
        "UPDATE recurring_rules SET type=?2, description=?3, amount_minor=?4, account_id=?5, to_account_id=?6, to_amount_minor=?7,
           category_id=?8, payment_method=?9, notes=?10, frequency=?11, interval_count=?12, interval_unit=?13, anchor_day=?14,
           next_date=?15, end_date=?16, is_auto=?17, status = CASE status WHEN 'finished' THEN 'active' ELSE status END, updated_at=?18,
           pay_days=?19, weekend_rule=?20 WHERE id=?1",
        params![
            id, i.r#type, description, amount, i.account_id, to, to_amount, category, method, notes, i.frequency,
            i.interval_count, i.interval_unit, anchor, next.to_string(), end.map(|e| e.to_string()), i.is_auto, db::now(), pay_days, i.weekend_rule
        ],
    )?;
    Ok(json!({ "id": id }))
}

pub(crate) fn frequency_of(r: &Value) -> Result<Frequency> {
    Frequency::parse(r["frequency"].as_str().unwrap_or(""), r["interval_count"].as_i64().unwrap_or(1), r["interval_unit"].as_str().unwrap_or("month"))
}

/// Fecha siguiente de una regla, por días elegidos o por frecuencia.
pub(crate) fn next_after(r: &Value, d: NaiveDate) -> Result<NaiveDate> {
    match r["pay_days"].as_str() {
        Some(days) => Ok(schedule::next_pay_day(&schedule::parse_days(days)?, Weekend::parse(r["weekend_rule"].as_str().unwrap_or("none"))?, d)),
        None => Ok(frequency_of(r)?.next(d, r["anchor_day"].as_u64().unwrap_or(1) as u32)),
    }
}

fn rule(conn: &Connection, id: &str) -> Result<Value> {
    db::one(conn, "Movimiento recurrente", "SELECT * FROM recurring_rules WHERE id = ?1", [id])
}

fn advance(conn: &Connection, r: &Value) -> Result<()> {
    let d = v::date("next_date", r["next_date"].as_str().unwrap_or(""))?;
    let next = next_after(r, d)?.to_string();
    let finished = r["end_date"].as_str().is_some_and(|e| next.as_str() > e);
    conn.execute(
        "UPDATE recurring_rules SET next_date = ?2, status = CASE WHEN ?3 THEN 'finished' ELSE status END, updated_at = ?4 WHERE id = ?1",
        params![r["id"].as_str(), next, finished, db::now()],
    )?;
    Ok(())
}

/// Tras combinar datos de dos equipos, la próxima fecha no puede ser una ya registrada.
pub(crate) fn skip_posted(conn: &Connection) -> Result<()> {
    let taken = |r: &Value| db::count(conn, "SELECT count(*) FROM transactions WHERE recurring_rule_id = ?1 AND recurring_date = ?2", params![r["id"].as_str(), r["next_date"].as_str()]);
    for mut r in db::rows(conn, "SELECT * FROM recurring_rules WHERE status <> 'finished'", [])? {
        while r["status"] != "finished" && taken(&r)? > 0 {
            let at = r["updated_at"].clone();
            advance(conn, &r)?;
            conn.execute("UPDATE recurring_rules SET updated_at = ?2 WHERE id = ?1", params![r["id"].as_str(), at.as_str()])?;
            r = rule(conn, r["id"].as_str().unwrap_or(""))?;
        }
    }
    Ok(())
}

fn expect_occurrence(r: &Value, date: &str) -> Result<()> {
    if r["status"] != "active" {
        return Err(AppError::conflict("El movimiento recurrente no está activo"));
    }
    if r["next_date"] != date {
        return Err(AppError::conflict("Esa fecha ya fue registrada u omitida"));
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PostInput {
    pub id: String,
    /// Identifica la ocurrencia, así un doble clic no la duplica.
    pub date: String,
    /// Fecha e importe reales cuando no coinciden con lo programado.
    pub actual_date: Option<String>,
    pub amount_minor: Option<i64>,
}

/// Registra la ocurrencia pendiente.
pub fn post(conn: &Connection, i: &PostInput) -> Result<Value> {
    let (id, date) = (i.id.as_str(), i.date.as_str());
    let r = rule(conn, id)?;
    expect_occurrence(&r, date)?;
    let actual = v::opt_date("actual_date", &i.actual_date)?.map_or_else(|| date.to_string(), |d| d.to_string());
    let amount = i.amount_minor.map(|a| v::amount("amount_minor", a)).transpose()?;
    // Un importe distinto invalida el recibido que se había previsto: se vuelve a convertir.
    let to_amount = if amount.is_some() && amount != r["amount_minor"].as_i64() { None } else { r["to_amount_minor"].as_i64() };
    let s = |k: &str| r[k].as_str().map(str::to_string);
    let tx = TxInput {
        id: None,
        r#type: s("type").unwrap_or_default(),
        description: s("description").unwrap_or_default(),
        amount_minor: amount.or(r["amount_minor"].as_i64()).unwrap_or(0),
        currency: None,
        account_amount_minor: None,
        account_id: s("account_id").unwrap_or_default(),
        to_account_id: s("to_account_id"),
        to_amount_minor: to_amount,
        category_id: s("category_id"),
        date: actual,
        payment_method: s("payment_method"),
        notes: s("notes"),
    };
    let tid = transactions::create(conn, &tx, Origin { recurring: Some((id, date)), ..Default::default() })?;
    advance(conn, &r)?;
    Ok(json!({ "id": tid }))
}

pub fn skip(conn: &Connection, id: &str, date: &str) -> Result<Value> {
    let r = rule(conn, id)?;
    expect_occurrence(&r, date)?;
    advance(conn, &r)?;
    Ok(json!({}))
}

pub fn set_paused(conn: &Connection, id: &str, paused: bool) -> Result<Value> {
    rule(conn, id)?;
    conn.execute(
        "UPDATE recurring_rules SET status = ?2, updated_at = ?3 WHERE id = ?1 AND status <> 'finished'",
        params![id, if paused { "paused" } else { "active" }, db::now()],
    )?;
    Ok(json!({}))
}

/// Elimina la regla; los movimientos ya registrados permanecen en el libro.
pub fn delete(conn: &Connection, id: &str) -> Result<Value> {
    if conn.execute("DELETE FROM recurring_rules WHERE id = ?1", [id])? == 0 {
        return Err(AppError::not_found("Movimiento recurrente"));
    }
    Ok(json!({}))
}

/// Registra las ocurrencias vencidas de las reglas automáticas. Una regla que no pueda
/// registrarse (p. ej. falta una tasa) queda pendiente sin bloquear a las demás.
pub fn run_due(conn: &Connection, today: NaiveDate) -> Result<Value> {
    let ids: Vec<String> = conn
        .prepare("SELECT id FROM recurring_rules WHERE is_auto = 1 AND status = 'active' AND next_date <= ?1")?
        .query_map([today.to_string()], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    let (mut posted, mut failed) = (0, Vec::new());
    for id in ids {
        for _ in 0..1000 {
            let r = rule(conn, &id)?;
            let date = r["next_date"].as_str().unwrap_or("").to_string();
            if r["status"] != "active" || date > today.to_string() {
                break;
            }
            match post(conn, &PostInput { id: id.clone(), date: date.clone(), actual_date: None, amount_minor: None }) {
                Ok(_) => posted += 1,
                Err(e) => {
                    failed.push(json!({ "description": r["description"], "message": e.message }));
                    break;
                }
            }
        }
    }
    Ok(json!({ "posted": posted, "failed": failed }))
}
