//! Validaciones compartidas por todos los módulos.
use crate::error::{AppError, Result};
use chrono::{Datelike, NaiveDate};

/// Límite por importe (un billón con dos decimales): mantiene las sumas dentro del
/// rango entero exacto de JavaScript.
pub const MAX_MINOR: i64 = 100_000_000_000_000;

pub fn text(field: &'static str, label: &str, v: &str, max: usize) -> Result<String> {
    let v = v.trim();
    if v.is_empty() {
        return Err(AppError::invalid(field, format!("{label}: este campo es obligatorio")));
    }
    if v.chars().count() > max {
        return Err(AppError::invalid(field, format!("{label}: máximo {max} caracteres")));
    }
    Ok(v.to_string())
}

pub fn opt_text(field: &'static str, label: &str, v: &Option<String>, max: usize) -> Result<Option<String>> {
    match v.as_deref().map(str::trim) {
        None | Some("") => Ok(None),
        Some(s) => text(field, label, s, max).map(Some),
    }
}

pub fn amount(field: &'static str, v: i64) -> Result<i64> {
    if v <= 0 {
        return Err(AppError::invalid(field, "La cantidad debe ser mayor que cero"));
    }
    if v > MAX_MINOR {
        return Err(AppError::invalid(field, "La cantidad supera el máximo permitido"));
    }
    Ok(v)
}

pub fn date(field: &'static str, v: &str) -> Result<NaiveDate> {
    let d = NaiveDate::parse_from_str(v, "%Y-%m-%d")
        .ok()
        .filter(|d| (1970..=2200).contains(&d.year()) && d.to_string() == v);
    d.ok_or_else(|| AppError::invalid(field, "La fecha no es válida"))
}

pub fn opt_date(field: &'static str, v: &Option<String>) -> Result<Option<NaiveDate>> {
    match v.as_deref() {
        None | Some("") => Ok(None),
        Some(s) => date(field, s).map(Some),
    }
}

pub fn color(v: &str) -> Result<String> {
    let ok = v.len() == 7 && v.starts_with('#') && v[1..].bytes().all(|b| b.is_ascii_hexdigit());
    ok.then(|| v.to_lowercase()).ok_or_else(|| AppError::invalid("color", "El color no es válido"))
}

pub fn icon(v: &str) -> Result<String> {
    let ok = (1..=40).contains(&v.len()) && v.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    ok.then(|| v.to_string()).ok_or_else(|| AppError::invalid("icon", "El icono no es válido"))
}

pub fn one_of(field: &'static str, v: &str, allowed: &[&str]) -> Result<String> {
    if allowed.contains(&v) {
        Ok(v.to_string())
    } else {
        Err(AppError::invalid(field, "Selecciona una opción válida"))
    }
}

pub fn url(v: &Option<String>) -> Result<Option<String>> {
    let Some(u) = opt_text("url", "URL", v, 500)? else { return Ok(None) };
    if is_web_url(&u) {
        Ok(Some(u))
    } else {
        Err(AppError::invalid("url", "La dirección debe comenzar con http:// o https://"))
    }
}

pub fn is_web_url(u: &str) -> bool {
    let l = u.to_ascii_lowercase();
    let rest = l.strip_prefix("https://").or_else(|| l.strip_prefix("http://"));
    rest.is_some_and(|r| !r.is_empty() && !r.starts_with('/'))
        && !u.chars().any(|c| c.is_whitespace() || c.is_control() || c == '"' || c == '<' || c == '>')
}
