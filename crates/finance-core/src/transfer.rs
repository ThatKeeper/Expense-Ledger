//! Exportación e importación: CSV, JSON y PDF.
use crate::{accounts, db, error::{AppError, Result}, money::{parse_minor, Converter}, pdf, reports::{self, Cell}, settings, subscriptions::field, transactions::{self, Filter, Origin, TxInput}, validate as v};
use chrono::NaiveDate;
use rusqlite::{params_from_iter, types::Value as Sql, Connection};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, HashSet};

pub struct File {
    pub name: String,
    pub bytes: Vec<u8>,
}

/// Tablas de la exportación completa, en orden de dependencias.
pub const TABLES: &[&str] = &[
    "currencies", "exchange_rates", "accounts", "categories", "recurring_rules", "subscriptions", "transactions", "subscription_payments",
    "budgets", "savings_goals", "savings_contributions", "financial_events", "app_settings", "notification_states", "demo_records",
];

#[derive(Deserialize)]
#[serde(tag = "what", rename_all = "snake_case", deny_unknown_fields)]
pub enum Export {
    Transactions { format: String, filter: Filter },
    Report { format: String, report: reports::Request },
    Full,
}

pub fn export(conn: &Connection, e: Export, today: NaiveDate) -> Result<File> {
    let bad = || AppError::invalid("format", "El formato de exportación no es válido");
    match e {
        Export::Transactions { format, filter } => {
            let rows = transactions::all(conn, &filter)?;
            let bytes = match format.as_str() {
                "csv" => transactions_csv(&Converter::load(conn)?, &rows),
                "json" => serde_json::to_vec_pretty(&json!({ "format": "finance-desk-transactions", "exported_at": db::now(), "transactions": rows }))?,
                _ => return Err(bad()),
            };
            Ok(File { name: format!("movimientos-{today}.{format}"), bytes })
        }
        Export::Report { format, report } => {
            let r = reports::build(conn, &report, today)?;
            let conv = Converter::load(conn)?;
            let bytes = match format.as_str() {
                "pdf" => pdf::render(&r, &conv, &settings::load(conn)?, &today.to_string())?,
                "json" => serde_json::to_vec_pretty(&r)?,
                "csv" => report_csv(&r, &conv),
                _ => return Err(bad()),
            };
            Ok(File { name: format!("{}-{}-{}.{format}", report.kind.replace('_', "-"), report.from, report.to), bytes })
        }
        Export::Full => Ok(File { name: format!("finance-desk-{today}.json"), bytes: full(conn)? }),
    }
}

/// Neutraliza textos que una hoja de cálculo interpretaría como fórmula.
fn csv_text(s: &str) -> String {
    let s = if s.starts_with(['=', '+', '-', '@', '\t', '\r']) { format!("'{s}") } else { s.to_string() };
    if s.contains([',', '"', '\n', '\r', ';']) { format!("\"{}\"", s.replace('"', "\"\"")) } else { s }
}
fn undo_guard(s: &str) -> &str {
    match s.strip_prefix('\'') {
        Some(r) if r.starts_with(['=', '+', '-', '@']) => r,
        _ => s,
    }
}
fn csv(lines: Vec<Vec<String>>) -> Vec<u8> {
    let mut s = String::from("\u{feff}"); // BOM: Excel reconoce así los acentos.
    for l in lines {
        s.push_str(&l.join(","));
        s.push_str("\r\n");
    }
    s.into_bytes()
}

const HEADERS: &[&str] = &[
    "id", "fecha", "tipo", "descripcion", "cantidad", "moneda", "cuenta", "cuenta_destino", "cantidad_destino", "cantidad_original",
    "moneda_original", "categoria", "metodo_pago", "notas", "origen", "creado",
];

fn transactions_csv(conv: &Converter, rows: &[Value]) -> Vec<u8> {
    let dec = |r: &Value, k: &str, c: &str| r[k].as_i64().map(|m| conv.to_decimal(m, field(r, c)).to_string()).unwrap_or_default();
    let mut out = vec![HEADERS.iter().map(|s| s.to_string()).collect()];
    for r in rows {
        out.push(vec![
            field(r, "id").into(), field(r, "date").into(),
            match field(r, "type") { "income" => "ingreso", "expense" => "gasto", _ => "transferencia" }.into(),
            csv_text(field(r, "description")), dec(r, "amount_minor", "currency"), field(r, "currency").into(),
            csv_text(field(r, "account_name")), csv_text(field(r, "to_account_name")), dec(r, "to_amount_minor", "to_currency"),
            dec(r, "original_amount_minor", "original_currency"), field(r, "original_currency").into(), csv_text(field(r, "category_name")),
            field(r, "payment_method").into(), csv_text(field(r, "notes")), field(r, "source").into(), field(r, "created_at").into(),
        ]);
    }
    csv(out)
}

fn report_csv(r: &reports::Report, conv: &Converter) -> Vec<u8> {
    let cell = |c: &Cell| match c {
        Cell::Text(s) => csv_text(s),
        Cell::Date(s) => s.clone(),
        Cell::Int(n) => n.to_string(),
        Cell::Percent(p) => format!("{p:.1}"),
        Cell::Money { minor, currency } => conv.to_decimal(*minor, currency).to_string(),
        Cell::Empty => String::new(),
    };
    // La moneda viaja en su propia columna para que los importes sigan siendo números.
    let mut out = vec![vec![csv_text(&r.title)], vec!["Desde".into(), r.from.clone(), "Hasta".into(), r.to.clone()], vec![]];
    for k in &r.kpis {
        let mut l = vec![csv_text(&k.label), cell(&k.value)];
        if let Cell::Money { currency, .. } = &k.value {
            l.push(currency.clone());
        }
        out.push(l);
    }
    for t in &r.tables {
        out.push(vec![]);
        out.push(vec![csv_text(&t.title)]);
        let is_money = |i: usize| t.rows.first().is_some_and(|r| matches!(r[i], Cell::Money { .. }));
        out.push(t.columns.iter().enumerate().flat_map(|(i, c)| if is_money(i) { vec![csv_text(c), "Moneda".into()] } else { vec![csv_text(c)] }).collect());
        for row in &t.rows {
            out.push(row.iter().flat_map(|c| match c { Cell::Money { currency, .. } => vec![cell(c), currency.clone()], c => vec![cell(c)] }).collect());
        }
    }
    out.extend(r.notes.iter().map(|n| vec![csv_text(n)]));
    csv(out)
}

fn full(conn: &Connection) -> Result<Vec<u8>> {
    let mut tables = Map::new();
    for t in TABLES {
        let mut st = conn.prepare(&format!("SELECT * FROM {t}"))?;
        let names: Vec<String> = st.column_names().map(|s| s.to_string()).collect();
        let mut rs = st.query([])?;
        let mut rows = Vec::new();
        while let Some(r) = rs.next()? {
            let mut m = Map::new();
            for (i, n) in names.iter().enumerate() {
                m.insert(n.clone(), match r.get::<_, Sql>(i)? { Sql::Null | Sql::Blob(_) => Value::Null, Sql::Integer(x) => x.into(), Sql::Real(x) => x.into(), Sql::Text(x) => x.into() });
            }
            rows.push(Value::Object(m));
        }
        tables.insert(t.to_string(), rows.into());
    }
    Ok(serde_json::to_vec_pretty(&json!({
        "format": "finance-desk-export", "app_version": env!("CARGO_PKG_VERSION"), "schema_version": db::schema_version(), "exported_at": db::now(), "tables": tables,
    }))?)
}

/// Sustituye todos los datos por los de una exportación completa. Se ejecuta dentro de
/// una transacción: si algo falla no cambia nada.
pub fn import_full(conn: &Connection, bytes: &[u8]) -> Result<Value> {
    let bad = |m: &str| AppError::new("import", m.to_string());
    let doc: Value = serde_json::from_slice(bytes).map_err(|_| bad("El archivo no es un JSON válido"))?;
    if doc["format"] != "finance-desk-export" {
        return Err(bad("El archivo no es una exportación completa de Finance Desk"));
    }
    match doc["schema_version"].as_i64() {
        Some(n) if (1..=db::schema_version()).contains(&n) => {}
        _ => return Err(bad("La exportación procede de una versión más reciente de Finance Desk")),
    }
    let tables = doc["tables"].as_object().ok_or_else(|| bad("La exportación está incompleta"))?;
    if let Some(t) = TABLES.iter().find(|t| !tables.get(**t).is_some_and(Value::is_array)) {
        return Err(bad(&format!("La exportación está incompleta: falta «{t}»")));
    }
    let backup_dir = settings::load(conn)?.backup_dir;
    conn.execute_batch("PRAGMA defer_foreign_keys = ON")?;
    for t in TABLES.iter().rev() {
        conn.execute(&format!("DELETE FROM {t}"), [])?;
    }
    let mut total = 0;
    for t in TABLES {
        let known: HashSet<String> = db::rows(conn, &format!("PRAGMA table_info({t})"), [])?.iter().map(|c| field(c, "name").to_string()).collect();
        for r in tables[*t].as_array().into_iter().flatten() {
            let r = r.as_object().ok_or_else(|| bad("La exportación contiene un registro no válido"))?;
            // Los nombres de columna solo se usan si existen en el esquema.
            let cols: Vec<&String> = r.keys().filter(|k| known.contains(*k)).collect();
            let vals: Vec<Sql> = cols.iter().map(|k| match &r[*k] {
                Value::Null => Ok(Sql::Null),
                Value::Bool(b) => Ok(Sql::Integer(*b as i64)),
                Value::Number(n) => n.as_i64().map(Sql::Integer).ok_or_else(|| bad("La exportación contiene un número no entero")),
                Value::String(s) => Ok(Sql::Text(s.clone())),
                _ => Err(bad("La exportación contiene un valor no válido")),
            }).collect::<Result<_>>()?;
            let marks: Vec<String> = (1..=cols.len()).map(|i| format!("?{i}")).collect();
            let names: Vec<&str> = cols.iter().map(|s| s.as_str()).collect();
            conn.prepare_cached(&format!("INSERT INTO {t} ({}) VALUES ({})", names.join(","), marks.join(",")))?.execute(params_from_iter(vals))?;
            total += 1;
        }
    }
    check_integrity(conn)?;
    settings::put(conn, "backup_dir", &json!(backup_dir))?;
    Ok(json!({ "count": total }))
}

/// Comprobaciones que el esquema no puede expresar por sí solo.
pub fn check_integrity(conn: &Connection) -> Result<()> {
    let bad = |m: &str| AppError::new("import", m.to_string());
    if !db::rows(conn, "PRAGMA foreign_key_check", [])?.is_empty() {
        return Err(bad("Los datos contienen referencias rotas"));
    }
    settings::load(conn).map_err(|_| bad("La configuración incluida no es válida"))?;
    Converter::load(conn)?;
    let broken = db::count(
        conn,
        "SELECT count(*) FROM subscription_payments p JOIN transactions t ON t.id = p.transaction_id
         WHERE p.status = 'completed' AND (t.deleted_at IS NOT NULL OR t.subscription_id IS NOT p.subscription_id OR t.amount_minor <> p.account_amount_minor)",
        [],
    )?;
    if broken > 0 {
        return Err(bad("Hay pagos de suscripción que no coinciden con su gasto"));
    }
    Ok(())
}

fn parse_csv(s: &str) -> Result<Vec<Vec<String>>> {
    let s = s.trim_start_matches('\u{feff}');
    let head = s.lines().next().unwrap_or("");
    let sep = if head.matches(';').count() > head.matches(',').count() { ';' } else { ',' };
    let (mut rows, mut row, mut cur, mut quoted) = (Vec::new(), Vec::new(), String::new(), false);
    let mut it = s.chars().peekable();
    while let Some(c) = it.next() {
        match c {
            '"' if quoted && it.peek() == Some(&'"') => {
                it.next();
                cur.push('"');
            }
            '"' if quoted || cur.is_empty() => quoted = !quoted,
            c if c == sep && !quoted => row.push(std::mem::take(&mut cur)),
            '\n' if !quoted => {
                row.push(std::mem::take(&mut cur));
                rows.push(std::mem::take(&mut row));
            }
            '\r' if !quoted => {}
            c => cur.push(c),
        }
    }
    if quoted {
        return Err(AppError::new("import", "El CSV tiene unas comillas sin cerrar"));
    }
    if !cur.is_empty() || !row.is_empty() {
        row.push(cur);
        rows.push(row);
    }
    rows.retain(|r| r.iter().any(|c| !c.trim().is_empty()));
    Ok(rows)
}

/// Importa movimientos desde CSV. Es atómico: con un solo error no se guarda nada.
/// Omite los que ya existen (mismo id, o mismos datos si el archivo no trae id).
pub fn import_csv(conn: &Connection, bytes: &[u8], today: NaiveDate) -> Result<Value> {
    let text = std::str::from_utf8(bytes).map_err(|_| AppError::new("import", "Guarda el CSV con codificación UTF-8"))?;
    let rows = parse_csv(text)?;
    let head: BTreeMap<String, usize> = rows.first().map(|h| h.iter().enumerate().map(|(i, c)| (db::fold(c.trim()), i)).collect()).unwrap_or_default();
    for need in ["fecha", "tipo", "cantidad", "cuenta"] {
        if !head.contains_key(need) {
            return Err(AppError::new("import", format!("Falta la columna «{need}» en la primera fila")));
        }
    }
    let accs = accounts::list(conn, today)?;
    let cats = crate::categories::list(conn)?;
    let conv = Converter::load(conn)?;
    let last = db::count(conn, "SELECT coalesce(max(rowid), 0) FROM transactions", [])?;
    let (mut added, mut skipped, mut errors) = (0, 0, Vec::new());
    for (n, r) in rows.iter().enumerate().skip(1) {
        let get = |k: &str| head.get(k).and_then(|i| r.get(*i)).map(|s| undo_guard(s.trim())).unwrap_or("");
        let line = || -> Result<Option<(TxInput, String)>> {
            let e = |m: String| AppError::new("import", m);
            let acc = |name: &str| accs.iter().find(|a| db::fold(field(a, "name")) == db::fold(name)).ok_or_else(|| e(format!("la cuenta «{name}» no existe")));
            let typ = match db::fold(get("tipo")).as_str() {
                "ingreso" | "income" => "income",
                "gasto" | "expense" => "expense",
                "transferencia" | "transfer" => "transfer",
                t => return Err(e(format!("el tipo «{t}» no es válido (ingreso, gasto o transferencia)"))),
            };
            let a = acc(get("cuenta"))?;
            let cur = field(a, "currency");
            if !get("moneda").is_empty() && !get("moneda").eq_ignore_ascii_case(cur) {
                return Err(e(format!("la moneda {} no es la de la cuenta ({cur}); usa «cantidad_original» y «moneda_original»", get("moneda"))));
            }
            let amount = |k: &str, c: &str| parse_minor(get(k), conv.decimals(c)).ok_or_else(|| e(format!("«{}» no es una cantidad válida (usa 1234.56)", get(k))));
            let main = amount("cantidad", cur)?;
            let to = if typ == "transfer" { Some(acc(get("cuenta_destino"))?) } else { None };
            let cat = match get("categoria") {
                "" => None,
                c => Some(cats.iter().find(|x| x["kind"] == typ && db::fold(field(x, "name")) == db::fold(c)).ok_or_else(|| e(format!("la categoría «{c}» no existe para ese tipo")))?),
            };
            let orig = get("moneda_original").to_uppercase();
            let foreign = !orig.is_empty() && orig != cur;
            Ok(Some((
                TxInput {
                    id: None, r#type: typ.into(), description: get("descripcion").into(),
                    amount_minor: if foreign { amount("cantidad_original", &orig)? } else { main },
                    currency: foreign.then(|| orig.clone()), account_amount_minor: foreign.then_some(main),
                    account_id: field(a, "id").into(), to_account_id: to.map(|t| field(t, "id").into()),
                    to_amount_minor: match to { Some(t) if !get("cantidad_destino").is_empty() => Some(amount("cantidad_destino", field(t, "currency"))?), _ => None },
                    category_id: cat.map(|c| field(c, "id").into()), date: get("fecha").into(),
                    payment_method: Some(get("metodo_pago").to_string()), notes: Some(get("notas").to_string()),
                },
                get("id").to_string(),
            )))
        };
        let result = line().and_then(|x| {
            let Some((tx, id)) = x else { return Ok(false) };
            v::amount("cantidad", tx.account_amount_minor.unwrap_or(tx.amount_minor))?;
            let exists = if id.is_empty() {
                db::count(
                    conn,
                    "SELECT count(*) FROM transactions WHERE rowid <= ?1 AND deleted_at IS NULL AND type = ?2 AND date = ?3 AND amount_minor = ?4 AND account_id = ?5 AND (?6 = '' OR fold(description) = fold(?6))",
                    rusqlite::params![last, tx.r#type, tx.date, tx.account_amount_minor.unwrap_or(tx.amount_minor), tx.account_id, tx.description.trim()],
                )?
            } else {
                db::count(conn, "SELECT count(*) FROM transactions WHERE id = ?1", [&id])?
            };
            if exists > 0 {
                return Ok(false);
            }
            if id.len() > 64 {
                return Err(AppError::new("import", "el id es demasiado largo"));
            }
            transactions::create(conn, &tx, Origin { import_id: Some((!id.is_empty()).then_some(id.as_str())), ..Default::default() })?;
            Ok(true)
        });
        match result {
            Ok(true) => added += 1,
            Ok(false) => skipped += 1,
            Err(e) => errors.push(format!("Fila {}: {}", n + 1, e.message)),
        }
    }
    if !errors.is_empty() {
        let extra = errors.len().saturating_sub(5);
        errors.truncate(5);
        if extra > 0 {
            errors.push(format!("Y {extra} error(es) más"));
        }
        return Err(AppError::new("import", format!("No se importó nada. {}", errors.join(". "))));
    }
    Ok(json!({ "added": added, "skipped": skipped }))
}
