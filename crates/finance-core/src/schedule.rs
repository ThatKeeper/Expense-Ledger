//! Aritmética de fechas: frecuencias, ciclos y periodos.
use crate::error::{AppError, Result};
use chrono::{Datelike, Days, NaiveDate};
use rust_decimal::Decimal;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Unit {
    Day,
    Week,
    Month,
    Year,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Frequency {
    Weekly,
    /// Quincenal: dos cobros por mes (24 al año), p. ej. días 15 y 30.
    Semimonthly,
    Monthly,
    Quarterly,
    Semiannual,
    Annual,
    Custom(u32, Unit),
}

pub const FREQUENCIES: &[&str] =
    &["weekly", "semimonthly", "monthly", "quarterly", "semiannual", "annual", "custom"];

impl Frequency {
    pub fn parse(freq: &str, count: i64, unit: &str) -> Result<Self> {
        Ok(match freq {
            "weekly" => Self::Weekly,
            "semimonthly" => Self::Semimonthly,
            "monthly" => Self::Monthly,
            "quarterly" => Self::Quarterly,
            "semiannual" => Self::Semiannual,
            "annual" => Self::Annual,
            "custom" => {
                if !(1..=999).contains(&count) {
                    return Err(AppError::invalid("interval_count", "El intervalo debe estar entre 1 y 999"));
                }
                let unit = match unit {
                    "day" => Unit::Day,
                    "week" => Unit::Week,
                    "month" => Unit::Month,
                    "year" => Unit::Year,
                    _ => return Err(AppError::invalid("interval_unit", "La unidad del intervalo no es válida")),
                };
                Self::Custom(count as u32, unit)
            }
            _ => return Err(AppError::invalid("frequency", "La frecuencia no es válida")),
        })
    }

    /// Fecha siguiente. `anchor` es el día de cobro original: evita que una
    /// suscripción del día 31 se quede en el 28 después de febrero.
    pub fn next(self, d: NaiveDate, anchor: u32) -> NaiveDate {
        match self {
            Self::Weekly => plus_days(d, 7),
            Self::Semimonthly => next_semimonthly(d, anchor),
            Self::Monthly => add_months(d, 1, anchor),
            Self::Quarterly => add_months(d, 3, anchor),
            Self::Semiannual => add_months(d, 6, anchor),
            Self::Annual => add_months(d, 12, anchor),
            Self::Custom(n, Unit::Day) => plus_days(d, n as u64),
            Self::Custom(n, Unit::Week) => plus_days(d, n as u64 * 7),
            Self::Custom(n, Unit::Month) => add_months(d, n, anchor),
            Self::Custom(n, Unit::Year) => add_months(d, n * 12, anchor),
        }
    }

    /// Cobros por año, como fracción exacta (numerador, denominador).
    fn per_year(self) -> (u32, u32) {
        match self {
            Self::Weekly => (52, 1),
            Self::Semimonthly => (24, 1),
            Self::Monthly => (12, 1),
            Self::Quarterly => (4, 1),
            Self::Semiannual => (2, 1),
            Self::Annual => (1, 1),
            Self::Custom(n, Unit::Day) => (365, n),
            Self::Custom(n, Unit::Week) => (52, n),
            Self::Custom(n, Unit::Month) => (12, n),
            Self::Custom(n, Unit::Year) => (1, n),
        }
    }

    pub fn annual_cost(self, price: Decimal) -> Decimal {
        let (n, d) = self.per_year();
        price * Decimal::from(n) / Decimal::from(d)
    }

    pub fn monthly_cost(self, price: Decimal) -> Decimal {
        let (n, d) = self.per_year();
        price * Decimal::from(n) / Decimal::from(d * 12)
    }
}

pub fn plus_days(d: NaiveDate, n: u64) -> NaiveDate {
    d.checked_add_days(Days::new(n)).unwrap_or(NaiveDate::MAX)
}

pub fn days_in_month(y: i32, m: u32) -> u32 {
    let next = if m == 12 { NaiveDate::from_ymd_opt(y + 1, 1, 1) } else { NaiveDate::from_ymd_opt(y, m + 1, 1) };
    next.and_then(|d| d.pred_opt()).map_or(31, |d| d.day())
}

fn clamp_day(y: i32, m: u32, day: u32) -> NaiveDate {
    NaiveDate::from_ymd_opt(y, m, day.clamp(1, days_in_month(y, m))).expect("fecha dentro del mes")
}

pub fn add_months(d: NaiveDate, n: u32, anchor: u32) -> NaiveDate {
    let idx = d.year() * 12 + d.month0() as i32 + n as i32;
    clamp_day(idx.div_euclid(12), idx.rem_euclid(12) as u32 + 1, anchor)
}

fn next_semimonthly(d: NaiveDate, anchor: u32) -> NaiveDate {
    let (first, second) = if anchor <= 15 { (anchor, anchor + 15) } else { ((anchor - 15).min(15), anchor) };
    for candidate in [clamp_day(d.year(), d.month(), first), clamp_day(d.year(), d.month(), second)] {
        if candidate > d {
            return candidate;
        }
    }
    add_months(d, 1, first)
}

/// Qué hacer cuando un día elegido cae en fin de semana.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Weekend {
    Keep,
    Before,
    After,
}

impl Weekend {
    pub fn parse(s: &str) -> Result<Self> {
        Ok(match s {
            "none" => Self::Keep,
            "before" => Self::Before,
            "after" => Self::After,
            _ => return Err(AppError::invalid("weekend_rule", "La regla de fin de semana no es válida")),
        })
    }
    fn adjust(self, d: NaiveDate) -> NaiveDate {
        let n = d.weekday().num_days_from_monday() as u64; // sábado = 5, domingo = 6
        match self {
            Self::Before if n >= 5 => d - Days::new(n - 4),
            Self::After if n >= 5 => plus_days(d, 7 - n),
            _ => d,
        }
    }
}

/// Días del mes escritos como «15,31», ordenados y sin repetir. El 31 significa «último día».
pub fn parse_days(s: &str) -> Result<Vec<u32>> {
    let bad = || AppError::invalid("pay_days", "Elige al menos un día del mes, entre 1 y 31");
    let mut days = s.split(',').map(|x| x.trim().parse::<u32>().ok().filter(|d| (1..=31).contains(d)).ok_or_else(bad)).collect::<Result<Vec<_>>>()?;
    days.sort_unstable();
    days.dedup();
    Ok(days)
}

/// Primera fecha de cobro posterior a `after`. Parte del mes anterior porque un día 31 en
/// sábado puede pasar al lunes del mes siguiente.
pub fn next_pay_day(days: &[u32], weekend: Weekend, after: NaiveDate) -> NaiveDate {
    let start = month_range(month_range(after).0 - Days::new(1)).0;
    (0..4)
        .flat_map(|m| days.iter().map(move |&day| weekend.adjust(add_months(start, m, day))))
        .filter(|d| *d > after)
        .min()
        .unwrap_or(NaiveDate::MAX)
}

pub fn week_start(d: NaiveDate, sunday: bool) -> NaiveDate {
    let back = if sunday { d.weekday().num_days_from_sunday() } else { d.weekday().num_days_from_monday() };
    d - Days::new(back as u64)
}

pub fn month_range(d: NaiveDate) -> (NaiveDate, NaiveDate) {
    (clamp_day(d.year(), d.month(), 1), clamp_day(d.year(), d.month(), 31))
}

pub fn year_range(d: NaiveDate) -> (NaiveDate, NaiveDate) {
    (clamp_day(d.year(), 1, 1), clamp_day(d.year(), 12, 31))
}

/// Periodo inmediatamente anterior y comparable. Los meses y años completos se
/// comparan con el mes o año natural previo; el resto, con el mismo número de días.
pub fn previous(from: NaiveDate, to: NaiveDate) -> (NaiveDate, NaiveDate) {
    let before = from - Days::new(1);
    if (from, to) == month_range(from) {
        return month_range(before);
    }
    if (from, to) == year_range(from) {
        return year_range(before);
    }
    (before - Days::new((to - from).num_days().max(0) as u64), before)
}
