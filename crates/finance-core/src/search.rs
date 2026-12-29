use crate::{db, error::Result};
use rusqlite::Connection;
use serde_json::Value;

/// Búsqueda global sin distinguir mayúsculas ni acentos.
pub fn run(conn: &Connection, query: &str) -> Result<Vec<Value>> {
    let q = db::fold(query.trim());
    if q.is_empty() {
        return Ok(vec![]);
    }
    db::rows(
        conn,
        "SELECT * FROM (SELECT 'transaction' AS kind, t.id, t.description AS title, a.name AS subtitle, t.date, t.amount_minor, t.currency, t.type AS flow
           FROM transactions t JOIN accounts a ON a.id = t.account_id
           WHERE t.deleted_at IS NULL AND instr(fold(t.description || ' ' || coalesce(t.notes, '')), ?1) > 0 ORDER BY t.date DESC LIMIT 7)
         UNION ALL SELECT * FROM (SELECT 'subscription', id, name, provider, next_due_date, price_minor, currency, NULL FROM subscriptions
           WHERE instr(fold(name || ' ' || coalesce(provider, '')), ?1) > 0 ORDER BY name LIMIT 5)
         UNION ALL SELECT * FROM (SELECT 'account', id, name, NULL, NULL, NULL, currency, NULL FROM accounts WHERE instr(fold(name), ?1) > 0 LIMIT 5)
         UNION ALL SELECT * FROM (SELECT 'category', id, name, kind, NULL, NULL, NULL, kind FROM categories WHERE instr(fold(name), ?1) > 0 LIMIT 5)
         UNION ALL SELECT * FROM (SELECT 'goal', id, name, NULL, deadline, target_minor, currency, NULL FROM savings_goals WHERE instr(fold(name), ?1) > 0 LIMIT 5)
         UNION ALL SELECT * FROM (SELECT 'event', id, title, NULL, date, amount_minor, currency, NULL FROM financial_events WHERE instr(fold(title), ?1) > 0 LIMIT 5)",
        [q],
    )
}
