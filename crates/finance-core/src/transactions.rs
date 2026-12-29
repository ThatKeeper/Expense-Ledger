//! Movimientos del libro: ingresos, gastos y transferencias.
use crate::{accounts, categories, currencies, db, error::{AppError, Result}, money::{Acc, Converter}, validate as v};
use rusqlite::{params, params_from_iter, types::Value as Sql, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};

pub const METHODS: &[&str] = &["cash", "card", "transfer", "debit", "other"];

const SELECT: &str = "SELECT t.id, t.type, t.description, t.amount_minor, t.currency, t.account_id, a.name AS account_name,
    a.color AS account_color, t.to_account_id, b.name AS to_account_name, t.to_amount_minor, b.currency AS to_currency,
    t.original_amount_minor, t.original_currency, t.category_id, c.name AS category_name, c.color AS category_color,
    c.icon AS category_icon, t.date, t.payment_method, t.notes, t.source, t.subscription_id, s.name AS subscription_name,
    p.id AS payment_id, p.due_date AS payment_due_date, t.recurring_rule_id, t.created_at, t.updated_at, t.deleted_at
  FROM transactions t
  JOIN accounts a ON a.id = t.account_id
  LEFT JOIN accounts b ON b.id = t.to_account_id
  LEFT JOIN categories c ON c.id = t.category_id
  LEFT JOIN subscriptions s ON s.id = t.subscription_id
  LEFT JOIN subscription_payments p ON p.transaction_id = t.id";

#[derive(Deserialize, Default, Clone)]
#[serde(default, deny_unknown_fields)]
pub struct Filter {
    pub search: String,
    pub r#type: Option<String>,
    pub account_id: Option<String>,
    pub category_id: Option<String>,
    pub currency: Option<String>,
    pub payment_method: Option<String>,
    pub source: Option<String>,
    pub from: Option<String>,
    pub to: Option<String>,
    pub min_minor: Option<i64>,
    pub max_minor: Option<i64>,
    pub sort: String,
    pub is_desc: bool,
    pub page: u32,
    pub page_size: u32,
}

impl Filter {
    fn where_sql(&self) -> Result<(String, Vec<Sql>)> {
        let mut w = String::from(" WHERE t.deleted_at IS NULL");
        let mut p: Vec<Sql> = Vec::new();
        let mut push = |cond: &str, val: Sql| {
            p.push(val);
            w.push_str(" AND ");
            w.push_str(&cond.replace('?', &format!("?{}", p.len())));
        };
        let q = db::fold(self.search.trim());
        if !q.is_empty() {
            push("instr(fold(t.description || ' ' || coalesce(t.notes, '') || ' ' || coalesce(c.name, '') || ' ' || a.name || ' ' || coalesce(b.name, '')), ?) > 0", q.into());
        }
        let set = |o: &Option<String>| o.clone().filter(|s| !s.is_empty());
        if let Some(x) = set(&self.r#type) {
            push("t.type = ?", x.into());
        }
        if let Some(x) = set(&self.account_id) {
            push("? IN (t.account_id, coalesce(t.to_account_id, ''))", x.into());
        }
        match set(&self.category_id) {
            Some(x) if x == "none" => push("(t.category_id IS NULL AND t.type <> ?)", "transfer".to_string().into()),
            Some(x) => push("t.category_id = ?", x.into()),
            None => {}
        }
        if let Some(x) = set(&self.currency) {
            push("? IN (t.currency, coalesce(t.original_currency, ''), coalesce(b.currency, ''))", x.into());
        }
        if let Some(x) = set(&self.payment_method) {
            push("t.payment_method = ?", x.into());
        }
        if let Some(x) = set(&self.source) {
            push("t.source = ?", x.into());
        }
        if let Some(x) = v::opt_date("from", &self.from)? {
            push("t.date >= ?", x.to_string().into());
        }
        if let Some(x) = v::opt_date("to", &self.to)? {
            push("t.date <= ?", x.to_string().into());
        }
        if let Some(x) = self.min_minor {
            push("t.amount_minor >= ?", x.into());
        }
        if let Some(x) = self.max_minor {
            push("t.amount_minor <= ?", x.into());
        }
        Ok((w, p))
    }

    fn order_sql(&self) -> Result<String> {
        let dir = if self.is_desc { "DESC" } else { "ASC" };
        let col = match self.sort.as_str() {
            "" | "date" => return Ok(format!(" ORDER BY t.date {dir}, t.created_at {dir}, t.id {dir}")),
            "description" => "t.description COLLATE NOCASE",
            "amount" => "t.amount_minor",
            "category" => "c.name COLLATE NOCASE",
            "account" => "a.name COLLATE NOCASE",
            _ => return Err(AppError::invalid("sort", "No se puede ordenar por esa columna")),
        };
        Ok(format!(" ORDER BY {col} {dir}, t.date DESC, t.id"))
    }
}

fn with_equivalents(conv: &Converter, mut rows: Vec<Value>) -> Result<Vec<Value>> {
    for r in &mut rows {
        let cur = r["currency"].as_str().unwrap_or("").to_string();
        let date = v::date("date", r["date"].as_str().unwrap_or(""))?;
        let eq = (cur != conv.primary)
            .then(|| conv.convert_minor(r["amount_minor"].as_i64().unwrap_or(0), &cur, &conv.primary, date))
            .flatten();
        r["converted_minor"] = json!(eq);
    }
    Ok(rows)
}

/// Página de movimientos junto con los totales de todo el filtro.
pub fn list(conn: &Connection, f: Filter) -> Result<Value> {
    let conv = Converter::load(conn)?;
    let (w, p) = f.where_sql()?;
    let size = if f.page_size == 0 { 25 } else { f.page_size.min(200) };
    let sql = format!("{SELECT}{w}{} LIMIT {size} OFFSET {}", f.order_sql()?, f.page as u64 * size as u64);
    let items = with_equivalents(&conv, db::rows(conn, &sql, params_from_iter(p.clone()))?)?;
    let (mut inc, mut exp, mut total) = (Acc::default(), Acc::default(), 0i64);
    let mut st = conn.prepare(&format!(
        "SELECT x.type, x.currency, x.date, sum(x.amount_minor), count(*) FROM ({SELECT}{w}) x GROUP BY 1, 2, 3"
    ))?;
    let it = st.query_map(params_from_iter(p), |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, i64>(3)?, r.get::<_, i64>(4)?))
    })?;
    for r in it {
        let (typ, cur, date, minor, n) = r?;
        total += n;
        let date = v::date("date", &date)?;
        match typ.as_str() {
            "income" => conv.add(&mut inc, minor, &cur, &conv.primary, date),
            "expense" => conv.add(&mut exp, minor, &cur, &conv.primary, date),
            _ => {}
        }
    }
    Ok(json!({
        "items": items, "count": total, "page_size": size, "currency": conv.primary,
        "income": conv.total(&inc, &conv.primary), "expense": conv.total(&exp, &conv.primary),
    }))
}

/// Todos los movimientos del filtro, sin paginar (exportaciones).
pub fn all(conn: &Connection, f: &Filter) -> Result<Vec<Value>> {
    let (w, p) = f.where_sql()?;
    with_equivalents(&Converter::load(conn)?, db::rows(conn, &format!("{SELECT}{w}{}", f.order_sql()?), params_from_iter(p))?)
}

pub fn get(conn: &Connection, id: &str) -> Result<Value> {
    let row = db::one(conn, "Movimiento", &format!("{SELECT} WHERE t.id = ?1"), [id])?;
    Ok(with_equivalents(&Converter::load(conn)?, vec![row])?.remove(0))
}

#[derive(Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct TxInput {
    pub id: Option<String>,
    pub r#type: String,
    #[serde(default)]
    pub description: String,
    pub amount_minor: i64,
    /// Moneda del cargo; por omisión, la de la cuenta.
    pub currency: Option<String>,
    /// Importe descontado de la cuenta cuando su moneda es distinta. Si falta, se usa la tasa del día.
    pub account_amount_minor: Option<i64>,
    pub account_id: String,
    pub to_account_id: Option<String>,
    pub to_amount_minor: Option<i64>,
    pub category_id: Option<String>,
    pub date: String,
    pub payment_method: Option<String>,
    pub notes: Option<String>,
}

/// Procedencia de un movimiento creado por otro módulo.
#[derive(Default)]
pub struct Origin<'a> {
    pub subscription_id: Option<&'a str>,
    pub recurring: Option<(&'a str, &'a str)>,
    pub import_id: Option<Option<&'a str>>,
}

struct Clean {
    description: String,
    amount: i64,
    currency: String,
    original: Option<(i64, String)>,
    to: Option<(String, i64)>,
    category: Option<String>,
    date: String,
    method: String,
    notes: Option<String>,
}

fn clean(conn: &Connection, i: &TxInput, prev: Option<(&str, Option<&str>)>) -> Result<Clean> {
    v::one_of("type", &i.r#type, &["income", "expense", "transfer"])?;
    let transfer = i.r#type == "transfer";
    let date = v::date("date", &i.date)?;
    let entered = v::amount("amount_minor", i.amount_minor)?;
    let currency = accounts::usable_currency(conn, "account_id", &i.account_id, prev.map(|p| p.0))?;
    let charged = i.currency.clone().filter(|c| !c.is_empty()).unwrap_or_else(|| currency.clone());
    let (mut amount, mut original) = (entered, None);
    if charged != currency {
        if transfer {
            return Err(AppError::invalid("currency", "Una transferencia sale en la moneda de la cuenta de origen"));
        }
        currencies::ensure(conn, "currency", &charged)?;
        amount = match i.account_amount_minor {
            Some(a) => v::amount("account_amount_minor", a)?,
            None => by_rate(conn, entered, &charged, &currency, date, "account_amount_minor")?,
        };
        original = Some((entered, charged));
    }
    let to = if transfer {
        let to = i.to_account_id.as_deref().filter(|s| !s.is_empty()).ok_or_else(|| AppError::invalid("to_account_id", "Selecciona la cuenta de destino"))?;
        if to == i.account_id {
            return Err(AppError::invalid("to_account_id", "Las cuentas de origen y destino deben ser distintas"));
        }
        let to_cur = accounts::usable_currency(conn, "to_account_id", to, prev.and_then(|p| p.1))?;
        let received = if to_cur == currency {
            amount
        } else {
            match i.to_amount_minor {
                Some(a) => v::amount("to_amount_minor", a)?,
                None => by_rate(conn, amount, &currency, &to_cur, date, "to_amount_minor")?,
            }
        };
        Some((to.to_string(), received))
    } else {
        None
    };
    let category = i.category_id.clone().filter(|c| !c.is_empty() && !transfer);
    if let Some(c) = &category {
        categories::ensure(conn, c, &i.r#type)?;
    }
    // La descripción es opcional en el registro rápido: se deduce de la categoría.
    let description = if i.description.trim().is_empty() {
        match (&category, i.r#type.as_str()) {
            (Some(c), _) => conn.query_row("SELECT name FROM categories WHERE id = ?1", [c], |r| r.get(0))?,
            (None, "transfer") => "Transferencia".to_string(),
            (None, "income") => "Ingreso".to_string(),
            _ => "Gasto".to_string(),
        }
    } else {
        v::text("description", "Descripción", &i.description, 200)?
    };
    let method = match i.payment_method.as_deref().filter(|s| !s.is_empty()) {
        Some(m) => v::one_of("payment_method", m, METHODS)?,
        None if transfer => "transfer".into(),
        None => {
            let t: String = conn.query_row("SELECT type FROM accounts WHERE id = ?1", [&i.account_id], |r| r.get(0))?;
            match t.as_str() {
                "cash" => "cash",
                "card" => "card",
                "bank" | "savings" => "transfer",
                _ => "other",
            }
            .into()
        }
    };
    Ok(Clean {
        description, amount, currency, original, to, category, date: date.to_string(), method,
        notes: v::opt_text("notes", "Notas", &i.notes, 2000)?,
    })
}

pub fn by_rate(conn: &Connection, minor: i64, from: &str, to: &str, date: chrono::NaiveDate, field: &'static str) -> Result<i64> {
    let m = Converter::load(conn)?.convert_minor(minor, from, to, date).ok_or_else(|| {
        AppError::invalid(field, format!("No hay tasa de cambio de {from} a {to}. Escribe el importe o registra una tasa"))
    })?;
    v::amount(field, m)
}

pub fn create(conn: &Connection, i: &TxInput, origin: Origin) -> Result<String> {
    let c = clean(conn, i, None)?;
    let source = if origin.subscription_id.is_some() {
        "subscription"
    } else if origin.recurring.is_some() {
        "recurring"
    } else if origin.import_id.is_some() {
        "import"
    } else {
        "manual"
    };
    let id = origin.import_id.flatten().map_or_else(db::new_id, str::to_string);
    conn.execute(
        "INSERT INTO transactions (id, type, description, amount_minor, currency, account_id, to_account_id, to_amount_minor,
           original_amount_minor, original_currency, category_id, date, payment_method, notes, source, subscription_id,
           recurring_rule_id, recurring_date, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?19)",
        params![
            id, i.r#type, c.description, c.amount, c.currency, i.account_id,
            c.to.as_ref().map(|t| &t.0), c.to.as_ref().map(|t| t.1),
            c.original.as_ref().map(|o| o.0), c.original.as_ref().map(|o| &o.1),
            c.category, c.date, c.method, c.notes, source, origin.subscription_id,
            origin.recurring.map(|r| r.0), origin.recurring.map(|r| r.1), db::now()
        ],
    )?;
    Ok(id)
}

struct Stored {
    source: String,
    account: String,
    to: Option<String>,
}

fn stored(conn: &Connection, id: &str) -> Result<Stored> {
    conn.query_row(
        "SELECT source, account_id, to_account_id FROM transactions WHERE id = ?1 AND deleted_at IS NULL",
        [id],
        |r| Ok(Stored { source: r.get(0)?, account: r.get(1)?, to: r.get(2)? }),
    )
    .optional()?
    .ok_or_else(|| AppError::not_found("Movimiento"))
}

pub fn save(conn: &Connection, i: TxInput) -> Result<Value> {
    let Some(id) = i.id.clone() else {
        return Ok(json!({ "id": create(conn, &i, Origin::default())? }));
    };
    let old = stored(conn, &id)?;
    if old.source == "subscription" {
        // El importe, la cuenta y la fecha pertenecen al pago: solo Subscriptio los cambia.
        return Err(AppError::conflict("Este gasto procede de una suscripción. Edita el pago desde su historial en Subscriptions"));
    }
    let c = clean(conn, &i, Some((&old.account, old.to.as_deref())))?;
    update_row(conn, &id, &i.r#type, &i.account_id, &c)?;
    Ok(json!({ "id": id }))
}

fn update_row(conn: &Connection, id: &str, typ: &str, account: &str, c: &Clean) -> Result<()> {
    conn.execute(
        "UPDATE transactions SET type=?2, description=?3, amount_minor=?4, currency=?5, account_id=?6, to_account_id=?7,
           to_amount_minor=?8, original_amount_minor=?9, original_currency=?10, category_id=?11, date=?12,
           payment_method=?13, notes=?14, updated_at=?15 WHERE id=?1",
        params![
            id, typ, c.description, c.amount, c.currency, account, c.to.as_ref().map(|t| &t.0), c.to.as_ref().map(|t| t.1),
            c.original.as_ref().map(|o| o.0), c.original.as_ref().map(|o| &o.1), c.category, c.date, c.method, c.notes, db::now()
        ],
    )?;
    Ok(())
}

/// Actualiza el gasto vinculado a un pago. Uso exclusivo de Subscriptio.
pub(crate) fn update_linked(conn: &Connection, id: &str, i: &TxInput) -> Result<()> {
    let old = stored(conn, id)?;
    let c = clean(conn, i, Some((&old.account, None)))?;
    update_row(conn, id, &i.r#type, &i.account_id, &c)
}

/// Eliminación segura: el movimiento pasa a la papelera y deja de afectar a los saldos.
pub fn delete(conn: &Connection, id: &str) -> Result<Value> {
    if stored(conn, id)?.source == "subscription" {
        let pid: String = conn.query_row("SELECT id FROM subscription_payments WHERE transaction_id = ?1", [id], |r| r.get(0))?;
        return crate::subscriptions::void_payment(conn, &pid);
    }
    soft_delete(conn, id)?;
    Ok(json!({}))
}

pub(crate) fn soft_delete(conn: &Connection, id: &str) -> Result<()> {
    conn.execute("UPDATE transactions SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1 AND deleted_at IS NULL", params![id, db::now()])?;
    Ok(())
}

pub fn duplicate(conn: &Connection, id: &str, date: &str) -> Result<Value> {
    let t = get(conn, id)?;
    let s = |k: &str| t[k].as_str().map(str::to_string);
    let foreign = t["original_currency"].is_string();
    let i = TxInput {
        id: None,
        r#type: s("type").unwrap_or_default(),
        description: s("description").unwrap_or_default(),
        amount_minor: t[if foreign { "original_amount_minor" } else { "amount_minor" }].as_i64().unwrap_or(0),
        currency: s("original_currency"),
        account_amount_minor: if foreign { t["amount_minor"].as_i64() } else { None },
        account_id: s("account_id").unwrap_or_default(),
        to_account_id: s("to_account_id"),
        to_amount_minor: t["to_amount_minor"].as_i64(),
        category_id: s("category_id"),
        date: date.to_string(),
        payment_method: s("payment_method"),
        notes: s("notes"),
    };
    Ok(json!({ "id": create(conn, &i, Origin::default())? }))
}

pub fn trash(conn: &Connection) -> Result<Vec<Value>> {
    db::rows(conn, &format!("{SELECT} WHERE t.deleted_at IS NOT NULL ORDER BY t.deleted_at DESC LIMIT 500"), [])
}

pub fn restore(conn: &Connection, id: &str) -> Result<Value> {
    let src: Option<String> = conn
        .query_row("SELECT source FROM transactions WHERE id = ?1 AND deleted_at IS NOT NULL", [id], |r| r.get(0))
        .optional()?;
    match src.as_deref() {
        None => Err(AppError::not_found("Movimiento")),
        Some("subscription") => Err(AppError::conflict(
            "Este gasto pertenece a un pago anulado. Registra el pago de nuevo desde Subscriptions",
        )),
        Some(_) => {
            conn.execute("UPDATE transactions SET deleted_at = NULL, updated_at = ?2 WHERE id = ?1", params![id, db::now()])?;
            Ok(json!({}))
        }
    }
}

/// Vacía la papelera. Conserva los gastos de pagos anulados, que forman parte del historial.
pub fn empty_trash(conn: &Connection) -> Result<Value> {
    let n = conn.execute("DELETE FROM transactions WHERE deleted_at IS NOT NULL AND source <> 'subscription'", [])?;
    Ok(json!({ "count": n }))
}
