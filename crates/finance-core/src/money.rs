//! Conversión de monedas con aritmética decimal exacta.
use crate::error::{AppError, Result};
use chrono::NaiveDate;
use rusqlite::Connection;
use rust_decimal::{prelude::ToPrimitive, Decimal, RoundingStrategy};
use serde::Serialize;
use std::collections::{BTreeSet, HashMap};

/// Porcentaje de `part` sobre `whole` con un decimal, redondeado al más cercano.
pub fn share(part: i64, whole: i64) -> f64 {
    if whole <= 0 {
        return 0.0;
    }
    let (n, d) = (part as i128 * 1000, whole as i128);
    ((2 * n + d).div_euclid(2 * d)) as f64 / 10.0
}

/// Un paso de conversión: multiplicar por la tasa o dividir entre ella.
#[derive(Clone, Copy)]
struct Step {
    rate: Decimal,
    divide: bool,
}

pub struct Converter {
    pub primary: String,
    decimals: HashMap<String, u32>,
    symbols: HashMap<String, String>,
    /// (base, cotizada) -> tasas ordenadas por fecha de vigencia.
    rates: HashMap<(String, String), Vec<(NaiveDate, Decimal)>>,
}

/// Total convertido. `missing` lista las monedas que no pudieron convertirse: el
/// total nunca las incluye en silencio.
#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct Total {
    pub minor: i64,
    pub missing: Vec<String>,
}

#[derive(Default, Clone)]
pub struct Acc {
    value: Decimal,
    missing: BTreeSet<String>,
}

impl Converter {
    pub fn load(conn: &Connection) -> Result<Self> {
        let primary = crate::settings::load(conn)?.primary_currency;
        let mut decimals = HashMap::new();
        let mut symbols = HashMap::new();
        let mut st = conn.prepare_cached("SELECT code, decimals, symbol FROM currencies")?;
        for r in st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, u32>(1)?, r.get::<_, String>(2)?)))? {
            let (code, d, s) = r?;
            decimals.insert(code.clone(), d);
            symbols.insert(code, s);
        }
        let mut rates: HashMap<_, Vec<_>> = HashMap::new();
        let mut st = conn.prepare_cached(
            "SELECT base_currency, quote_currency, effective_date, rate FROM exchange_rates ORDER BY effective_date",
        )?;
        let it = st.query_map([], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?))
        })?;
        for r in it {
            let (b, q, d, rate) = r?;
            let d = NaiveDate::parse_from_str(&d, "%Y-%m-%d").map_err(|_| AppError::new("database", "Fecha de tasa corrupta"))?;
            let rate: Decimal = rate.parse().map_err(|_| AppError::new("database", "Tasa de cambio corrupta"))?;
            rates.entry((b, q)).or_default().push((d, rate));
        }
        Ok(Self { primary, decimals, symbols, rates })
    }

    pub fn decimals(&self, code: &str) -> u32 {
        self.decimals.get(code).copied().unwrap_or(2)
    }
    pub fn symbol<'a>(&'a self, code: &'a str) -> &'a str {
        self.symbols.get(code).map_or(code, String::as_str)
    }
    pub fn to_decimal(&self, minor: i64, code: &str) -> Decimal {
        Decimal::new(minor, self.decimals(code))
    }
    pub fn to_minor(&self, v: Decimal, code: &str) -> i64 {
        let d = self.decimals(code);
        let scaled = v * Decimal::from(10i64.pow(d));
        scaled.round_dp_with_strategy(0, RoundingStrategy::MidpointAwayFromZero).to_i64().unwrap_or(0)
    }

    /// Tasa vigente en `date`: la última registrada hasta ese día. Si todas son
    /// posteriores se usa la más antigua, para no dejar sin equivalencia el historial.
    fn pair(&self, from: &str, to: &str, date: NaiveDate) -> Option<Step> {
        let pick = |a: &str, b: &str| -> Option<(NaiveDate, Decimal)> {
            let v = self.rates.get(&(a.to_string(), b.to_string()))?;
            v.iter().rev().find(|(d, _)| *d <= date).or_else(|| v.first()).copied()
        };
        match (pick(from, to), pick(to, from)) {
            (Some((_, rate)), None) => Some(Step { rate, divide: false }),
            (None, Some((_, rate))) => Some(Step { rate, divide: true }),
            (Some((d1, r1)), Some((d2, r2))) => {
                // Con ambos sentidos registrados gana el aplicable más reciente.
                let inverse = match (d1 <= date, d2 <= date) {
                    (true, false) => false,
                    (false, true) => true,
                    (true, true) => d2 > d1,
                    (false, false) => d2 < d1,
                };
                Some(if inverse { Step { rate: r2, divide: true } } else { Step { rate: r1, divide: false } })
            }
            (None, None) => None,
        }
    }

    /// Conversión sin redondear; `None` si no hay tasa directa, inversa ni a través
    /// de la moneda principal.
    pub fn convert(&self, minor: i64, from: &str, to: &str, date: NaiveDate) -> Option<Decimal> {
        let v = self.to_decimal(minor, from);
        if from == to {
            return Some(v);
        }
        let apply = |v: Decimal, s: Step| if s.divide { v.checked_div(s.rate) } else { v.checked_mul(s.rate) };
        if let Some(s) = self.pair(from, to, date) {
            return apply(v, s);
        }
        let a = self.pair(from, &self.primary, date)?;
        let b = self.pair(&self.primary, to, date)?;
        apply(apply(v, a)?, b)
    }

    pub fn convert_minor(&self, minor: i64, from: &str, to: &str, date: NaiveDate) -> Option<i64> {
        self.convert(minor, from, to, date).map(|v| self.to_minor(v, to))
    }

    pub fn add(&self, acc: &mut Acc, minor: i64, from: &str, to: &str, date: NaiveDate) {
        if minor == 0 {
            return;
        }
        match self.convert(minor, from, to, date) {
            Some(v) => acc.value += v,
            None => {
                acc.missing.insert(from.to_string());
            }
        }
    }

    pub fn add_decimal(&self, acc: &mut Acc, v: Decimal) {
        acc.value += v;
    }

    pub fn total(&self, acc: &Acc, to: &str) -> Total {
        Total { minor: self.to_minor(acc.value, to), missing: acc.missing.iter().cloned().collect() }
    }

    /// Texto con símbolo y separadores, p. ej. "RD$5,000.00".
    pub fn format(&self, minor: i64, code: &str, comma_decimal: bool) -> String {
        let d = self.decimals(code) as usize;
        let digits = format!("{:0>w$}", minor.unsigned_abs(), w = d + 1);
        let (int, frac) = digits.split_at(digits.len() - d);
        let (group, point) = if comma_decimal { ('.', ',') } else { (',', '.') };
        let mut s = String::new();
        for (i, c) in int.chars().enumerate() {
            if i > 0 && (int.len() - i) % 3 == 0 {
                s.push(group);
            }
            s.push(c);
        }
        if d > 0 {
            s.push(point);
            s.push_str(frac);
        }
        format!("{}{}{}", if minor < 0 { "-" } else { "" }, self.symbol(code), s)
    }
}

/// Interpreta un importe decimal ("1234.56") como unidades menores exactas.
pub fn parse_minor(s: &str, decimals: u32) -> Option<i64> {
    let v: Decimal = s.trim().parse().ok()?;
    let scaled = v.checked_mul(Decimal::from(10i64.pow(decimals)))?;
    (scaled.fract().is_zero()).then(|| scaled.to_i64()).flatten()
}

#[cfg(test)]
mod tests {
    use super::share;
    #[test]
    fn share_rounds_to_nearest_tenth() {
        assert_eq!(share(215_000, 2_737_750), 7.9);
        assert_eq!(share(1, 3), 33.3);
        assert_eq!(share(2, 3), 66.7);
        assert_eq!(share(-1, 3), -33.3);
        assert_eq!(share(5, 0), 0.0);
    }
}
