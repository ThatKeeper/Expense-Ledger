//! Subscriptio: suscripciones, ciclos de cobro y pagos.
//! Un pago confirmado crea el registro de pago y su gasto en el libro, y avanza el
//! vencimiento. Todo ocurre en la transacción SQL que abre `api::App::call`.
use crate::{accounts, categories, currencies, db, error::{AppError, Result}, money::{Acc, Converter}, recurring::frequency_of,
    schedule::{self, Frequency, FREQUENCIES}, transactions::{self, Origin, TxInput}, validate as v};
use chrono::{Datelike, Days, NaiveDate};
use rusqlite::{params, Connection};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;

const SELECT: &str = "SELECT s.*, a.name AS account_name, a.currency AS account_currency, c.name AS category_name,
    c.color AS category_color, c.icon AS category_icon,
    (SELECT count(*) FROM subscription_payments p WHERE p.subscription_id = s.id) AS payment_count,
    (SELECT max(paid_date) FROM subscription_payments p WHERE p.subscription_id = s.id AND p.status = 'completed') AS last_paid
  FROM subscriptions s JOIN accounts a ON a.id = s.account_id LEFT JOIN categories c ON c.id = s.category_id";

const PAYMENTS: &str = "SELECT p.*, s.name AS subscription_name, s.color, s.icon, a.name AS account_name, a.currency AS account_currency
  FROM subscription_payments p JOIN subscriptions s ON s.id = p.subscription_id LEFT JOIN accounts a ON a.id = p.account_id";

pub(crate) fn field<'a>(r: &'a Value, k: &str) -> &'a str {
    r[k].as_str().unwrap_or("")
}

/// Vencimientos sin pagar hasta hoy, comenzando por el próximo registrado.
fn pending_cycles(s: &Value, today: NaiveDate) -> Result<u32> {
    let (mut d, f, anchor) = (v::date("next_due_date", field(s, "next_due_date"))?, frequency_of(s)?, s["anchor_day"].as_u64().unwrap_or(1) as u32);
    let mut n = 0;
    while d <= today && n < 1000 {
        n += 1;
        d = f.next(d, anchor);
    }
    Ok(n)
}

fn enrich(conv: &Converter, mut s: Value, today: NaiveDate) -> Result<Value> {
    let (price, cur, f) = (s["price_minor"].as_i64().unwrap_or(0), field(&s, "currency").to_string(), frequency_of(&s)?);
    let p = conv.to_decimal(price, &cur);
    s["monthly_minor"] = json!(conv.to_minor(f.monthly_cost(p), &cur));
    s["annual_minor"] = json!(conv.to_minor(f.annual_cost(p), &cur));
    let factor = conv.convert(price, &cur, &conv.primary, today);
    s["monthly_converted_minor"] = json!(factor.map(|p| conv.to_minor(f.monthly_cost(p), &conv.primary)));
    s["annual_converted_minor"] = json!(factor.map(|p| conv.to_minor(f.annual_cost(p), &conv.primary)));
    let overdue = s["status"] == "active" && field(&s, "next_due_date") < today.to_string().as_str();
    s["effective_status"] = if overdue { json!("expired") } else { s["status"].clone() };
    s["pending_cycles"] = json!(if s["status"] == "active" { pending_cycles(&s, today)? } else { 0 });
    Ok(s)
}

pub fn list(conn: &Connection, today: NaiveDate) -> Result<Vec<Value>> {
    let conv = Converter::load(conn)?;
    db::rows(conn, &format!("{SELECT} ORDER BY s.status = 'cancelled', s.status = 'paused', s.next_due_date, s.name"), [])?
        .into_iter()
        .map(|s| enrich(&conv, s, today))
        .collect()
}

pub fn get(conn: &Connection, id: &str, today: NaiveDate) -> Result<Value> {
    let mut s = enrich(&Converter::load(conn)?, raw(conn, id)?, today)?;
    s["payments"] = json!(db::rows(conn, &format!("{PAYMENTS} WHERE p.subscription_id = ?1 ORDER BY p.due_date DESC, p.created_at DESC"), [id])?);
    Ok(s)
}

fn raw(conn: &Connection, id: &str) -> Result<Value> {
    db::one(conn, "Suscripción", &format!("{SELECT} WHERE s.id = ?1"), [id])
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SubscriptionInput {
    pub id: Option<String>,
    pub name: String,
    pub description: Option<String>,
    pub provider: Option<String>,
    pub price_minor: i64,
    pub currency: String,
    pub frequency: String,
    #[serde(default = "one")]
    pub interval_count: i64,
    #[serde(default = "month")]
    pub interval_unit: String,
    pub start_date: String,
    /// Si falta, se calcula el primer cobro a partir de la contratación.
    pub next_due_date: Option<String>,
    pub category_id: Option<String>,
    pub account_id: String,
    pub notes: Option<String>,
    pub url: Option<String>,
    pub color: String,
    pub icon: String,
}
fn one() -> i64 {
    1
}
fn month() -> String {
    "month".into()
}

pub fn save(conn: &Connection, i: SubscriptionInput, today: NaiveDate) -> Result<Value> {
    let name = v::text("name", "Nombre", &i.name, 100)?;
    let price = v::amount("price_minor", i.price_minor)?;
    currencies::ensure(conn, "currency", &i.currency)?;
    v::one_of("frequency", &i.frequency, FREQUENCIES)?;
    let freq = Frequency::parse(&i.frequency, i.interval_count, &i.interval_unit)?;
    let start = v::date("start_date", &i.start_date)?;
    let prev = i.id.as_deref().map(|id| raw(conn, id)).transpose()?;
    accounts::usable_currency(conn, "account_id", &i.account_id, prev.as_ref().map(|p| field(p, "account_id")))?;
    let category = i.category_id.clone().filter(|c| !c.is_empty());
    if let Some(c) = &category {
        categories::ensure(conn, c, "expense")?;
    }
    let next = match v::opt_date("next_due_date", &i.next_due_date)? {
        Some(d) => d,
        None => {
            let mut d = start;
            while d < today {
                d = freq.next(d, start.day());
            }
            d
        }
    };
    if next < start {
        return Err(AppError::invalid("next_due_date", "El próximo cobro no puede ser anterior a la contratación"));
    }
    if let Some(p) = &prev {
        if cycle_taken(conn, field(p, "id"), next)? {
            return Err(AppError::invalid("next_due_date", "Ese vencimiento ya tiene un pago registrado"));
        }
        if field(p, "currency") != i.currency && p["payment_count"].as_i64() > Some(0) {
            return Err(AppError::invalid("currency", "La suscripción ya tiene pagos: crea una nueva para cambiar de moneda"));
        }
    }
    // El ancla es el día de cobro contractual. Si el próximo cobro deriva de la contratación
    // (p. ej. 31 → 28 de febrero) se conserva el día original.
    let anchor = match &prev {
        Some(p) if field(p, "next_due_date") == next.to_string() => p["anchor_day"].as_i64().unwrap_or(1),
        _ if next.day() < start.day() && next.day() == schedule::days_in_month(next.year(), next.month()) => start.day() as i64,
        _ => next.day() as i64,
    };
    let (desc, provider) = (v::opt_text("description", "Descripción", &i.description, 500)?, v::opt_text("provider", "Proveedor", &i.provider, 100)?);
    let (notes, url) = (v::opt_text("notes", "Notas", &i.notes, 2000)?, v::url(&i.url)?);
    let (color, icon, now) = (v::color(&i.color)?, v::icon(&i.icon)?, db::now());
    let is_new = i.id.is_none();
    let id = i.id.unwrap_or_else(db::new_id);
    let sql = if is_new {
        "INSERT INTO subscriptions (id, name, description, provider, price_minor, currency, frequency, interval_count, interval_unit,
           anchor_day, start_date, next_due_date, category_id, account_id, notes, url, color, icon, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?19)"
    } else {
        "UPDATE subscriptions SET name=?2, description=?3, provider=?4, price_minor=?5, currency=?6, frequency=?7, interval_count=?8,
           interval_unit=?9, anchor_day=?10, start_date=?11, next_due_date=?12, category_id=?13, account_id=?14, notes=?15, url=?16,
           color=?17, icon=?18, updated_at=?19 WHERE id=?1"
    };
    conn.execute(
        sql,
        params![
            id, name, desc, provider, price, i.currency, i.frequency, i.interval_count, i.interval_unit, anchor,
            start.to_string(), next.to_string(), category, i.account_id, notes, url, color, icon, now
        ],
    )?;
    Ok(json!({ "id": id }))
}

pub fn pause(conn: &Connection, id: &str) -> Result<Value> {
    if raw(conn, id)?["status"] != "active" {
        return Err(AppError::conflict("Solo se puede pausar una suscripción activa"));
    }
    set_status(conn, id, "paused", None)
}

pub fn cancel(conn: &Connection, id: &str) -> Result<Value> {
    if raw(conn, id)?["status"] == "cancelled" {
        return Err(AppError::conflict("La suscripción ya está cancelada"));
    }
    set_status(conn, id, "cancelled", Some(db::now()))
}

/// Reactiva desde la fecha indicada o, por omisión, desde el primer ciclo a partir de hoy.
pub fn resume(conn: &Connection, id: &str, next: &Option<String>, today: NaiveDate) -> Result<Value> {
    let s = raw(conn, id)?;
    if s["status"] == "active" {
        return Err(AppError::conflict("La suscripción ya está activa"));
    }
    accounts::usable_currency(conn, "account_id", field(&s, "account_id"), None)?;
    let (f, mut anchor) = (frequency_of(&s)?, s["anchor_day"].as_u64().unwrap_or(1) as u32);
    let mut d = v::date("next_due_date", field(&s, "next_due_date"))?;
    if let Some(n) = v::opt_date("next_due_date", next)? {
        if n < v::date("start_date", field(&s, "start_date"))? {
            return Err(AppError::invalid("next_due_date", "El próximo cobro no puede ser anterior a la contratación"));
        }
        if n != d {
            anchor = n.day();
        }
        d = n;
    } else {
        while d < today {
            d = f.next(d, anchor);
        }
    }
    while cycle_taken(conn, id, d)? {
        d = f.next(d, anchor);
    }
    conn.execute("UPDATE subscriptions SET next_due_date = ?2, anchor_day = ?3 WHERE id = ?1", params![id, d.to_string(), anchor])?;
    set_status(conn, id, "active", None)
}

fn set_status(conn: &Connection, id: &str, status: &str, cancelled: Option<String>) -> Result<Value> {
    conn.execute(
        "UPDATE subscriptions SET status = ?2, cancelled_at = ?3, updated_at = ?4 WHERE id = ?1",
        params![id, status, cancelled, db::now()],
    )?;
    Ok(json!({}))
}

/// Solo se elimina una suscripción creada por error, sin historial de pagos.
pub fn delete(conn: &Connection, id: &str) -> Result<Value> {
    if raw(conn, id)?["payment_count"].as_i64() > Some(0) {
        return Err(AppError::conflict("La suscripción tiene historial de pagos. Cancélala para conservarlo"));
    }
    conn.execute("DELETE FROM subscriptions WHERE id = ?1", [id])?;
    Ok(json!({}))
}

fn cycle_taken(conn: &Connection, id: &str, due: NaiveDate) -> Result<bool> {
    Ok(db::count(
        conn,
        "SELECT count(*) FROM subscription_payments WHERE subscription_id = ?1 AND due_date = ?2 AND status <> 'voided'",
        params![id, due.to_string()],
    )? > 0)
}

fn advance(conn: &Connection, s: &Value) -> Result<()> {
    let (f, anchor) = (frequency_of(s)?, s["anchor_day"].as_u64().unwrap_or(1) as u32);
    let mut d = f.next(v::date("next_due_date", field(s, "next_due_date"))?, anchor);
    // Al volver a pagar un ciclo anulado, salta los posteriores que ya están pagados.
    while cycle_taken(conn, field(s, "id"), d)? {
        d = f.next(d, anchor);
    }
    conn.execute(
        "UPDATE subscriptions SET next_due_date = ?2, updated_at = ?3 WHERE id = ?1",
        params![field(s, "id"), d.to_string(), db::now()],
    )?;
    Ok(())
}

/// Tras combinar datos de dos equipos, el próximo cobro no puede ser uno ya pagado.
pub(crate) fn skip_paid_cycles(conn: &Connection) -> Result<()> {
    for s in db::rows(conn, "SELECT * FROM subscriptions", [])? {
        let (f, anchor) = (frequency_of(&s)?, s["anchor_day"].as_u64().unwrap_or(1) as u32);
        let first = v::date("next_due_date", field(&s, "next_due_date"))?;
        let mut d = first;
        while cycle_taken(conn, field(&s, "id"), d)? {
            d = f.next(d, anchor);
        }
        if d != first {
            conn.execute("UPDATE subscriptions SET next_due_date = ?2 WHERE id = ?1", params![field(&s, "id"), d.to_string()])?;
        }
    }
    Ok(())
}

/// Valida el vencimiento y dice si es el próximo por pagar.
fn check_cycle(conn: &Connection, s: &Value, due: NaiveDate) -> Result<bool> {
    if cycle_taken(conn, field(s, "id"), due)? {
        return Err(AppError::conflict("Ese vencimiento ya tiene un pago registrado"));
    }
    let next = v::date("next_due_date", field(s, "next_due_date"))?;
    if due > next {
        return Err(AppError::invalid("due_date", "Primero registra u omite el vencimiento anterior"));
    }
    if due < v::date("start_date", field(s, "start_date"))? {
        return Err(AppError::invalid("due_date", "El vencimiento es anterior a la contratación"));
    }
    Ok(due == next)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PayInput {
    pub subscription_id: String,
    /// Vencimiento que se paga. Es obligatorio: identifica el ciclo y hace idempotente la operación.
    pub due_date: String,
    pub paid_date: String,
    pub amount_minor: Option<i64>,
    pub account_id: Option<String>,
    pub account_amount_minor: Option<i64>,
    pub payment_method: Option<String>,
    pub notes: Option<String>,
}

fn paid_date(v_: &str, today: NaiveDate) -> Result<NaiveDate> {
    let d = v::date("paid_date", v_)?;
    if d > today {
        return Err(AppError::invalid("paid_date", "La fecha de pago no puede ser futura"));
    }
    Ok(d)
}

pub fn pay(conn: &Connection, i: PayInput, today: NaiveDate) -> Result<Value> {
    let s = raw(conn, &i.subscription_id)?;
    let due = v::date("due_date", &i.due_date)?;
    let is_next = check_cycle(conn, &s, due)?;
    let paid = paid_date(&i.paid_date, today)?;
    let amount = v::amount("amount_minor", i.amount_minor.unwrap_or(s["price_minor"].as_i64().unwrap_or(0)))?;
    let account = i.account_id.filter(|a| !a.is_empty()).unwrap_or_else(|| field(&s, "account_id").to_string());
    let notes = v::opt_text("notes", "Notas", &i.notes, 2000)?;
    let tx = TxInput {
        id: None,
        r#type: "expense".into(),
        description: field(&s, "name").into(),
        amount_minor: amount,
        currency: Some(field(&s, "currency").into()),
        account_amount_minor: i.account_amount_minor,
        account_id: account.clone(),
        to_account_id: None,
        to_amount_minor: None,
        category_id: s["category_id"].as_str().map(str::to_string),
        date: paid.to_string(),
        payment_method: i.payment_method,
        notes: notes.clone(),
    };
    let tid = transactions::create(conn, &tx, Origin { subscription_id: Some(&i.subscription_id), ..Default::default() })?;
    let pid = db::new_id();
    conn.execute(
        "INSERT INTO subscription_payments (id, subscription_id, due_date, paid_date, amount_minor, currency, account_id,
           account_amount_minor, status, advanced_cycle, transaction_id, notes, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,(SELECT amount_minor FROM transactions WHERE id = ?9),'completed',?8,?9,?10,?11,?11)",
        params![pid, i.subscription_id, due.to_string(), paid.to_string(), amount, field(&s, "currency"), account, is_next, tid, notes, db::now()],
    )?;
    if is_next {
        advance(conn, &s)?;
    }
    Ok(json!({ "id": pid, "transaction_id": tid }))
}

/// Omite un ciclo (mes gratuito, servicio no prestado) sin generar gasto.
pub fn skip(conn: &Connection, id: &str, due: &str, notes: &Option<String>) -> Result<Value> {
    let s = raw(conn, id)?;
    let due = v::date("due_date", due)?;
    let is_next = check_cycle(conn, &s, due)?;
    conn.execute(
        "INSERT INTO subscription_payments (id, subscription_id, due_date, amount_minor, currency, status, advanced_cycle, notes, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?5,'skipped',?6,?7,?8,?8)",
        params![db::new_id(), id, due.to_string(), s["price_minor"].as_i64(), field(&s, "currency"), is_next, v::opt_text("notes", "Notas", notes, 2000)?, db::now()],
    )?;
    if is_next {
        advance(conn, &s)?;
    }
    Ok(json!({}))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PaymentEdit {
    pub id: String,
    pub paid_date: String,
    pub amount_minor: i64,
    pub account_id: String,
    pub account_amount_minor: Option<i64>,
    pub notes: Option<String>,
}

/// Corrige un pago y su gasto vinculado a la vez; nunca crea otro movimiento.
pub fn update_payment(conn: &Connection, i: PaymentEdit, today: NaiveDate) -> Result<Value> {
    let p = db::one(conn, "Pago", &format!("{PAYMENTS} WHERE p.id = ?1"), [&i.id])?;
    if p["status"] != "completed" {
        return Err(AppError::conflict("Solo se pueden editar pagos completados"));
    }
    let paid = paid_date(&i.paid_date, today)?;
    let t = transactions::get(conn, field(&p, "transaction_id"))?;
    let notes = v::opt_text("notes", "Notas", &i.notes, 2000)?;
    let tx = TxInput {
        id: None,
        r#type: "expense".into(),
        description: field(&t, "description").into(),
        amount_minor: i.amount_minor,
        currency: Some(field(&p, "currency").into()),
        account_amount_minor: i.account_amount_minor,
        account_id: i.account_id.clone(),
        to_account_id: None,
        to_amount_minor: None,
        category_id: t["category_id"].as_str().map(str::to_string),
        date: paid.to_string(),
        payment_method: t["payment_method"].as_str().map(str::to_string),
        notes: notes.clone(),
    };
    transactions::update_linked(conn, field(&t, "id"), &tx)?;
    conn.execute(
        "UPDATE subscription_payments SET paid_date=?2, amount_minor=?3, account_id=?4,
           account_amount_minor=(SELECT amount_minor FROM transactions WHERE id = transaction_id), notes=?5, updated_at=?6 WHERE id=?1",
        params![i.id, paid.to_string(), i.amount_minor, i.account_id, notes, db::now()],
    )?;
    Ok(json!({}))
}

/// Anula un pago u omisión: conserva el registro, retira el gasto del libro y, si
/// procede, devuelve la suscripción a ese vencimiento.
pub fn void_payment(conn: &Connection, id: &str) -> Result<Value> {
    let p = db::one(conn, "Pago", "SELECT * FROM subscription_payments WHERE id = ?1", [id])?;
    if p["status"] == "voided" {
        return Err(AppError::conflict("El pago ya estaba anulado"));
    }
    conn.execute("UPDATE subscription_payments SET status = 'voided', updated_at = ?2 WHERE id = ?1", params![id, db::now()])?;
    if let Some(t) = p["transaction_id"].as_str() {
        transactions::soft_delete(conn, t)?;
    }
    if p["advanced_cycle"] == 1 {
        conn.execute(
            "UPDATE subscriptions SET next_due_date = ?2, updated_at = ?3 WHERE id = ?1 AND next_due_date > ?2 AND start_date <= ?2",
            params![field(&p, "subscription_id"), field(&p, "due_date"), db::now()],
        )?;
    }
    Ok(json!({}))
}

pub fn payments(conn: &Connection, from: NaiveDate, to: NaiveDate) -> Result<Vec<Value>> {
    db::rows(
        conn,
        &format!("{PAYMENTS} WHERE coalesce(p.paid_date, p.due_date) BETWEEN ?1 AND ?2 ORDER BY coalesce(p.paid_date, p.due_date) DESC, p.created_at DESC"),
        [from.to_string(), to.to_string()],
    )
}

/// Total pagado entre dos fechas, tomado de los pagos registrados.
fn paid_between(conn: &Connection, conv: &Converter, from: NaiveDate, to: NaiveDate) -> Result<Acc> {
    let mut acc = Acc::default();
    for p in db::rows(
        conn,
        "SELECT paid_date, currency, amount_minor FROM subscription_payments WHERE status = 'completed' AND paid_date BETWEEN ?1 AND ?2",
        [from.to_string(), to.to_string()],
    )? {
        conv.add(&mut acc, p["amount_minor"].as_i64().unwrap_or(0), field(&p, "currency"), &conv.primary, v::date("paid_date", field(&p, "paid_date"))?);
    }
    Ok(acc)
}

pub fn dashboard(conn: &Connection, from: NaiveDate, to: NaiveDate, today: NaiveDate) -> Result<Value> {
    let conv = Converter::load(conn)?;
    let cur = conv.primary.clone();
    let subs = list(conn, today)?;
    let active: Vec<&Value> = subs.iter().filter(|s| s["status"] == "active").collect();
    let (mut monthly, mut annual) = (Acc::default(), Acc::default());
    let mut cats: BTreeMap<String, (Value, Acc)> = BTreeMap::new();
    for s in &active {
        let (price, sc, f) = (s["price_minor"].as_i64().unwrap_or(0), field(s, "currency"), frequency_of(s)?);
        // `add` deja constancia de las monedas sin tasa; con tasa se acumula el equivalente exacto.
        match conv.convert(price, sc, &cur, today) {
            Some(p) => {
                conv.add_decimal(&mut monthly, f.monthly_cost(p));
                conv.add_decimal(&mut annual, f.annual_cost(p));
                let e = cats.entry(field(s, "category_id").to_string()).or_insert_with(|| {
                    (json!({ "id": s["category_id"], "name": s["category_name"].as_str().unwrap_or("Sin categoría"), "color": s["category_color"].as_str().unwrap_or("#7c8aa0") }), Acc::default())
                });
                conv.add_decimal(&mut e.1, f.monthly_cost(p));
            }
            None => {
                conv.add(&mut monthly, price, sc, &cur, today);
                conv.add(&mut annual, price, sc, &cur, today);
            }
        }
    }
    let mut by_category: Vec<Value> = cats.into_values().map(|(mut c, a)| { c["minor"] = json!(conv.total(&a, &cur).minor); c }).collect();
    by_category.sort_by_key(|c| -c["minor"].as_i64().unwrap_or(0));
    let mut top: Vec<Value> = active.iter().filter(|s| s["monthly_converted_minor"].is_i64())
        .map(|s| json!({ "id": s["id"], "name": s["name"], "color": s["color"], "minor": s["monthly_converted_minor"] })).collect();
    top.sort_by_key(|c| -c["minor"].as_i64().unwrap_or(0));
    top.truncate(6);
    let mut m = schedule::month_range(today).0;
    for _ in 0..11 {
        m = schedule::month_range(m - Days::new(1)).0;
    }
    let mut history = Vec::new();
    for _ in 0..12 {
        let (a, b) = schedule::month_range(m);
        history.push(json!({ "month": a.to_string()[..7], "minor": conv.total(&paid_between(conn, &conv, a, b)?, &cur).minor }));
        m = schedule::add_months(m, 1, 1);
    }
    let (pf, pt) = schedule::previous(from, to);
    let mut recent = db::rows(conn, &format!("{PAYMENTS} WHERE p.status <> 'voided' ORDER BY coalesce(p.paid_date, p.due_date) DESC, p.created_at DESC LIMIT 8"), [])?;
    recent.truncate(8);
    let limit = schedule::plus_days(today, 30).to_string();
    let pick = |f: &dyn Fn(&Value) -> bool| active.iter().filter(|s| f(s)).map(|s| (*s).clone()).collect::<Vec<_>>();
    let t = today.to_string();
    Ok(json!({
        "currency": cur,
        "active_count": active.len(),
        "paused_count": subs.iter().filter(|s| s["status"] == "paused").count(),
        "monthly": conv.total(&monthly, &cur),
        "annual": conv.total(&annual, &cur),
        "pending_count": active.iter().map(|s| s["pending_cycles"].as_u64().unwrap_or(0)).sum::<u64>(),
        "expired": pick(&|s| s["effective_status"] == "expired"),
        "upcoming": pick(&|s| field(s, "next_due_date") >= t.as_str() && field(s, "next_due_date") <= limit.as_str()),
        "by_category": by_category,
        "top": top,
        "history": history,
        "recent": recent,
        "paid": conv.total(&paid_between(conn, &conv, from, to)?, &cur),
        "paid_previous": conv.total(&paid_between(conn, &conv, pf, pt)?, &cur),
    }))
}
