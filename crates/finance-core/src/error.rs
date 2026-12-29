use serde::Serialize;

/// Error comprensible para la persona usuaria. `field` permite marcar el campo del formulario.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct AppError {
    pub code: &'static str,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub field: Option<&'static str>,
}

pub type Result<T> = std::result::Result<T, AppError>;

impl AppError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self { code, message: message.into(), field: None }
    }
    pub fn invalid(field: &'static str, message: impl Into<String>) -> Self {
        Self { code: "validation", message: message.into(), field: Some(field) }
    }
    pub fn conflict(message: impl Into<String>) -> Self {
        Self::new("conflict", message)
    }
    pub fn not_found(what: &str) -> Self {
        Self::new("not_found", format!("{what}: el registro ya no existe"))
    }
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.message)
    }
}
impl std::error::Error for AppError {}

impl From<rusqlite::Error> for AppError {
    fn from(e: rusqlite::Error) -> Self {
        use rusqlite::ffi;
        if let rusqlite::Error::SqliteFailure(code, ref msg) = e {
            let msg = msg.clone().unwrap_or_default();
            return match code.extended_code.get() {
                ffi::SQLITE_CONSTRAINT_UNIQUE | ffi::SQLITE_CONSTRAINT_PRIMARYKEY => {
                    if msg.contains("subscription_payments") {
                        Self::conflict("Ese vencimiento ya tiene un pago registrado")
                    } else {
                        Self::conflict("Ya existe un registro con esos datos")
                    }
                }
                ffi::SQLITE_CONSTRAINT_FOREIGNKEY => {
                    Self::conflict("La operación hace referencia a un registro que no existe o que está en uso")
                }
                ffi::SQLITE_CONSTRAINT_TRIGGER => Self::conflict(msg),
                ffi::SQLITE_CONSTRAINT_CHECK => {
                    Self::new("validation", "Los datos no cumplen las reglas de la base de datos")
                }
                _ if code.code == rusqlite::ErrorCode::DiskFull => {
                    Self::new("disk", "No queda espacio en el disco")
                }
                _ => Self::new("database", format!("Error de la base de datos: {msg}")),
            };
        }
        Self::new("database", format!("Error de la base de datos: {e}"))
    }
}
impl From<std::io::Error> for AppError {
    fn from(e: std::io::Error) -> Self {
        Self::new("io", format!("No se pudo acceder al archivo: {e}"))
    }
}
impl From<serde_json::Error> for AppError {
    fn from(e: serde_json::Error) -> Self {
        Self::new("validation", format!("Datos con formato no válido: {e}"))
    }
}
