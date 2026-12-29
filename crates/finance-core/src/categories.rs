use crate::{db, error::{AppError, Result}, money::{Acc, Converter}, schedule, validate as v};
use chrono::NaiveDate;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};

const USES: &str = "(SELECT count(*) FROM transactions WHERE category_id = c.id)
  + (SELECT count(*) FROM budgets WHERE category_id = c.id)
  + (SELECT count(*) FROM subscriptions WHERE category_id = c.id)
  + (SELECT count(*) FROM recurring_rules WHERE category_id = c.id)";

pub fn list(conn: &Connection) -> Result<Vec<Value>> {
    db::rows(
        conn,
        &format!("SELECT c.id, c.name, c.kind, c.color, c.icon, {USES} AS use_count FROM categories c ORDER BY c.kind DESC, c.name = 'Otros', c.name COLLATE NOCASE"),
        [],
    )
}

/// Comprueba que la categoría exista y corresponda al tipo de movimiento.
pub fn ensure(conn: &Connection, id: &str, kind: &str) -> Result<()> {
    let k: Option<String> = conn.query_row("SELECT kind FROM categories WHERE id = ?1", [id], |r| r.get(0)).optional()?;
    match k {
        Some(k) if k == kind => Ok(()),
        Some(_) => Err(AppError::invalid("category_id", "La categoría no corresponde al tipo de movimiento")),
        None => Err(AppError::invalid("category_id", "La categoría ya no existe")),
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CategoryInput {
    pub id: Option<String>,
    pub name: String,
    pub kind: String,
    pub color: String,
    pub icon: String,
}

pub fn save(conn: &Connection, i: CategoryInput) -> Result<Value> {
    let name = v::text("name", "Nombre", &i.name, 50)?;
    let kind = v::one_of("kind", &i.kind, &["income", "expense"])?;
    let (color, icon, now) = (v::color(&i.color)?, v::icon(&i.icon)?, db::now());
    let dup = db::count(
        conn,
        "SELECT count(*) FROM categories WHERE kind = ?1 AND fold(name) = fold(?2) AND id <> ?3",
        params![kind, name, i.id.as_deref().unwrap_or("")],
    )?;
    if dup > 0 {
        return Err(AppError::invalid("name", "Ya existe una categoría con ese nombre"));
    }
    let id = match i.id {
        Some(id) => {
            let (old, uses): (String, i64) = conn
                .query_row(&format!("SELECT c.kind, {USES} FROM categories c WHERE c.id = ?1"), [&id], |r| Ok((r.get(0)?, r.get(1)?)))
                .optional()?
                .ok_or_else(|| AppError::not_found("Categoría"))?;
            if old != kind && uses > 0 {
                return Err(AppError::invalid("kind", "La categoría está en uso: no puede cambiar entre ingreso y gasto"));
            }
            conn.execute(
                "UPDATE categories SET name=?2, kind=?3, color=?4, icon=?5, updated_at=?6 WHERE id=?1",
                params![id, name, kind, color, icon, now],
            )?;
            id
        }
        None => {
            let id = db::new_id();
            conn.execute(
                "INSERT INTO categories (id, name, kind, color, icon, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?6)",
                params![id, name, kind, color, icon, now],
            )?;
            id
        }
    };
    Ok(json!({ "id": id }))
}

pub fn delete(conn: &Connection, id: &str) -> Result<Value> {
    let uses = db::count(conn, &format!("SELECT coalesce(max({USES}), 0) FROM categories c WHERE c.id = ?1"), [id])?;
    if uses > 0 {
        return Err(AppError::conflict(format!("La categoría se usa en {uses} registro(s) y no se puede eliminar")));
    }
    if conn.execute("DELETE FROM categories WHERE id = ?1", [id])? == 0 {
        return Err(AppError::not_found("Categoría"));
    }
    Ok(json!({}))
}

/// Estadísticas de una categoría: periodo elegido y serie de los últimos 12 meses.
pub fn stats(conn: &Connection, id: &str, from: NaiveDate, to: NaiveDate) -> Result<Value> {
    let conv = Converter::load(conn)?;
    let sum = |a: NaiveDate, b: NaiveDate| -> Result<(Acc, i64, i64)> {
        let mut acc = Acc::default();
        let mut n = 0;
        let mut max = 0;
        let mut st = conn.prepare_cached(
            "SELECT date, currency, amount_minor FROM transactions WHERE deleted_at IS NULL AND category_id = ?1 AND date BETWEEN ?2 AND ?3",
        )?;
        let it = st.query_map(params![id, a.to_string(), b.to_string()], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?))
        })?;
        for r in it {
            let (d, cur, minor) = r?;
            let d = v::date("date", &d)?;
            conv.add(&mut acc, minor, &cur, &conv.primary, d);
            max = max.max(conv.convert_minor(minor, &cur, &conv.primary, d).unwrap_or(0));
            n += 1;
        }
        Ok((acc, n, max))
    };
    let (acc, n, max) = sum(from, to)?;
    let total = conv.total(&acc, &conv.primary);
    let mut series = Vec::new();
    let mut m = schedule::add_months(schedule::month_range(to).0, 0, 1);
    for _ in 0..11 {
        m = schedule::month_range(m.pred_opt().unwrap_or(m)).0;
    }
    for _ in 0..12 {
        let (a, b) = schedule::month_range(m);
        series.push(json!({ "month": a.to_string()[..7], "minor": conv.total(&sum(a, b)?.0, &conv.primary).minor }));
        m = schedule::add_months(m, 1, 1);
    }
    Ok(json!({
        "currency": conv.primary, "total": total, "count": n, "max_minor": max,
        "average_minor": if n > 0 { total.minor / n } else { 0 }, "series": series,
    }))
}
