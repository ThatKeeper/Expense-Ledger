use crate::{db, error::{AppError, Result}, validate as v};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default, deny_unknown_fields)]
pub struct NotificationPrefs {
    pub enabled: bool,
    pub desktop: bool,
    pub subscriptions: bool,
    pub budgets: bool,
    pub goals: bool,
    pub recurring: bool,
    pub events: bool,
    pub days_before: u32,
}
impl Default for NotificationPrefs {
    fn default() -> Self {
        Self { enabled: true, desktop: true, subscriptions: true, budgets: true, goals: true, recurring: true, events: true, days_before: 3 }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default, deny_unknown_fields)]
pub struct Settings {
    pub primary_currency: String,
    /// Segunda moneda en la que se muestra el balance total; `None` la oculta.
    pub secondary_currency: Option<String>,
    pub theme: String,
    pub date_format: String,
    pub number_format: String,
    pub week_start: String,
    pub section_names: String,
    pub default_period: String,
    pub default_account_id: Option<String>,
    pub is_compact: bool,
    /// Animaciones de la interfaz; el ajuste del sistema para reducir movimiento manda siempre.
    pub is_animated: bool,
    pub is_sidebar_collapsed: bool,
    pub backup_dir: Option<String>,
    pub notifications: NotificationPrefs,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            primary_currency: "DOP".into(),
            secondary_currency: Some("USD".into()),
            theme: "midnight".into(),
            date_format: "dd/mm/yyyy".into(),
            number_format: "comma".into(),
            week_start: "monday".into(),
            section_names: "en".into(),
            default_period: "month".into(),
            default_account_id: None,
            is_compact: false,
            is_animated: true,
            is_sidebar_collapsed: false,
            backup_dir: None,
            notifications: NotificationPrefs::default(),
        }
    }
}

impl Settings {
    /// `true` cuando los decimales se escriben con coma (1.234,56).
    pub fn comma_decimal(&self) -> bool {
        self.number_format == "point"
    }
    fn validate(&self, conn: &Connection) -> Result<()> {
        v::one_of("theme", &self.theme, &["midnight", "charcoal", "light"])?;
        v::one_of("date_format", &self.date_format, &["dd/mm/yyyy", "mm/dd/yyyy", "yyyy-mm-dd", "d mmm yyyy"])?;
        v::one_of("number_format", &self.number_format, &["comma", "point"])?;
        v::one_of("week_start", &self.week_start, &["monday", "sunday"])?;
        v::one_of("section_names", &self.section_names, &["en", "es"])?;
        v::one_of("default_period", &self.default_period, &["day", "week", "month", "year"])?;
        if self.notifications.days_before > 60 {
            return Err(AppError::invalid("days_before", "La antelación máxima es de 60 días"));
        }
        crate::currencies::ensure(conn, "primary_currency", &self.primary_currency)?;
        if let Some(c) = &self.secondary_currency {
            crate::currencies::ensure(conn, "secondary_currency", c)?;
        }
        if let Some(a) = &self.default_account_id {
            crate::accounts::currency_of(conn, "default_account_id", a)?;
        }
        Ok(())
    }
}

fn load_map(conn: &Connection) -> Result<Map<String, Value>> {
    let Value::Object(mut m) = serde_json::to_value(Settings::default())? else { unreachable!() };
    let mut st = conn.prepare_cached("SELECT key, value FROM app_settings")?;
    for r in st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (k, val) = r?;
        if m.contains_key(&k) {
            m.insert(k, serde_json::from_str(&val)?);
        }
    }
    Ok(m)
}

pub fn load(conn: &Connection) -> Result<Settings> {
    Ok(serde_json::from_value(Value::Object(load_map(conn)?))?)
}

/// Aplica un cambio parcial, lo valida completo y guarda solo las claves recibidas.
pub fn update(conn: &Connection, patch: Map<String, Value>) -> Result<Settings> {
    if patch.contains_key("backup_dir") {
        return Err(AppError::invalid("backup_dir", "La carpeta de copias se elige desde el selector de carpetas"));
    }
    let mut m = load_map(conn)?;
    for (k, val) in &patch {
        m.insert(k.clone(), val.clone());
    }
    let s: Settings = serde_json::from_value(Value::Object(m))?;
    s.validate(conn)?;
    for (k, val) in patch {
        put(conn, &k, &val)?;
    }
    Ok(s)
}

pub fn put(conn: &Connection, key: &str, value: &Value) -> Result<()> {
    conn.execute(
        "INSERT INTO app_settings (key, value, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        params![key, value.to_string(), db::now()],
    )?;
    Ok(())
}
