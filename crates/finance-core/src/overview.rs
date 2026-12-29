//! Cálculos agregados del panel. Todo sale de los registros de la base de datos.
use crate::{accounts, budgets, calendar, db, error::{AppError, Result}, money::{Acc, Converter, Total}, schedule, subscriptions::field, transactions, validate as v};
use chrono::{Datelike, NaiveDate};
use rusqlite::Connection;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};

pub struct Flow {
    pub income: Acc,
    pub expense: Acc,
}

/// Ingresos y gastos del periodo. Las transferencias quedan fuera por definición.
pub fn flow(conn: &Connection, conv: &Converter, from: NaiveDate, to: NaiveDate) -> Result<Flow> {
    let mut f = Flow { income: Acc::default(), expense: Acc::default() };
    for t in db::rows(
        conn,
        "SELECT type, currency, date, sum(amount_minor) AS minor FROM transactions
         WHERE deleted_at IS NULL AND type <> 'transfer' AND date BETWEEN ?1 AND ?2 GROUP BY 1, 2, 3",
        [from.to_string(), to.to_string()],
    )? {
        let acc = if t["type"] == "income" { &mut f.income } else { &mut f.expense };
        conv.add(acc, t["minor"].as_i64().unwrap_or(0), field(&t, "currency"), &conv.primary, v::date("date", field(&t, "date"))?);
    }
    Ok(f)
}

pub fn net(i: &Total, e: &Total) -> Total {
    let mut missing: Vec<String> = i.missing.iter().chain(&e.missing).cloned().collect();
    missing.sort();
    missing.dedup();
    Total { minor: i.minor - e.minor, missing }
}

/// Importe por categoría, de mayor a menor.
pub fn by_category(conn: &Connection, conv: &Converter, kind: &str, from: NaiveDate, to: NaiveDate) -> Result<Vec<Value>> {
    let mut m: BTreeMap<String, (Value, Acc, i64)> = BTreeMap::new();
    for t in db::rows(
        conn,
        "SELECT t.category_id, c.name, c.color, c.icon, t.currency, t.date, sum(t.amount_minor) AS minor, count(*) AS n
         FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
         WHERE t.deleted_at IS NULL AND t.type = ?1 AND t.date BETWEEN ?2 AND ?3 GROUP BY t.category_id, t.currency, t.date",
        [kind, &from.to_string(), &to.to_string()],
    )? {
        let e = m.entry(field(&t, "category_id").to_string()).or_insert_with(|| {
            (json!({ "id": t["category_id"], "name": t["name"].as_str().unwrap_or("Sin categoría"), "color": t["color"].as_str().unwrap_or("#7c8aa0"),
                "icon": t["icon"].as_str().unwrap_or("circle") }), Acc::default(), 0)
        });
        conv.add(&mut e.1, t["minor"].as_i64().unwrap_or(0), field(&t, "currency"), &conv.primary, v::date("date", field(&t, "date"))?);
        e.2 += t["n"].as_i64().unwrap_or(0);
    }
    let mut out: Vec<Value> = m.into_values().map(|(mut c, a, n)| {
        c["minor"] = json!(conv.total(&a, &conv.primary).minor);
        c["count"] = json!(n);
        c
    }).collect();
    let sum: i64 = out.iter().map(|c| c["minor"].as_i64().unwrap_or(0)).sum();
    for c in &mut out {
        c["percent"] = json!(if sum > 0 { (c["minor"].as_i64().unwrap_or(0) as i128 * 1000 / sum as i128) as f64 / 10.0 } else { 0.0 });
    }
    out.sort_by_key(|c| -c["minor"].as_i64().unwrap_or(0));
    Ok(out)
}

/// Saldos por moneda al cierre de cada fecha (ordenadas), solo de cuentas activas.
pub fn balances_at(conn: &Connection, dates: &[NaiveDate]) -> Result<Vec<BTreeMap<String, i64>>> {
    let mut run: BTreeMap<String, i64> = BTreeMap::new();
    let mut cur: HashMap<String, String> = HashMap::new();
    for a in db::rows(conn, "SELECT id, currency, initial_balance_minor AS m FROM accounts WHERE is_active = 1", [])? {
        *run.entry(field(&a, "currency").to_string()).or_default() += a["m"].as_i64().unwrap_or(0);
        cur.insert(field(&a, "id").to_string(), field(&a, "currency").to_string());
    }
    let entries = db::rows(conn, "SELECT account_id, date, sum(signed_minor) AS m FROM ledger_entries GROUP BY 1, 2 ORDER BY date", [])?;
    let mut it = entries.iter().peekable();
    let mut out = Vec::with_capacity(dates.len());
    for d in dates {
        let d = d.to_string();
        while let Some(e) = it.next_if(|e| field(e, "date") <= d.as_str()) {
            if let Some(c) = cur.get(field(e, "account_id")) {
                *run.entry(c.clone()).or_default() += e["m"].as_i64().unwrap_or(0);
            }
        }
        out.push(run.clone());
    }
    Ok(out)
}

pub fn convert_balances(conv: &Converter, b: &BTreeMap<String, i64>, date: NaiveDate) -> Total {
    let mut acc = Acc::default();
    for (c, m) in b {
        conv.add(&mut acc, *m, c, &conv.primary, date);
    }
    conv.total(&acc, &conv.primary)
}

/// Divide el periodo en días, meses o años según su duración.
pub fn buckets(from: NaiveDate, to: NaiveDate) -> (&'static str, Vec<(NaiveDate, NaiveDate)>) {
    let days = (to - from).num_days() + 1;
    let unit = if days <= 62 { "day" } else if days <= 366 * 5 { "month" } else { "year" };
    let mut out = Vec::new();
    let mut d = from;
    while d <= to {
        let end = match unit {
            "day" => d,
            "month" => schedule::month_range(d).1,
            _ => schedule::year_range(d).1,
        }
        .min(to);
        out.push((d, end));
        d = schedule::plus_days(end, 1);
    }
    (unit, out)
}

pub fn series(conn: &Connection, conv: &Converter, from: NaiveDate, to: NaiveDate, today: NaiveDate) -> Result<Value> {
    let (unit, bs) = buckets(from, to);
    let ends: Vec<NaiveDate> = bs.iter().map(|b| b.1).collect();
    let bal = balances_at(conn, &ends)?;
    let mut flows: Vec<(Acc, Acc)> = vec![Default::default(); bs.len()];
    for t in db::rows(
        conn,
        "SELECT type, currency, date, sum(amount_minor) AS minor FROM transactions
         WHERE deleted_at IS NULL AND type <> 'transfer' AND date BETWEEN ?1 AND ?2 GROUP BY 1, 2, 3",
        [from.to_string(), to.to_string()],
    )? {
        let d = v::date("date", field(&t, "date"))?;
        let i = bs.partition_point(|b| b.1 < d);
        let acc = if t["type"] == "income" { &mut flows[i].0 } else { &mut flows[i].1 };
        conv.add(acc, t["minor"].as_i64().unwrap_or(0), field(&t, "currency"), &conv.primary, d);
    }
    let points: Vec<Value> = bs.iter().zip(&bal).zip(&flows).map(|(((a, b), bal), (i, e))| {
        // Un tramo en curso muestra el saldo de hoy; los futuros no tienen saldo.
        let balance = (*a <= today).then(|| convert_balances(conv, bal, *b).minor);
        json!({ "from": a.to_string(), "to": b.to_string(), "income": conv.total(i, &conv.primary).minor, "expense": conv.total(e, &conv.primary).minor, "balance": balance })
    }).collect();
    Ok(json!({ "unit": unit, "points": points }))
}

pub fn build(conn: &Connection, from: NaiveDate, to: NaiveDate, today: NaiveDate) -> Result<Value> {
    if to < from || (to - from).num_days() > 366 * 50 {
        return Err(AppError::invalid("to", "El periodo no es válido"));
    }
    let conv = Converter::load(conn)?;
    let p = conv.primary.clone();
    let (pf, pt) = schedule::previous(from, to);
    let summarize = |f: Flow| {
        let (i, e) = (conv.total(&f.income, &p), conv.total(&f.expense, &p));
        json!({ "net": net(&i, &e), "income": i, "expense": e })
    };
    let recent = transactions::list(conn, transactions::Filter { is_desc: true, page_size: 8, to: Some(today.to_string()), ..Default::default() })?;
    let upcoming: Vec<Value> = calendar::range(conn, today - chrono::Days::new(60), schedule::plus_days(today, 30), today)?
        .into_iter()
        .filter(|e| {
            let s = field(e, "status");
            (e["kind"] == "subscription" && s != "paused") || (e["kind"] == "recurring" && e["flow"] == "expense")
        })
        .collect();
    let reference = if (from..=to).contains(&today) { today } else { to };
    Ok(json!({
        "currency": p, "from": from.to_string(), "to": to.to_string(), "previous_from": pf.to_string(), "previous_to": pt.to_string(),
        "balance": accounts::totals(conn, &conv, today)?,
        "current": summarize(flow(conn, &conv, from, to)?),
        "previous": summarize(flow(conn, &conv, pf, pt)?),
        "by_category": by_category(conn, &conv, "expense", from, to)?,
        "series": series(conn, &conv, from, to, today)?,
        "recent": recent["items"], "upcoming": upcoming,
        "budgets": budgets::list(conn, reference)?,
        "year": from.year(),
    }))
}
