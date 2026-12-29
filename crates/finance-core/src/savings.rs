//! Objetivos de ahorro. Las aportaciones apartan dinero para una meta; no mueven saldo
//! entre cuentas (para eso existen las transferencias).
use crate::{currencies, db, error::{AppError, Result}, validate as v};
use rusqlite::{params, Connection};
use serde::Deserialize;
use serde_json::{json, Value};

const SELECT: &str = "SELECT g.*, coalesce((SELECT sum(CASE kind WHEN 'deposit' THEN amount_minor ELSE -amount_minor END)
    FROM savings_contributions WHERE goal_id = g.id), 0) AS saved_minor FROM savings_goals g";

fn with_progress(mut g: Value) -> Value {
    let (saved, target) = (g["saved_minor"].as_i64().unwrap_or(0), g["target_minor"].as_i64().unwrap_or(1));
    g["percent"] = json!((saved as i128 * 1000 / target as i128) as f64 / 10.0);
    g["is_reached"] = json!(saved >= target);
    g
}

pub fn list(conn: &Connection) -> Result<Vec<Value>> {
    Ok(db::rows(conn, &format!("{SELECT} ORDER BY g.is_archived, g.deadline IS NULL, g.deadline, g.name"), [])?.into_iter().map(with_progress).collect())
}

pub fn get(conn: &Connection, id: &str) -> Result<Value> {
    let mut g = with_progress(db::one(conn, "Objetivo", &format!("{SELECT} WHERE g.id = ?1"), [id])?);
    g["contributions"] = json!(db::rows(conn, "SELECT * FROM savings_contributions WHERE goal_id = ?1 ORDER BY date DESC, created_at DESC", [id])?);
    Ok(g)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GoalInput {
    pub id: Option<String>,
    pub name: String,
    pub description: Option<String>,
    pub target_minor: i64,
    pub currency: String,
    pub deadline: Option<String>,
    pub color: String,
    pub icon: String,
}

pub fn save(conn: &Connection, i: GoalInput) -> Result<Value> {
    let name = v::text("name", "Nombre", &i.name, 80)?;
    let desc = v::opt_text("description", "Descripción", &i.description, 500)?;
    let target = v::amount("target_minor", i.target_minor)?;
    currencies::ensure(conn, "currency", &i.currency)?;
    let deadline = v::opt_date("deadline", &i.deadline)?.map(|d| d.to_string());
    let (color, icon, now) = (v::color(&i.color)?, v::icon(&i.icon)?, db::now());
    let id = match i.id {
        Some(id) => {
            let g = get(conn, &id)?;
            if g["currency"] != i.currency.as_str() && g["contributions"].as_array().is_some_and(|c| !c.is_empty()) {
                return Err(AppError::invalid("currency", "El objetivo ya tiene aportaciones: su moneda no puede cambiar"));
            }
            conn.execute(
                "UPDATE savings_goals SET name=?2, description=?3, target_minor=?4, currency=?5, deadline=?6, color=?7, icon=?8, updated_at=?9 WHERE id=?1",
                params![id, name, desc, target, i.currency, deadline, color, icon, now],
            )?;
            id
        }
        None => {
            let id = db::new_id();
            conn.execute(
                "INSERT INTO savings_goals (id, name, description, target_minor, currency, deadline, color, icon, created_at, updated_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?9)",
                params![id, name, desc, target, i.currency, deadline, color, icon, now],
            )?;
            id
        }
    };
    Ok(json!({ "id": id }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ContributionInput {
    pub goal_id: String,
    pub kind: String,
    pub amount_minor: i64,
    pub date: String,
    pub notes: Option<String>,
}

pub fn contribute(conn: &Connection, i: ContributionInput) -> Result<Value> {
    let kind = v::one_of("kind", &i.kind, &["deposit", "withdrawal"])?;
    let amount = v::amount("amount_minor", i.amount_minor)?;
    let g = get(conn, &i.goal_id)?;
    if kind == "withdrawal" && amount > g["saved_minor"].as_i64().unwrap_or(0) {
        return Err(AppError::invalid("amount_minor", "La retirada supera lo acumulado en el objetivo"));
    }
    let id = db::new_id();
    conn.execute(
        "INSERT INTO savings_contributions (id, goal_id, kind, amount_minor, date, notes, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
        params![id, i.goal_id, kind, amount, v::date("date", &i.date)?.to_string(), v::opt_text("notes", "Notas", &i.notes, 500)?, db::now()],
    )?;
    Ok(json!({ "id": id }))
}

pub fn delete_contribution(conn: &Connection, id: &str) -> Result<Value> {
    let c = db::one(conn, "Aportación", "SELECT * FROM savings_contributions WHERE id = ?1", [id])?;
    conn.execute("DELETE FROM savings_contributions WHERE id = ?1", [id])?;
    if get(conn, c["goal_id"].as_str().unwrap_or(""))?["saved_minor"].as_i64() < Some(0) {
        return Err(AppError::conflict("Sin esa aportación el acumulado quedaría negativo. Elimina antes la retirada posterior"));
    }
    Ok(json!({}))
}

pub fn archive(conn: &Connection, id: &str, archived: bool) -> Result<Value> {
    if conn.execute("UPDATE savings_goals SET is_archived = ?2, updated_at = ?3 WHERE id = ?1", params![id, archived, db::now()])? == 0 {
        return Err(AppError::not_found("Objetivo"));
    }
    Ok(json!({}))
}

pub fn delete(conn: &Connection, id: &str) -> Result<Value> {
    if db::count(conn, "SELECT count(*) FROM savings_contributions WHERE goal_id = ?1", [id])? > 0 {
        return Err(AppError::conflict("El objetivo tiene historial de aportaciones. Archívalo para conservarlo"));
    }
    if conn.execute("DELETE FROM savings_goals WHERE id = ?1", [id])? == 0 {
        return Err(AppError::not_found("Objetivo"));
    }
    Ok(json!({}))
}
