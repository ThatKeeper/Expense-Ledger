//! Informes. Un modelo único (indicadores, serie y tablas) alimenta pantalla, CSV, JSON y PDF.
use crate::{budgets, db, error::{AppError, Result}, money::{Acc, Converter, Total}, overview, recurring::frequency_of, settings, subscriptions::{self, field}, validate as v};
use chrono::NaiveDate;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Serialize, Clone)]
#[serde(tag = "t", content = "v", rename_all = "snake_case")]
pub enum Cell {
    Text(String),
    Date(String),
    Int(i64),
    Percent(f64),
    Money { minor: i64, currency: String },
    Empty,
}
#[derive(Serialize)]
pub struct Kpi {
    pub label: String,
    pub value: Cell,
}
#[derive(Serialize)]
pub struct Table {
    pub title: String,
    pub columns: Vec<String>,
    pub rows: Vec<Vec<Cell>>,
}
#[derive(Serialize)]
pub struct Key {
    pub label: String,
    pub tone: &'static str,
}
#[derive(Serialize)]
pub struct Series {
    pub shape: &'static str,
    pub keys: Vec<Key>,
    pub labels: Vec<String>,
    pub values: Vec<Vec<i64>>,
}
#[derive(Serialize)]
pub struct Report {
    pub kind: String,
    pub title: String,
    pub from: String,
    pub to: String,
    pub currency: String,
    pub kpis: Vec<Kpi>,
    pub series: Option<Series>,
    pub tables: Vec<Table>,
    pub notes: Vec<String>,
}

#[derive(Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub kind: String,
    pub from: String,
    pub to: String,
    pub account_id: Option<String>,
    pub category_id: Option<String>,
}

fn text(s: impl Into<String>) -> Cell {
    Cell::Text(s.into())
}

pub fn frequency_label(s: &serde_json::Value) -> String {
    let n = s["interval_count"].as_i64().unwrap_or(1);
    match field(s, "frequency") {
        "weekly" => "Semanal".into(),
        "semimonthly" => "Quincenal".into(),
        "monthly" => "Mensual".into(),
        "quarterly" => "Trimestral".into(),
        "semiannual" => "Semestral".into(),
        "annual" => "Anual".into(),
        _ => {
            let u = match (field(s, "interval_unit"), n) {
                ("day", 1) => "día", ("day", _) => "días",
                ("week", 1) => "semana", ("week", _) => "semanas",
                ("month", 1) => "mes", ("month", _) => "meses",
                (_, 1) => "año", _ => "años",
            };
            if n == 1 { format!("Cada {u}") } else { format!("Cada {n} {u}") }
        }
    }
}

struct Row {
    typ: String,
    cat_id: String,
    cat: String,
    date: NaiveDate,
    currency: String,
    minor: i64,
}

/// Movimientos del periodo que cumplen los filtros del informe, sin transferencias.
fn fetch(conn: &Connection, r: &Request, from: NaiveDate, to: NaiveDate) -> Result<Vec<Row>> {
    let mut st = conn.prepare_cached(
        "SELECT t.type, coalesce(t.category_id, ''), coalesce(c.name, 'Sin categoría'), t.date, t.currency, t.amount_minor
         FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
         WHERE t.deleted_at IS NULL AND t.type <> 'transfer' AND t.date BETWEEN ?1 AND ?2
           AND (?3 = '' OR t.account_id = ?3) AND (?4 = '' OR t.category_id = ?4)",
    )?;
    let it = st.query_map(
        [from.to_string(), to.to_string(), r.account_id.clone().unwrap_or_default(), r.category_id.clone().unwrap_or_default()],
        |x| Ok((x.get::<_, String>(0)?, x.get::<_, String>(1)?, x.get::<_, String>(2)?, x.get::<_, String>(3)?, x.get::<_, String>(4)?, x.get::<_, i64>(5)?)),
    )?;
    it.map(|x| {
        let (typ, cat_id, cat, d, currency, minor) = x?;
        Ok(Row { typ, cat_id, cat, date: v::date("date", &d)?, currency, minor })
    })
    .collect()
}

pub fn build(conn: &Connection, r: &Request, today: NaiveDate) -> Result<Report> {
    let (from, to) = (v::date("from", &r.from)?, v::date("to", &r.to)?);
    if to < from {
        return Err(AppError::invalid("to", "La fecha final debe ser posterior a la inicial"));
    }
    if (to - from).num_days() > 366 * 50 {
        return Err(AppError::invalid("to", "El periodo máximo es de 50 años"));
    }
    let conv = Converter::load(conn)?;
    let cur = conv.primary.clone();
    let money = |minor: i64| Cell::Money { minor, currency: cur.clone() };
    let mut missing: Vec<String> = Vec::new();
    let mut note = |t: &Total| missing.extend(t.missing.iter().cloned());
    let mut rep = Report {
        kind: r.kind.clone(), title: String::new(), from: from.to_string(), to: to.to_string(), currency: cur.clone(),
        kpis: vec![], series: None, tables: vec![], notes: vec![],
    };
    let kpi = |label: &str, value: Cell| Kpi { label: label.into(), value };
    let cols = |c: &[&str]| c.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    let sum = |rows: &[Row], f: &dyn Fn(&Row) -> bool| -> Total {
        let mut a = Acc::default();
        for x in rows.iter().filter(|x| f(x)) {
            conv.add(&mut a, x.minor, &x.currency, &cur, x.date);
        }
        conv.total(&a, &cur)
    };
    let label = |unit: &str, d: NaiveDate| match unit { "day" => d.to_string(), "month" => d.to_string()[..7].to_string(), _ => d.to_string()[..4].to_string() };
    let category_table = |rows: &[Row], kind: &str, title: &str| -> Table {
        let mut names: BTreeMap<&str, &str> = BTreeMap::new();
        for x in rows.iter().filter(|x| x.typ == kind) {
            names.insert(&x.cat_id, &x.cat);
        }
        let total = sum(rows, &|x| x.typ == kind).minor;
        let mut out: Vec<(String, i64, i64)> = names.iter().map(|(id, n)| {
            let f = |x: &Row| x.typ == kind && x.cat_id == *id;
            (n.to_string(), sum(rows, &f).minor, rows.iter().filter(|x| f(x)).count() as i64)
        }).collect();
        out.sort_by_key(|x| -x.1);
        Table {
            title: title.into(), columns: cols(&["Categoría", "Movimientos", "Importe", "Porcentaje"]),
            rows: out.into_iter().map(|(n, m, c)| vec![text(n), Cell::Int(c), money(m), Cell::Percent(if total > 0 { (m as i128 * 1000 / total as i128) as f64 / 10.0 } else { 0.0 })]).collect(),
        }
    };

    match r.kind.as_str() {
        "monthly_summary" | "annual_summary" | "income_expense" | "expenses_by_category" => {
            let rows = fetch(conn, r, from, to)?;
            let (inc, exp) = (sum(&rows, &|x| x.typ == "income"), sum(&rows, &|x| x.typ == "expense"));
            note(&inc);
            note(&exp);
            let (unit, mut bs) = overview::buckets(from, to);
            let unit = if r.kind == "annual_summary" && unit == "day" { bs = vec![(from, to)]; "month" } else { unit };
            let points: Vec<(String, i64, i64)> = bs.iter().map(|(a, b)| {
                let inside = |x: &Row| x.date >= *a && x.date <= *b;
                (label(unit, *a), sum(&rows, &|x| x.typ == "income" && inside(x)).minor, sum(&rows, &|x| x.typ == "expense" && inside(x)).minor)
            }).collect();
            if r.kind == "expenses_by_category" {
                rep.title = "Gastos por categoría".into();
                let days = (to - from).num_days() + 1;
                rep.kpis = vec![kpi("Gasto total", money(exp.minor)), kpi("Promedio diario", money(exp.minor / days)), kpi("Movimientos", Cell::Int(rows.iter().filter(|x| x.typ == "expense").count() as i64))];
                let t = category_table(&rows, "expense", "Gastos por categoría");
                rep.series = Some(Series {
                    shape: "ranking", keys: vec![Key { label: "Gasto".into(), tone: "expense" }],
                    labels: t.rows.iter().map(|r| match &r[0] { Cell::Text(s) => s.clone(), _ => String::new() }).collect(),
                    values: t.rows.iter().map(|r| vec![match &r[2] { Cell::Money { minor, .. } => *minor, _ => 0 }]).collect(),
                });
                rep.tables.push(t);
            } else {
                rep.title = match r.kind.as_str() { "monthly_summary" => "Resumen mensual", "annual_summary" => "Resumen anual", _ => "Ingresos frente a gastos" }.into();
                let n = overview::net(&inc, &exp);
                let rate = if inc.minor > 0 { (n.minor as i128 * 1000 / inc.minor as i128) as f64 / 10.0 } else { 0.0 };
                rep.kpis = vec![kpi("Ingresos", money(inc.minor)), kpi("Gastos", money(exp.minor)), kpi("Diferencia", money(n.minor)), kpi("Ahorro sobre ingresos", Cell::Percent(rate))];
                rep.series = Some(Series {
                    shape: "bars", keys: vec![Key { label: "Ingresos".into(), tone: "income" }, Key { label: "Gastos".into(), tone: "expense" }],
                    labels: points.iter().map(|p| p.0.clone()).collect(), values: points.iter().map(|p| vec![p.1, p.2]).collect(),
                });
                let first = if unit == "day" { "Día" } else if unit == "month" { "Mes" } else { "Año" };
                let table = Table {
                    title: "Evolución".into(), columns: cols(&[first, "Ingresos", "Gastos", "Diferencia"]),
                    rows: points.iter().filter(|p| unit != "day" || p.1 != 0 || p.2 != 0).map(|p| vec![text(&p.0), money(p.1), money(p.2), money(p.1 - p.2)]).collect(),
                };
                if r.kind != "income_expense" {
                    rep.tables.push(category_table(&rows, "expense", "Gastos por categoría"));
                    rep.tables.push(category_table(&rows, "income", "Ingresos por categoría"));
                }
                rep.tables.push(table);
            }
        }
        "balance_evolution" => {
            rep.title = "Evolución de balances".into();
            let to = to.min(today).max(from);
            let (unit, bs) = overview::buckets(from, to);
            let mut dates = vec![from - chrono::Days::new(1)];
            dates.extend(bs.iter().map(|b| b.1));
            let bal = overview::balances_at(conn, &dates)?;
            let totals: Vec<Total> = bal.iter().zip(&dates).map(|(b, d)| overview::convert_balances(&conv, b, *d)).collect();
            totals.iter().for_each(&mut note);
            let codes: Vec<String> = bal.last().map(|b| b.keys().cloned().collect()).unwrap_or_default();
            let (a, z) = (totals[0].minor, totals[totals.len() - 1].minor);
            rep.kpis = vec![kpi("Balance inicial", money(a)), kpi("Balance final", money(z)), kpi("Variación", money(z - a))];
            let lbl: Vec<String> = bs.iter().map(|b| label(unit, b.0)).collect();
            rep.series = Some(Series { shape: "line", keys: vec![Key { label: "Balance total".into(), tone: "info" }], labels: lbl.clone(), values: totals[1..].iter().map(|t| vec![t.minor]).collect() });
            let mut columns = vec!["Cierre".to_string()];
            columns.extend(codes.iter().map(|c| format!("Saldo {c}")));
            columns.push(format!("Total en {cur}"));
            rep.tables.push(Table {
                title: "Balance al cierre".into(), columns,
                rows: bs.iter().enumerate().map(|(i, b)| {
                    let mut row = vec![Cell::Date(b.1.to_string())];
                    row.extend(codes.iter().map(|c| Cell::Money { minor: bal[i + 1].get(c).copied().unwrap_or(0), currency: c.clone() }));
                    row.push(money(totals[i + 1].minor));
                    row
                }).collect(),
            });
            rep.notes.push("Incluye las cuentas activas. Los filtros de cuenta y categoría no se aplican a este informe.".into());
        }
        "subscription_history" => {
            rep.title = "Historial de suscripciones".into();
            let ps: Vec<_> = subscriptions::payments(conn, from, to)?.into_iter().filter(|p| r.account_id.as_deref().is_none_or(|a| a.is_empty() || p["account_id"] == a)).collect();
            let mut acc = Acc::default();
            let mut per: BTreeMap<String, Acc> = BTreeMap::new();
            for p in ps.iter().filter(|p| p["status"] == "completed") {
                let d = v::date("paid_date", field(p, "paid_date"))?;
                let m = p["amount_minor"].as_i64().unwrap_or(0);
                conv.add(&mut acc, m, field(p, "currency"), &cur, d);
                conv.add(per.entry(d.to_string()[..7].into()).or_default(), m, field(p, "currency"), &cur, d);
            }
            let t = conv.total(&acc, &cur);
            note(&t);
            let n = |s: &str| ps.iter().filter(|p| p["status"] == s).count() as i64;
            rep.kpis = vec![kpi("Total pagado", money(t.minor)), kpi("Pagos completados", Cell::Int(n("completed"))), kpi("Omitidos", Cell::Int(n("skipped"))), kpi("Anulados", Cell::Int(n("voided")))];
            rep.series = Some(Series { shape: "bars", keys: vec![Key { label: "Pagado".into(), tone: "info" }], labels: per.keys().cloned().collect(), values: per.values().map(|a| vec![conv.total(a, &cur).minor]).collect() });
            rep.tables.push(Table {
                title: "Pagos".into(), columns: cols(&["Fecha de pago", "Vencimiento", "Suscripción", "Cuenta", "Estado", "Importe"]),
                rows: ps.iter().map(|p| vec![
                    p["paid_date"].as_str().map_or(Cell::Empty, |d| Cell::Date(d.into())), Cell::Date(field(p, "due_date").into()), text(field(p, "subscription_name")), text(field(p, "account_name")),
                    text(match field(p, "status") { "completed" => "Completado", "skipped" => "Omitido", _ => "Anulado" }),
                    Cell::Money { minor: p["amount_minor"].as_i64().unwrap_or(0), currency: field(p, "currency").into() },
                ]).collect(),
            });
        }
        "recurring_costs" => {
            rep.title = "Costes recurrentes".into();
            let subs: Vec<_> = subscriptions::list(conn, today)?.into_iter().filter(|s| s["status"] == "active"
                && r.account_id.as_deref().is_none_or(|a| a.is_empty() || s["account_id"] == a)
                && r.category_id.as_deref().is_none_or(|c| c.is_empty() || s["category_id"] == c)).collect();
            let (mut m, mut y) = (Acc::default(), Acc::default());
            for s in &subs {
                let price = s["price_minor"].as_i64().unwrap_or(0);
                match conv.convert(price, field(s, "currency"), &cur, today) {
                    Some(p) => {
                        conv.add_decimal(&mut m, frequency_of(s)?.monthly_cost(p));
                        conv.add_decimal(&mut y, frequency_of(s)?.annual_cost(p));
                    }
                    None => conv.add(&mut m, price, field(s, "currency"), &cur, today),
                }
            }
            let (mt, yt) = (conv.total(&m, &cur), conv.total(&y, &cur));
            note(&mt);
            rep.kpis = vec![kpi("Coste mensual equivalente", money(mt.minor)), kpi("Coste anual equivalente", money(yt.minor)), kpi("Suscripciones activas", Cell::Int(subs.len() as i64))];
            let mut ranked: Vec<_> = subs.iter().filter_map(|s| Some((field(s, "name").to_string(), s["monthly_converted_minor"].as_i64()?))).collect();
            ranked.sort_by_key(|x| -x.1);
            rep.series = Some(Series { shape: "ranking", keys: vec![Key { label: "Coste mensual".into(), tone: "info" }], labels: ranked.iter().map(|x| x.0.clone()).collect(), values: ranked.iter().map(|x| vec![x.1]).collect() });
            rep.tables.push(Table {
                title: "Suscripciones activas".into(), columns: cols(&["Suscripción", "Frecuencia", "Próximo cobro", "Precio", "Mensual", "Anual"]),
                rows: subs.iter().map(|s| {
                    let c = |k: &str| Cell::Money { minor: s[k].as_i64().unwrap_or(0), currency: field(s, "currency").into() };
                    vec![text(field(s, "name")), text(frequency_label(s)), Cell::Date(field(s, "next_due_date").into()), c("price_minor"), c("monthly_minor"), c("annual_minor")]
                }).collect(),
            });
            rep.notes.push("Refleja las suscripciones activas hoy, con independencia del periodo elegido.".into());
        }
        "budget_progress" => {
            rep.title = "Progreso de presupuestos".into();
            let reference = if (from..=to).contains(&today) { today } else { to };
            let bs: Vec<_> = budgets::list(conn, reference)?.into_iter().filter(|b| r.category_id.as_deref().is_none_or(|c| c.is_empty() || b["category_id"] == c)).collect();
            for b in &bs {
                note(&Total { minor: 0, missing: b["missing"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default() });
            }
            let n = |s: &str| bs.iter().filter(|b| b["state"] == s).count() as i64;
            rep.kpis = vec![kpi("Dentro del límite", Cell::Int(n("ok"))), kpi("Cerca del límite", Cell::Int(n("warning"))), kpi("Superados", Cell::Int(n("over")))];
            rep.tables.push(Table {
                title: "Presupuestos".into(), columns: cols(&["Categoría", "Desde", "Hasta", "Asignado", "Gastado", "Restante", "Consumido"]),
                rows: bs.iter().map(|b| {
                    let c = |k: &str| Cell::Money { minor: b[k].as_i64().unwrap_or(0), currency: field(b, "currency").into() };
                    vec![text(field(b, "category_name")), Cell::Date(field(b, "window_from").into()), Cell::Date(field(b, "window_to").into()), c("amount_minor"), c("spent_minor"), c("remaining_minor"), Cell::Percent(b["percent"].as_f64().unwrap_or(0.0))]
                }).collect(),
            });
            rep.notes.push(format!("Cada presupuesto se mide en la ventana que contiene el {}.", format_date(&reference.to_string(), &settings::load(conn)?.date_format)));
        }
        _ => return Err(AppError::invalid("kind", "El tipo de informe no existe")),
    }
    missing.sort();
    missing.dedup();
    if !missing.is_empty() {
        rep.notes.push(format!("Los totales no incluyen importes en {} porque no hay una tasa de cambio registrada.", missing.join(", ")));
    }
    let name = |sql: &str, id: &Option<String>| -> Result<Option<String>> {
        match id.as_deref().filter(|s| !s.is_empty()) {
            Some(id) => Ok(db::rows(conn, sql, [id])?.first().map(|x| field(x, "name").to_string())),
            None => Ok(None),
        }
    };
    if let Some(a) = name("SELECT name FROM accounts WHERE id = ?1", &r.account_id)? {
        rep.notes.push(format!("Filtro de cuenta: {a}"));
    }
    if let Some(c) = name("SELECT name FROM categories WHERE id = ?1", &r.category_id)? {
        rep.notes.push(format!("Filtro de categoría: {c}"));
    }
    Ok(rep)
}

pub fn format_date(iso: &str, fmt: &str) -> String {
    let p: Vec<&str> = iso.split('-').collect();
    if p.len() != 3 {
        return iso.into();
    }
    const M: [&str; 12] = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    match fmt {
        "yyyy-mm-dd" => iso.into(),
        "mm/dd/yyyy" => format!("{}/{}/{}", p[1], p[2], p[0]),
        "d mmm yyyy" => format!("{} {} {}", p[2].trim_start_matches('0'), p[1].parse::<usize>().ok().and_then(|m| M.get(m - 1)).unwrap_or(&""), p[0]),
        _ => format!("{}/{}/{}", p[2], p[1], p[0]),
    }
}
