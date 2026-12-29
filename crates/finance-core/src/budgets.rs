use crate::{categories, currencies, db, error::{AppError, Result}, money::{Acc, Converter}, schedule, settings, subscriptions::field, validate as v};
use chrono::NaiveDate;
use rusqlite::{params, Connection};
use serde::Deserialize;
use serde_json::{json, Value};

/// Ventana del presupuesto que contiene `date`.
fn window(b: &Value, date: NaiveDate, sunday: bool) -> Result<(NaiveDate, NaiveDate)> {
    Ok(match field(b, "period") {
        "weekly" => {
            let s = schedule::week_start(date, sunday);
            (s, schedule::plus_days(s, 6))
        }
        "monthly" => schedule::month_range(date),
        "yearly" => schedule::year_range(date),
        _ => (v::date("start_date", field(b, "start_date"))?, v::date("end_date", field(b, "end_date"))?),
    })
}

/// Presupuestos con su consumo real en la ventana que contiene `date`.
pub fn list(conn: &Connection, date: NaiveDate) -> Result<Vec<Value>> {
    let conv = Converter::load(conn)?;
    let sunday = settings::load(conn)?.week_start == "sunday";
    let mut out = db::rows(
        conn,
        "SELECT b.*, c.name AS category_name, c.color AS category_color, c.icon AS category_icon
         FROM budgets b JOIN categories c ON c.id = b.category_id ORDER BY b.period = 'custom', c.name COLLATE NOCASE",
        [],
    )?;
    for b in &mut out {
        let (from, to) = window(b, date, sunday)?;
        let cur = field(b, "currency").to_string();
        let mut acc = Acc::default();
        for t in db::rows(
            conn,
            "SELECT date, currency, sum(amount_minor) AS minor FROM transactions
             WHERE deleted_at IS NULL AND type = 'expense' AND category_id = ?1 AND date BETWEEN ?2 AND ?3 GROUP BY 1, 2",
            params![field(b, "category_id"), from.to_string(), to.to_string()],
        )? {
            conv.add(&mut acc, t["minor"].as_i64().unwrap_or(0), field(&t, "currency"), &cur, v::date("date", field(&t, "date"))?);
        }
        let spent = conv.total(&acc, &cur);
        let amount = b["amount_minor"].as_i64().unwrap_or(1);
        // Porcentaje con un decimal, truncado para no anunciar 100 % antes de alcanzarlo.
        let permille = (spent.minor as i128 * 1000 / amount as i128) as i64;
        let threshold = b["alert_threshold"].as_i64().unwrap_or(80);
        b["window_from"] = json!(from.to_string());
        b["window_to"] = json!(to.to_string());
        b["spent_minor"] = json!(spent.minor);
        b["missing"] = json!(spent.missing);
        b["remaining_minor"] = json!(amount - spent.minor);
        b["percent"] = json!(permille as f64 / 10.0);
        b["state"] = json!(if spent.minor > amount { "over" } else if permille >= threshold * 10 { "warning" } else { "ok" });
    }
    Ok(out)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BudgetInput {
    pub id: Option<String>,
    pub category_id: String,
    pub period: String,
    pub amount_minor: i64,
    pub currency: String,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    #[serde(default = "eighty")]
    pub alert_threshold: i64,
    #[serde(default = "yes")]
    pub is_alert: bool,
}
fn eighty() -> i64 {
    80
}
fn yes() -> bool {
    true
}

pub fn save(conn: &Connection, i: BudgetInput) -> Result<Value> {
    categories::ensure(conn, &i.category_id, "expense")?;
    let period = v::one_of("period", &i.period, &["weekly", "monthly", "yearly", "custom"])?;
    let amount = v::amount("amount_minor", i.amount_minor)?;
    currencies::ensure(conn, "currency", &i.currency)?;
    if !(1..=100).contains(&i.alert_threshold) {
        return Err(AppError::invalid("alert_threshold", "El aviso debe estar entre 1 % y 100 %"));
    }
    let (mut from, mut to) = (None, None);
    if period == "custom" {
        let a = v::date("start_date", i.start_date.as_deref().unwrap_or(""))?;
        let b = v::date("end_date", i.end_date.as_deref().unwrap_or(""))?;
        if b < a {
            return Err(AppError::invalid("end_date", "La fecha final debe ser posterior a la inicial"));
        }
        (from, to) = (Some(a.to_string()), Some(b.to_string()));
    } else if db::count(
        conn,
        "SELECT count(*) FROM budgets WHERE category_id = ?1 AND period = ?2 AND id <> ?3",
        params![i.category_id, period, i.id.as_deref().unwrap_or("")],
    )? > 0
    {
        return Err(AppError::invalid("category_id", "Ya existe un presupuesto de esa categoría para el mismo periodo"));
    }
    let is_new = i.id.is_none();
    let id = i.id.unwrap_or_else(db::new_id);
    let sql = if is_new {
        "INSERT INTO budgets (id, category_id, period, amount_minor, currency, start_date, end_date, alert_threshold, is_alert, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?10)"
    } else {
        "UPDATE budgets SET category_id=?2, period=?3, amount_minor=?4, currency=?5, start_date=?6, end_date=?7, alert_threshold=?8, is_alert=?9, updated_at=?10 WHERE id=?1"
    };
    let n = conn.execute(sql, params![id, i.category_id, period, amount, i.currency, from, to, i.alert_threshold, i.is_alert, db::now()])?;
    if n == 0 {
        return Err(AppError::not_found("Presupuesto"));
    }
    Ok(json!({ "id": id }))
}

pub fn delete(conn: &Connection, id: &str) -> Result<Value> {
    if conn.execute("DELETE FROM budgets WHERE id = ?1", [id])? == 0 {
        return Err(AppError::not_found("Presupuesto"));
    }
    Ok(json!({}))
}
