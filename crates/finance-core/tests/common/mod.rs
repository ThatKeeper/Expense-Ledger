#![allow(dead_code)]
use chrono::NaiveDate;
use finance_core::{App, AppError};
use serde_json::{json, Value};
use tempfile::TempDir;

/// Hoy es siempre el 15 de marzo de 2026 en las pruebas.
pub fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 3, 15).unwrap()
}

pub struct T {
    pub app: App,
    pub dir: TempDir,
}

impl T {
    pub fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let app = App::open(dir.path()).unwrap().with_clock(today);
        Self { app, dir }
    }
    pub fn reopen(self) -> Self {
        let Self { app, dir } = self;
        drop(app);
        let app = App::open(dir.path()).unwrap().with_clock(today);
        Self { app, dir }
    }
    #[track_caller]
    pub fn ok(&mut self, cmd: &str, args: Value) -> Value {
        match self.app.call(cmd, args) {
            Ok(v) => v,
            Err(e) => panic!("{cmd}: {e:?}"),
        }
    }
    #[track_caller]
    pub fn err(&mut self, cmd: &str, args: Value) -> AppError {
        self.app.call(cmd, args).expect_err(cmd)
    }
    pub fn account(&mut self, name: &str, cur: &str, initial: i64) -> String {
        id(self.ok("account_save", json!({ "name": name, "type": "bank", "currency": cur, "initial_balance_minor": initial, "color": "#338ced", "icon": "landmark" })))
    }
    pub fn tx(&mut self, typ: &str, account: &str, minor: i64, date: &str, cat: Option<&str>) -> String {
        id(self.ok("transaction_save", json!({ "type": typ, "amount_minor": minor, "account_id": account, "date": date, "category_id": cat })))
    }
    pub fn rate(&mut self, base: &str, quote: &str, rate: &str, date: &str) {
        self.ok("rate_save", json!({ "base_currency": base, "quote_currency": quote, "rate": rate, "effective_date": date }));
    }
    pub fn balance(&mut self, account: &str) -> i64 {
        let l = self.ok("accounts_list", json!({}));
        l.as_array().unwrap().iter().find(|a| a["id"] == account).unwrap()["balance_minor"].as_i64().unwrap()
    }
    pub fn sub(&mut self, account: &str, price: i64, cur: &str, freq: &str, start: &str, next: &str) -> String {
        id(self.ok("subscription_save", json!({ "name": "Servicio", "price_minor": price, "currency": cur, "frequency": freq, "start_date": start, "next_due_date": next,
            "account_id": account, "category_id": "cat-tecnologia", "color": "#338ced", "icon": "tv" })))
    }
    pub fn pay(&mut self, sub: &str, due: &str) -> Value {
        self.ok("subscription_pay", json!({ "subscription_id": sub, "due_date": due, "paid_date": due }))
    }
    pub fn get_sub(&mut self, sub: &str) -> Value {
        self.ok("subscription_get", json!({ "id": sub }))
    }
    pub fn count(&self, sql: &str) -> i64 {
        self.app.conn.query_row(sql, [], |r| r.get(0)).unwrap()
    }
    pub fn overview(&mut self, from: &str, to: &str) -> Value {
        self.ok("overview", json!({ "from": from, "to": to }))
    }
}

pub fn id(v: Value) -> String {
    v["id"].as_str().unwrap().to_string()
}
