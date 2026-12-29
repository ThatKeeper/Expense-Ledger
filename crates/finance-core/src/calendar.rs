//! Calendario financiero combinado y eventos manuales.
use crate::{currencies, db, error::{AppError, Result}, recurring::{self, frequency_of}, subscriptions::field, validate as v};
use chrono::NaiveDate;
use rusqlite::{params, Connection};
use serde::Deserialize;
use serde_json::{json, Value};

/// Eventos entre dos fechas: pagos reales, vencimientos proyectados, recurrentes, metas y eventos.
pub fn range(conn: &Connection, from: NaiveDate, to: NaiveDate, today: NaiveDate) -> Result<Vec<Value>> {
    if (to - from).num_days() > 800 {
        return Err(AppError::invalid("to", "El rango del calendario es demasiado amplio"));
    }
    let (f, t, now) = (from.to_string(), to.to_string(), today.to_string());
    let mut out = Vec::new();
    for s in db::rows(conn, "SELECT * FROM subscriptions WHERE status IN ('active', 'paused') AND next_due_date <= ?1", [&t])? {
        let (freq, anchor) = (frequency_of(&s)?, s["anchor_day"].as_u64().unwrap_or(1) as u32);
        let mut d = v::date("next_due_date", field(&s, "next_due_date"))?;
        let mut first = true;
        while d <= to {
            if d >= from {
                let status = if s["status"] == "paused" {
                    "paused"
                } else if d < today {
                    "overdue"
                } else if d == today {
                    "pending"
                } else {
                    "upcoming"
                };
                out.push(json!({ "date": d.to_string(), "kind": "subscription", "status": status, "title": s["name"], "amount_minor": s["price_minor"],
                    "currency": s["currency"], "ref_id": s["id"], "color": s["color"], "icon": s["icon"], "is_actionable": first && status != "paused" }));
            }
            if s["status"] == "paused" {
                break; // Una suscripción pausada muestra solo la fecha en que se detuvo.
            }
            first = false;
            d = freq.next(d, anchor);
        }
    }
    for p in db::rows(
        conn,
        "SELECT p.*, s.name, s.color, s.icon FROM subscription_payments p JOIN subscriptions s ON s.id = p.subscription_id
         WHERE p.status <> 'voided' AND coalesce(p.paid_date, p.due_date) BETWEEN ?1 AND ?2",
        [&f, &t],
    )? {
        let date = p["paid_date"].as_str().unwrap_or(field(&p, "due_date"));
        out.push(json!({ "date": date, "kind": "payment", "status": p["status"], "title": p["name"], "amount_minor": p["amount_minor"],
            "currency": p["currency"], "ref_id": p["subscription_id"], "color": p["color"], "icon": p["icon"], "is_actionable": false }));
    }
    for r in db::rows(
        conn,
        "SELECT r.*, a.currency, c.icon AS category_icon, c.color AS category_color FROM recurring_rules r JOIN accounts a ON a.id = r.account_id
         LEFT JOIN categories c ON c.id = r.category_id WHERE r.status = 'active' AND r.next_date <= ?1",
        [&t],
    )? {
        let mut d = v::date("next_date", field(&r, "next_date"))?;
        let mut first = true;
        while d <= to && r["end_date"].as_str().is_none_or(|e| d.to_string().as_str() <= e) {
            if d >= from {
                let status = if d < today { "overdue" } else if d == today { "pending" } else { "upcoming" };
                out.push(json!({ "date": d.to_string(), "kind": "recurring", "status": status, "title": r["description"], "amount_minor": r["amount_minor"],
                    "currency": r["currency"], "ref_id": r["id"], "flow": r["type"], "icon": r["category_icon"], "color": r["category_color"], "is_actionable": first }));
            }
            first = false;
            d = recurring::next_after(&r, d)?;
        }
    }
    for g in crate::savings::list(conn)? {
        let d = field(&g, "deadline");
        if g["is_archived"] == false && !d.is_empty() && d >= f.as_str() && d <= t.as_str() {
            let status = if g["is_reached"] == true { "completed" } else if d < now.as_str() { "overdue" } else { "upcoming" };
            out.push(json!({ "date": d, "kind": "goal", "status": status, "title": g["name"], "amount_minor": g["target_minor"],
                "currency": g["currency"], "ref_id": g["id"], "color": g["color"], "icon": g["icon"], "is_actionable": false }));
        }
    }
    for e in db::rows(conn, "SELECT * FROM financial_events WHERE date BETWEEN ?1 AND ?2", [&f, &t])? {
        let d = field(&e, "date");
        let status = if e["is_done"] == true { "completed" } else if d < now.as_str() { "overdue" } else if d == now { "pending" } else { "upcoming" };
        out.push(json!({ "date": d, "kind": "event", "status": status, "title": e["title"], "amount_minor": e["amount_minor"], "currency": e["currency"],
            "ref_id": e["id"], "notes": e["notes"], "is_done": e["is_done"], "is_actionable": true }));
    }
    out.sort_by(|a, b| (field(a, "date"), field(a, "title")).cmp(&(field(b, "date"), field(b, "title"))));
    Ok(out)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EventInput {
    pub id: Option<String>,
    pub title: String,
    pub date: String,
    pub amount_minor: Option<i64>,
    pub currency: Option<String>,
    pub notes: Option<String>,
    #[serde(default)]
    pub is_done: bool,
}

pub fn save_event(conn: &Connection, i: EventInput) -> Result<Value> {
    let amount = i.amount_minor.map(|a| v::amount("amount_minor", a)).transpose()?;
    let currency = match amount {
        Some(_) => {
            let c = i.currency.unwrap_or_default();
            currencies::ensure(conn, "currency", &c)?;
            Some(c)
        }
        None => None,
    };
    let id = i.id.unwrap_or_else(db::new_id);
    conn.execute(
        "INSERT INTO financial_events (id, title, date, amount_minor, currency, notes, is_done, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?8)
         ON CONFLICT(id) DO UPDATE SET title=excluded.title, date=excluded.date, amount_minor=excluded.amount_minor, currency=excluded.currency,
           notes=excluded.notes, is_done=excluded.is_done, updated_at=excluded.updated_at",
        params![id, v::text("title", "Título", &i.title, 120)?, v::date("date", &i.date)?.to_string(), amount, currency,
            v::opt_text("notes", "Notas", &i.notes, 1000)?, i.is_done, db::now()],
    )?;
    Ok(json!({ "id": id }))
}

pub fn delete_event(conn: &Connection, id: &str) -> Result<Value> {
    if conn.execute("DELETE FROM financial_events WHERE id = ?1", [id])? == 0 {
        return Err(AppError::not_found("Evento"));
    }
    Ok(json!({}))
}
