//! Combinación a tres bandas de los datos de dos equipos. No toca la base ni la red.
//!
//! Se compara cada registro con la última versión común: si solo cambió un equipo gana ese
//! cambio; si cambiaron los dos, se combinan los campos independientes y, en los que se
//! contradicen, gana la edición más reciente. Editar un registro prevalece sobre borrarlo.
use serde_json::{Map, Value};
use std::collections::{BTreeMap, BTreeSet};

pub type Row = Map<String, Value>;
pub type Table = BTreeMap<String, Row>;
pub type Doc = BTreeMap<String, Table>;

/// Clave foránea: tabla, columna, tabla referida y si al borrar el referido se vacía.
pub struct Link {
    pub table: String,
    pub column: String,
    pub target: String,
    pub nullable: bool,
}

#[derive(Default, Debug)]
pub struct Outcome {
    pub doc: Doc,
    /// Campos que ambos equipos cambiaron de forma distinta.
    pub conflicts: usize,
    /// El mismo cobro o elemento registrado en los dos equipos: queda uno.
    pub duplicates: usize,
}

fn text<'a>(r: &'a Row, k: &str) -> &'a str {
    r.get(k).and_then(Value::as_str).unwrap_or("")
}

/// Campos que solo tienen sentido juntos (importe, moneda y cuenta, por ejemplo) forman un
/// grupo y se toman del mismo equipo, para no mezclar un importe con la moneda del otro.
fn group<'a>(table: &str, col: &'a str) -> &'a str {
    match col {
        "name" | "title" | "description" | "notes" | "provider" | "url" | "color" | "icon" | "payment_method" | "is_active" | "is_archived" | "is_auto" | "is_done" => col,
        _ if table == "subscriptions" => match col {
            "status" | "cancelled_at" => "status",
            "price_minor" | "currency" => "price",
            "account_id" | "category_id" => col,
            _ => "schedule",
        },
        "frequency" | "interval_count" | "interval_unit" | "anchor_day" | "next_date" | "end_date" | "status" | "pay_days" | "weekend_rule" if table == "recurring_rules" => "schedule",
        _ => "core",
    }
}

fn row(table: &str, base: Option<&Row>, ours: &Row, theirs: &Row, conflicts: &mut usize) -> Row {
    if ours == theirs {
        return ours.clone();
    }
    let mut out = Row::new();
    let mut groups: BTreeMap<&str, Vec<&String>> = BTreeMap::new();
    for k in ours.keys().chain(theirs.keys()).collect::<BTreeSet<_>>() {
        match (k.as_str(), ours.get(k), theirs.get(k)) {
            // Una versión anterior de la aplicación no conoce esta columna.
            (_, Some(v), None) | (_, None, Some(v)) => drop(out.insert(k.clone(), v.clone())),
            ("created_at", Some(a), Some(b)) => drop(out.insert(k.clone(), if a.as_str() <= b.as_str() { a } else { b }.clone())),
            ("updated_at", Some(a), Some(b)) => drop(out.insert(k.clone(), if a.as_str() >= b.as_str() { a } else { b }.clone())),
            _ => groups.entry(group(table, k)).or_default().push(k),
        }
    }
    let ours_newer = text(ours, "updated_at") > text(theirs, "updated_at");
    for cols in groups.values() {
        let same = |a: &Row, b: &Row| cols.iter().all(|k| a.get(*k) == b.get(*k));
        let from = if same(ours, theirs) || base.is_some_and(|b| same(b, theirs)) {
            ours
        } else if base.is_some_and(|b| same(b, ours)) {
            theirs
        } else {
            *conflicts += 1;
            if ours_newer { ours } else { theirs }
        };
        out.extend(cols.iter().filter_map(|k| from.get(*k).map(|v| ((*k).clone(), v.clone()))));
    }
    out
}

pub fn merge(base: &Doc, ours: &Doc, theirs: &Doc, links: &[Link]) -> Result<Outcome, String> {
    let empty = Table::new();
    let mut out = Outcome::default();
    for t in ours.keys().chain(theirs.keys()).collect::<BTreeSet<_>>() {
        let [b, o, r] = [base, ours, theirs].map(|d| d.get(t).unwrap_or(&empty));
        let mut rows = Table::new();
        for id in o.keys().chain(r.keys()).collect::<BTreeSet<_>>() {
            let was = b.get(id);
            let keep = match (o.get(id), r.get(id)) {
                (Some(x), Some(y)) => Some(row(t, was, x, y, &mut out.conflicts)),
                (Some(x), None) | (None, Some(x)) if was != Some(x) => Some(x.clone()),
                _ => None,
            };
            if let Some(k) = keep {
                rows.insert(id.clone(), k);
            }
        }
        out.doc.insert(t.clone(), rows);
    }
    out.duplicates = dedupe(&mut out.doc, theirs, links);
    restore_references(&mut out.doc, &[ours, theirs, base], links)?;
    Ok(out)
}

/// Dos equipos pueden registrar por separado lo mismo con identificadores distintos.
fn dedupe(doc: &mut Doc, theirs: &Doc, links: &[Link]) -> usize {
    type Key = fn(&Row) -> Option<String>;
    let rules: [(&str, Key); 5] = [
        ("categories", |r| Some(format!("{}|{}", text(r, "kind"), text(r, "name").to_ascii_lowercase()))),
        ("exchange_rates", |r| Some(format!("{}|{}|{}", text(r, "base_currency"), text(r, "quote_currency"), text(r, "effective_date")))),
        ("budgets", |r| (text(r, "period") != "custom").then(|| format!("{}|{}", text(r, "category_id"), text(r, "period")))),
        ("transactions", |r| (!text(r, "recurring_rule_id").is_empty()).then(|| format!("{}|{}", text(r, "recurring_rule_id"), text(r, "recurring_date")))),
        ("subscription_payments", |r| (text(r, "status") != "voided").then(|| format!("{}|{}", text(r, "subscription_id"), text(r, "due_date")))),
    ];
    let mut n = 0;
    for (table, key) in rules {
        let mut seen: BTreeMap<String, String> = BTreeMap::new();
        let mut drops: Vec<(String, String)> = Vec::new();
        for (id, r) in doc.get(table).into_iter().flatten() {
            let Some(k) = key(r) else { continue };
            // Se conserva un pago hecho antes que uno omitido y, a igualdad, el ya compartido.
            let rank = |id: &str| (text(&doc[table][id], "status") == "completed", theirs.get(table).is_some_and(|t| t.contains_key(id)));
            match seen.get(&k).cloned() {
                None => drop(seen.insert(k, id.clone())),
                Some(other) if rank(id) > rank(&other) => {
                    drops.push((other, id.clone()));
                    seen.insert(k, id.clone());
                }
                Some(other) => drops.push((id.clone(), other)),
            }
        }
        for (gone, kept) in drops {
            n += 1;
            let Some(old) = doc.get_mut(table).and_then(|t| t.remove(&gone)) else { continue };
            if table == "subscription_payments" {
                // Su gasto se va con él: si no, el mismo cobro se restaría dos veces.
                if let Some(t) = doc.get_mut("transactions") {
                    t.remove(text(&old, "transaction_id"));
                }
            }
            for l in links.iter().filter(|l| l.target == table) {
                for r in doc.get_mut(&l.table).into_iter().flat_map(|t| t.values_mut()) {
                    if text(r, &l.column) == gone {
                        r.insert(l.column.clone(), kept.clone().into());
                    }
                }
            }
        }
    }
    n
}

/// Si un equipo borró algo que el otro empezó a usar (una cuenta, una categoría), se recupera.
fn restore_references(doc: &mut Doc, sources: &[&Doc], links: &[Link]) -> Result<(), String> {
    loop {
        let mut back: Vec<(String, String, Row)> = Vec::new();
        for l in links {
            let mut missing = BTreeSet::new();
            let have: BTreeSet<String> = doc.get(&l.target).into_iter().flat_map(|t| t.keys().cloned()).collect();
            for r in doc.get_mut(&l.table).into_iter().flat_map(|t| t.values_mut()) {
                let id = text(r, &l.column).to_string();
                if id.is_empty() || have.contains(&id) {
                    continue;
                }
                if l.nullable {
                    r.insert(l.column.clone(), Value::Null);
                } else {
                    missing.insert(id);
                }
            }
            for id in missing {
                let found = sources.iter().find_map(|d| d.get(&l.target)?.get(&id)).ok_or_else(|| format!("{} «{id}»", l.target))?;
                back.push((l.target.clone(), id, found.clone()));
            }
        }
        if back.is_empty() {
            return Ok(());
        }
        for (t, id, r) in back {
            doc.entry(t).or_default().insert(id, r);
        }
    }
}
