//! Avisos locales. Se calculan a partir del estado real; solo se guarda si se leyeron,
//! descartaron o mostraron en el escritorio.
use crate::{budgets, calendar, db, error::Result, money::Converter, savings, schedule, settings, subscriptions::field, validate as v};
use chrono::{Days, NaiveDate};
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use std::collections::HashMap;

pub fn list(conn: &Connection, today: NaiveDate) -> Result<Vec<Value>> {
    let st = settings::load(conn)?;
    let n = &st.notifications;
    if !n.enabled {
        return Ok(vec![]);
    }
    let conv = Converter::load(conn)?;
    let money = |r: &Value, k: &str| conv.format(r[k].as_i64().unwrap_or(0), field(r, "currency"), st.comma_decimal());
    let mut out: Vec<Value> = Vec::new();
    let mut push = |key: String, level: &str, date: &str, title: String, body: String, route: String| {
        out.push(json!({ "key": key, "level": level, "date": date, "title": title, "body": body, "route": route }));
    };
    let until = schedule::plus_days(today, n.days_before as u64);
    // La ventana hacia atrás recupera eventos y ocurrencias recientes sin atender.
    for e in calendar::range(conn, today - Days::new(60), until, today)? {
        let (date, title, id, status) = (field(&e, "date"), field(&e, "title"), field(&e, "ref_id"), field(&e, "status"));
        let days = (v::date("date", date)? - today).num_days();
        let when = match days {
            0 => "hoy".to_string(),
            1 => "mañana".to_string(),
            d if d > 1 => format!("en {d} días"),
            -1 => "ayer".to_string(),
            d => format!("hace {} días", -d),
        };
        match field(&e, "kind") {
            "subscription" if n.subscriptions && status == "upcoming" => push(
                format!("sub:{id}:{date}"), "info", date, format!("{title} se renueva {when}"), money(&e, "amount_minor"), format!("/subscriptions?id={id}")),
            "subscription" if n.subscriptions && e["is_actionable"] == true => push(
                format!("sub-due:{id}:{date}"), if days < 0 { "critical" } else { "warning" }, date,
                format!("Pago pendiente: {title}"), format!("{} · venció {when}", money(&e, "amount_minor")).replace("venció hoy", "vence hoy"), format!("/subscriptions?id={id}")),
            "recurring" if n.recurring && days <= 0 && e["is_actionable"] == true => push(
                format!("rule:{id}:{date}"), "warning", date, format!("Por registrar: {title}"), format!("{} · programado {when}", money(&e, "amount_minor")), "/transactions?tab=recurring".into()),
            "event" if n.events && e["is_done"] == false => push(
                format!("event:{id}:{date}"), if days < 0 { "warning" } else { "info" }, date, title.to_string(), format!("Evento {when}"), format!("/calendar?date={date}")),
            "goal" if n.goals && status != "completed" => push(
                format!("goal-date:{id}:{date}"), "warning", date, format!("Fecha límite de «{title}»"), format!("Vence {when}").replace("Vence hace", "Venció hace").replace("Vence ayer", "Venció ayer"), format!("/savings?id={id}")),
            _ => {}
        }
    }
    if n.budgets {
        for b in budgets::list(conn, today)? {
            let (w, state) = (field(&b, "window_from"), field(&b, "state"));
            let current = w <= today.to_string().as_str() && field(&b, "window_to") >= today.to_string().as_str();
            if b["is_alert"] == false || state == "ok" || !current {
                continue;
            }
            let (id, cat) = (field(&b, "id"), field(&b, "category_name"));
            let body = format!("{} de {} ({:.0} %)", money(&b, "spent_minor"), money(&b, "amount_minor"), b["percent"].as_f64().unwrap_or(0.0));
            let (level, title) = if state == "over" { ("critical", format!("Presupuesto de {cat} superado")) } else { ("warning", format!("Presupuesto de {cat} cerca del límite")) };
            push(format!("budget:{id}:{w}:{state}"), level, &today.to_string(), title, body, "/budgets".into());
        }
    }
    if n.goals {
        for g in savings::list(conn)? {
            if g["is_reached"] == true && g["is_archived"] == false {
                push(format!("goal:{}:{}", field(&g, "id"), g["target_minor"]), "good", &today.to_string(), format!("Meta alcanzada: {}", field(&g, "name")),
                    format!("Has reunido {}", money(&g, "saved_minor")), format!("/savings?id={}", field(&g, "id")));
            }
        }
    }
    let states: HashMap<String, Value> = db::rows(conn, "SELECT * FROM notification_states", [])?.into_iter().map(|s| (field(&s, "key").to_string(), s)).collect();
    out.retain_mut(|x| {
        let s = states.get(field(x, "key"));
        let flag = |k: &str| s.is_some_and(|s| s[k] == true);
        x["is_read"] = json!(flag("is_read"));
        x["is_delivered"] = json!(flag("is_delivered"));
        !flag("is_dismissed")
    });
    let rank = |x: &Value| match field(x, "level") { "critical" => 0, "warning" => 1, "good" => 2, _ => 3 };
    out.sort_by(|a, b| (a["is_read"] == true, rank(a), field(a, "date")).cmp(&(b["is_read"] == true, rank(b), field(b, "date"))));
    Ok(out)
}

pub fn mark(conn: &Connection, keys: &[String], state: &str) -> Result<Value> {
    let col = v::one_of("state", state, &["read", "dismissed", "delivered"])?;
    for k in keys.iter().take(500) {
        conn.execute(
            &format!("INSERT INTO notification_states (key, is_{col}, updated_at) VALUES (?1, 1, ?2)
                      ON CONFLICT(key) DO UPDATE SET is_{col} = 1, updated_at = excluded.updated_at"),
            params![k, db::now()],
        )?;
    }
    Ok(json!({}))
}
