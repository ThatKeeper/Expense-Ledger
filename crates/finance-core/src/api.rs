//! Única puerta de entrada al núcleo: una lista cerrada de comandos con entradas tipadas.
//! Los comandos que escriben se ejecutan completos dentro de una transacción SQL.
use crate::{error::{AppError, Result}, *};
use chrono::NaiveDate;
use rusqlite::{Connection, TransactionBehavior};
use serde::{de::DeserializeOwned, Deserialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

pub struct App {
    pub conn: Connection,
    pub data_dir: PathBuf,
    clock: fn() -> NaiveDate,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Id {
    id: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Range {
    from: String,
    to: String,
}
impl Range {
    fn dates(&self) -> Result<(NaiveDate, NaiveDate)> {
        let (a, b) = (validate::date("from", &self.from)?, validate::date("to", &self.to)?);
        if b < a {
            return Err(AppError::invalid("to", "La fecha final debe ser posterior a la inicial"));
        }
        Ok((a, b))
    }
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct IdDate {
    id: String,
    date: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct IdFlag {
    id: String,
    value: bool,
}

fn arg<T: DeserializeOwned>(v: Value) -> Result<T> {
    Ok(serde_json::from_value(v)?)
}

impl App {
    /// Abre (o crea) la base de datos. Antes de migrar datos existentes guarda una copia.
    pub fn open(data_dir: &Path) -> Result<Self> {
        std::fs::create_dir_all(data_dir)?;
        let conn = db::open(&data_dir.join("finance-desk.db"))?;
        let current = db::user_version(&conn)?;
        if current > 0 && current < db::schema_version() {
            backup::create(&conn, &data_dir.join("backups"), true)?;
        }
        db::migrate(&conn)?;
        Ok(Self { conn, data_dir: data_dir.into(), clock: || chrono::Local::now().date_naive() })
    }

    pub fn with_clock(mut self, clock: fn() -> NaiveDate) -> Self {
        self.clock = clock;
        self
    }

    pub fn today(&self) -> NaiveDate {
        (self.clock)()
    }

    pub fn call(&mut self, cmd: &str, args: Value) -> Result<Value> {
        let today = self.today();
        if let Some(r) = read(&self.conn, &self.data_dir, cmd, &args, today) {
            return r;
        }
        match cmd {
            // Estas dos operaciones gestionan archivos completos: no caben en una transacción.
            "backup_create" => backup::create(&self.conn, &self.backup_dir()?, false),
            "backup_restore" => {
                #[derive(Deserialize)]
                #[serde(deny_unknown_fields)]
                struct A {
                    name: String,
                }
                let dir = self.backup_dir()?;
                let path = backup::resolve(&dir, &arg::<A>(args)?.name)?;
                self.restore(&path)
            }
            _ => {
                if cmd == "demo_clear" {
                    backup::create(&self.conn, &self.backup_dir()?, true)?;
                }
                self.write(|c| write(c, cmd, args, today))
            }
        }
    }

    pub(crate) fn write<T>(&mut self, f: impl FnOnce(&Connection) -> Result<T>) -> Result<T> {
        let tx = self.conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let out = f(&tx)?;
        tx.commit()?;
        Ok(out)
    }

    pub fn backup_dir(&self) -> Result<PathBuf> {
        backup::dir(&self.conn, &self.data_dir)
    }

    pub fn restore(&mut self, path: &Path) -> Result<Value> {
        let dir = self.backup_dir()?;
        backup::restore(&mut self.conn, path, &dir)
    }

    /// `None` restablece la carpeta predeterminada.
    pub fn set_backup_dir(&mut self, dir: Option<&Path>) -> Result<Value> {
        let s = dir.map(|d| d.to_str().ok_or_else(|| AppError::new("io", "La ruta contiene caracteres no admitidos"))).transpose()?;
        self.write(|c| settings::put(c, "backup_dir", &json!(s)))?;
        Ok(json!({}))
    }

    pub fn export(&self, args: Value) -> Result<transfer::File> {
        transfer::export(&self.conn, arg(args)?, self.today())
    }

    /// Importa un archivo: `.json` sustituye todos los datos; `.csv` añade movimientos.
    pub fn import(&mut self, kind: &str, bytes: &[u8]) -> Result<Value> {
        let today = self.today();
        backup::create(&self.conn, &self.backup_dir()?, true)?;
        match kind {
            "json" => self.write(|c| transfer::import_full(c, bytes)),
            "csv" => self.write(|c| transfer::import_csv(c, bytes, today)),
            _ => Err(AppError::new("import", "Elige un archivo .csv o .json")),
        }
    }

    /// Dirección web de una suscripción, validada de nuevo antes de abrirla.
    pub fn subscription_url(&self, id: &str) -> Result<String> {
        let s = subscriptions::get(&self.conn, id, self.today())?;
        s["url"].as_str().filter(|u| validate::is_web_url(u)).map(str::to_string).ok_or_else(|| AppError::new("not_found", "La suscripción no tiene una dirección web válida"))
    }
}

fn read(c: &Connection, data_dir: &Path, cmd: &str, args: &Value, today: NaiveDate) -> Option<Result<Value>> {
    let a = || args.clone();
    let list = |r: Result<Vec<Value>>| r.map(Value::from);
    let run = || -> Result<Option<Value>> {
        Ok(Some(match cmd {
            "app_info" => json!({ "version": env!("CARGO_PKG_VERSION"), "schema_version": db::schema_version(), "data_dir": data_dir.to_string_lossy(),
                "backup_dir": backup::dir(c, data_dir)?.to_string_lossy(), "today": today.to_string() }),
            "settings_get" => json!(settings::load(c)?),
            "currencies_list" => list(currencies::list(c))?,
            "rates_list" => list(currencies::rates(c))?,
            "convert" => {
                #[derive(Deserialize)]
                #[serde(deny_unknown_fields)]
                struct A {
                    minor: i64,
                    from: String,
                    to: String,
                    date: String,
                }
                let x: A = arg(a())?;
                currencies::convert(c, x.minor.clamp(0, validate::MAX_MINOR), &x.from, &x.to, validate::date("date", &x.date)?)?
            }
            "accounts_list" => list(accounts::list(c, today))?,
            "categories_list" => list(categories::list(c))?,
            "category_stats" => {
                #[derive(Deserialize)]
                #[serde(deny_unknown_fields)]
                struct A {
                    id: String,
                    from: String,
                    to: String,
                }
                let x: A = arg(a())?;
                let (f, t) = Range { from: x.from, to: x.to }.dates()?;
                categories::stats(c, &x.id, f, t)?
            }
            "transactions_list" => transactions::list(c, arg(a())?)?,
            "transaction_get" => transactions::get(c, &arg::<Id>(a())?.id)?,
            "trash_list" => list(transactions::trash(c))?,
            "recurring_list" => list(recurring::list(c, today))?,
            "pay_days_preview" => {
                #[derive(Deserialize)]
                #[serde(deny_unknown_fields)]
                struct A {
                    pay_days: String,
                    weekend_rule: String,
                }
                let x: A = arg(a())?;
                json!(recurring::preview(&x.pay_days, &x.weekend_rule, today)?)
            }
            "subscriptions_list" => list(subscriptions::list(c, today))?,
            "subscription_get" => subscriptions::get(c, &arg::<Id>(a())?.id, today)?,
            "subscriptions_dashboard" => {
                let (f, t) = arg::<Range>(a())?.dates()?;
                subscriptions::dashboard(c, f, t, today)?
            }
            "payments_list" => {
                let (f, t) = arg::<Range>(a())?.dates()?;
                list(subscriptions::payments(c, f, t))?
            }
            "budgets_list" => {
                #[derive(Deserialize)]
                #[serde(deny_unknown_fields)]
                struct A {
                    date: String,
                }
                list(budgets::list(c, validate::date("date", &arg::<A>(a())?.date)?))?
            }
            "goals_list" => list(savings::list(c))?,
            "goal_get" => savings::get(c, &arg::<Id>(a())?.id)?,
            "calendar" => {
                let (f, t) = arg::<Range>(a())?.dates()?;
                list(calendar::range(c, f, t, today))?
            }
            "notifications_list" => list(notifications::list(c, today))?,
            "overview" => {
                let (f, t) = arg::<Range>(a())?.dates()?;
                overview::build(c, f, t, today)?
            }
            "report" => json!(reports::build(c, &arg(a())?, today)?),
            "search" => {
                #[derive(Deserialize)]
                #[serde(deny_unknown_fields)]
                struct A {
                    query: String,
                }
                list(search::run(c, &arg::<A>(a())?.query))?
            }
            "backups_list" => backup::list(&backup::dir(c, data_dir)?).into(),
            "demo_status" => demo::status(c)?,
            _ => return Ok(None),
        }))
    };
    run().transpose()
}

fn write(c: &Connection, cmd: &str, a: Value, today: NaiveDate) -> Result<Value> {
    let id = |a: Value| arg::<Id>(a).map(|x| x.id);
    match cmd {
        "settings_update" => Ok(json!(settings::update(c, arg(a)?)?)),
        "currency_save" => currencies::save(c, arg(a)?),
        "currency_delete" => currencies::delete(c, &id(a)?),
        "rate_save" => currencies::save_rate(c, arg(a)?),
        "rate_delete" => currencies::delete_rate(c, &id(a)?),
        "account_save" => accounts::save(c, arg(a)?),
        "account_set_active" => arg::<IdFlag>(a).and_then(|x| accounts::set_active(c, &x.id, x.value)),
        "account_delete" => accounts::delete(c, &id(a)?),
        "category_save" => categories::save(c, arg(a)?),
        "category_delete" => categories::delete(c, &id(a)?),
        "transaction_save" => transactions::save(c, arg(a)?),
        "transaction_delete" => transactions::delete(c, &id(a)?),
        "transaction_duplicate" => arg::<IdDate>(a).and_then(|x| transactions::duplicate(c, &x.id, &x.date)),
        "transaction_restore" => transactions::restore(c, &id(a)?),
        "trash_empty" => transactions::empty_trash(c),
        "recurring_save" => recurring::save(c, arg(a)?, today),
        "recurring_post" => recurring::post(c, &arg(a)?),
        "recurring_skip" => arg::<IdDate>(a).and_then(|x| recurring::skip(c, &x.id, &x.date)),
        "recurring_set_paused" => arg::<IdFlag>(a).and_then(|x| recurring::set_paused(c, &x.id, x.value)),
        "recurring_delete" => recurring::delete(c, &id(a)?),
        "recurring_run_due" => recurring::run_due(c, today),
        "subscription_save" => subscriptions::save(c, arg(a)?, today),
        "subscription_pause" => subscriptions::pause(c, &id(a)?),
        "subscription_cancel" => subscriptions::cancel(c, &id(a)?),
        "subscription_resume" => {
            #[derive(Deserialize)]
            #[serde(deny_unknown_fields)]
            struct A {
                id: String,
                next_due_date: Option<String>,
            }
            let x: A = arg(a)?;
            subscriptions::resume(c, &x.id, &x.next_due_date, today)
        }
        "subscription_delete" => subscriptions::delete(c, &id(a)?),
        "subscription_pay" => subscriptions::pay(c, arg(a)?, today),
        "subscription_skip" => {
            #[derive(Deserialize)]
            #[serde(deny_unknown_fields)]
            struct A {
                id: String,
                date: String,
                notes: Option<String>,
            }
            let x: A = arg(a)?;
            subscriptions::skip(c, &x.id, &x.date, &x.notes)
        }
        "payment_update" => subscriptions::update_payment(c, arg(a)?, today),
        "payment_void" => subscriptions::void_payment(c, &id(a)?),
        "budget_save" => budgets::save(c, arg(a)?),
        "budget_delete" => budgets::delete(c, &id(a)?),
        "goal_save" => savings::save(c, arg(a)?),
        "goal_contribute" => savings::contribute(c, arg(a)?),
        "contribution_delete" => savings::delete_contribution(c, &id(a)?),
        "goal_archive" => arg::<IdFlag>(a).and_then(|x| savings::archive(c, &x.id, x.value)),
        "goal_delete" => savings::delete(c, &id(a)?),
        "event_save" => calendar::save_event(c, arg(a)?),
        "event_delete" => calendar::delete_event(c, &id(a)?),
        "notifications_mark" => {
            #[derive(Deserialize)]
            #[serde(deny_unknown_fields)]
            struct A {
                keys: Vec<String>,
                state: String,
            }
            let x: A = arg(a)?;
            notifications::mark(c, &x.keys, &x.state)
        }
        "demo_load" => demo::load(c, today),
        "demo_clear" => demo::clear(c),
        _ => Err(AppError::new("unknown", format!("Comando no reconocido: {cmd}"))),
    }
}
