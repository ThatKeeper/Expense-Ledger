//! Generador PDF mínimo y determinista: A4, Helvetica estándar y codificación WinAnsi.
//! Evita incorporar fuentes o dependencias externas para unas pocas tablas.
use crate::{error::Result, money::Converter, reports::{format_date, Cell, Report}, settings::Settings};
use std::fmt::Write;

const W: f64 = 595.0;
const H: f64 = 842.0;
const M: f64 = 44.0;

/// Anchos de Helvetica (milésimas de em) para los caracteres 32..=126.
const WIDTHS: [u16; 95] = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

fn width(s: &str, size: f64) -> f64 {
    let base = |c: char| match c { 'á' | 'à' | 'ä' => 'a', 'é' | 'è' => 'e', 'í' => 'I', 'ó' | 'ö' => 'o', 'ú' | 'ü' => 'u', 'ñ' => 'n', c => c };
    s.chars().map(|c| WIDTHS.get((base(c) as usize).wrapping_sub(32)).copied().unwrap_or(600) as f64).sum::<f64>() * size / 1000.0
}

fn encode(s: &str, out: &mut Vec<u8>) {
    for c in s.chars() {
        let b = match c {
            '€' => 0x80, '…' => 0x85, '–' => 0x96, '—' => 0x97, '\u{2018}' => 0x91, '\u{2019}' => 0x92, '“' => 0x93, '”' => 0x94,
            c if (c as u32) < 256 && !c.is_control() => c as u32 as u8,
            _ => b'?',
        };
        if matches!(b, b'(' | b')' | b'\\') {
            out.push(b'\\');
        }
        out.push(b);
    }
}

fn fit(s: &str, max: f64, size: f64) -> String {
    if width(s, size) <= max {
        return s.into();
    }
    let mut t: String = s.into();
    while !t.is_empty() && width(&t, size) + size * 0.6 > max {
        t.pop();
    }
    t + "…"
}

struct Doc {
    pages: Vec<Vec<u8>>,
    y: f64,
}
impl Doc {
    fn new() -> Self {
        Self { pages: vec![Vec::new()], y: H - M }
    }
    fn put(&mut self, s: &str) {
        self.pages.last_mut().expect("página").extend_from_slice(s.as_bytes());
    }
    fn text(&mut self, x: f64, y: f64, size: f64, bold: bool, rgb: &str, s: &str) {
        self.put(&format!("BT /{} {size} Tf {rgb} rg {x:.2} {y:.2} Td (", if bold { "F2" } else { "F1" }));
        encode(s, self.pages.last_mut().expect("página"));
        self.put(") Tj ET\n");
    }
    fn rect(&mut self, x: f64, y: f64, w: f64, h: f64, rgb: &str) {
        self.put(&format!("{rgb} rg {x:.2} {y:.2} {w:.2} {h:.2} re f\n"));
    }
    fn need(&mut self, h: f64) -> bool {
        if self.y - h < M + 16.0 {
            self.pages.push(Vec::new());
            self.y = H - M;
            return true;
        }
        false
    }
    fn finish(mut self, footer: &str) -> Vec<u8> {
        let n = self.pages.len();
        for i in 0..n {
            let s = format!("{footer}   Página {} de {n}", i + 1);
            let mut b = format!("BT /F1 8 Tf {GRAY} rg {M:.2} 28 Td (").into_bytes();
            encode(&s, &mut b);
            b.extend_from_slice(b") Tj ET\n");
            self.pages[i].extend(b);
        }
        let mut out = b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n".to_vec();
        let mut off = Vec::new();
        let kids: String = (0..n).map(|i| format!("{} 0 R ", 5 + i * 2)).collect();
        let mut obj = |out: &mut Vec<u8>, body: &[u8]| {
            off.push(out.len());
            out.extend(format!("{} 0 obj\n", off.len()).as_bytes());
            out.extend(body);
            out.extend(b"\nendobj\n");
        };
        obj(&mut out, b"<< /Type /Catalog /Pages 2 0 R >>");
        obj(&mut out, format!("<< /Type /Pages /Kids [{kids}] /Count {n} >>").as_bytes());
        obj(&mut out, b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
        obj(&mut out, b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
        for (i, p) in self.pages.iter().enumerate() {
            obj(&mut out, format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {W} {H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {} 0 R >>", 6 + i * 2).as_bytes());
            let mut s = format!("<< /Length {} >>\nstream\n", p.len()).into_bytes();
            s.extend(p);
            s.extend(b"endstream");
            obj(&mut out, &s);
        }
        let xref = out.len();
        let mut t = format!("xref\n0 {}\n0000000000 65535 f \n", off.len() + 1);
        for o in &off {
            let _ = write!(t, "{o:010} 00000 n \n");
        }
        let _ = write!(t, "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n", off.len() + 1);
        out.extend(t.as_bytes());
        out
    }
}

const INK: &str = "0.09 0.13 0.20";
const GRAY: &str = "0.40 0.45 0.53";
const LINE: &str = "0.86 0.88 0.91";
fn tone(t: &str) -> &'static str {
    match t { "income" => "0.10 0.55 0.32", "expense" => "0.80 0.27 0.27", _ => "0.16 0.42 0.78" }
}

/// Los informes identifican cada punto como AAAA-MM-DD, AAAA-MM o AAAA; aquí se hacen legibles.
fn period_label(s: &str, st: &Settings, short: bool) -> String {
    const MONTHS: [&str; 12] = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    let month = |m: &str| m.parse::<usize>().ok().and_then(|n| MONTHS.get(n.wrapping_sub(1)));
    let shape: String = s.chars().map(|c| if c.is_ascii_digit() { '0' } else { c }).collect();
    match shape.as_str() {
        "0000-00-00" if short => month(&s[5..7]).map_or(s.into(), |m| format!("{} {m}", s[8..].trim_start_matches('0'))),
        "0000-00-00" => format_date(s, &st.date_format),
        "0000-00" => month(&s[5..]).map_or(s.into(), |m| format!("{m} {}", &s[..4])),
        _ => s.into(),
    }
}

pub fn cell_text(c: &Cell, conv: &Converter, st: &Settings) -> String {
    match c {
        Cell::Text(s) => period_label(s, st, false),
        Cell::Date(d) => format_date(d, &st.date_format),
        Cell::Int(n) => n.to_string(),
        Cell::Percent(p) => { let s = format!("{p:.1} %"); if st.comma_decimal() { s.replace('.', ",") } else { s } }
        Cell::Money { minor, currency } => conv.format(*minor, currency, st.comma_decimal()),
        Cell::Empty => "–".into(),
    }
}

pub fn render(r: &Report, conv: &Converter, st: &Settings, today: &str) -> Result<Vec<u8>> {
    let mut d = Doc::new();
    let full = W - 2.0 * M;
    d.text(M, d.y - 14.0, 19.0, true, INK, &r.title);
    let sub = format!("Del {} al {}. Importes en {} salvo indicación contraria.", format_date(&r.from, &st.date_format), format_date(&r.to, &st.date_format), r.currency);
    d.text(M, d.y - 31.0, 9.5, false, GRAY, &sub);
    d.y -= 52.0;
    let kw = full / r.kpis.len().max(1) as f64;
    for (i, k) in r.kpis.iter().enumerate() {
        let x = M + i as f64 * kw;
        d.text(x, d.y - 8.0, 8.5, false, GRAY, &fit(&k.label, kw - 8.0, 8.5));
        d.text(x, d.y - 24.0, 13.0, true, INK, &fit(&cell_text(&k.value, conv, st), kw - 8.0, 13.5));
    }
    d.y -= 44.0;
    if let Some(s) = r.series.as_ref().filter(|s| !s.values.is_empty() && s.shape != "ranking") {
        let (h, max) = (110.0, s.values.iter().flatten().copied().max().unwrap_or(0).max(0));
        let min = s.values.iter().flatten().copied().min().unwrap_or(0).min(0);
        let span = (max - min).max(1) as f64;
        let mut x = M;
        for k in &s.keys {
            d.rect(x, d.y - 8.0, 8.0, 8.0, tone(k.tone));
            d.text(x + 12.0, d.y - 7.5, 8.5, false, GRAY, &k.label);
            x += 24.0 + width(&k.label, 8.5);
        }
        let base = d.y - 22.0 - h * (max as f64 / span);
        let slot = full / s.values.len() as f64;
        let bw = (slot * 0.7 / s.keys.len() as f64).min(26.0);
        for (i, vals) in s.values.iter().enumerate() {
            let x0 = M + i as f64 * slot + (slot - bw * vals.len() as f64) / 2.0;
            for (j, v) in vals.iter().enumerate() {
                let bh = h * (*v as f64 / span);
                d.rect(x0 + j as f64 * bw, base + bh.min(0.0), (bw - 1.0).max(0.5), bh.abs(), tone(s.keys[j].tone));
            }
        }
        d.rect(M, base, full, 0.6, GRAY);
        let bottom = d.y - 22.0 - h - 11.0;
        let step = (s.labels.len() as f64 * 46.0 / full).ceil().max(1.0) as usize;
        for (i, l) in s.labels.iter().enumerate().step_by(step) {
            d.text(M + i as f64 * slot, bottom, 7.5, false, GRAY, &period_label(l, st, true));
        }
        d.y = bottom - 24.0;
    }
    for t in &r.tables {
        d.need(60.0);
        d.text(M, d.y - 10.0, 12.0, true, INK, &t.title);
        d.y -= 22.0;
        if t.rows.is_empty() {
            d.text(M, d.y - 8.0, 9.0, false, GRAY, "Sin datos en este periodo.");
            d.y -= 28.0;
            continue;
        }
        let cells: Vec<Vec<String>> = t.rows.iter().map(|r| r.iter().map(|c| cell_text(c, conv, st)).collect()).collect();
        let mut ws: Vec<f64> = (0..t.columns.len()).map(|i| cells.iter().map(|r| width(&r[i], 9.0)).fold(width(&t.columns[i], 9.2), f64::max) + 12.0).collect();
        let sum: f64 = ws.iter().sum();
        // El espacio sobrante o faltante se reparte en proporción al contenido.
        ws.iter_mut().for_each(|w| *w *= full / sum);
        let right: Vec<bool> = t.rows[0].iter().map(|c| matches!(c, Cell::Money { .. } | Cell::Int(_) | Cell::Percent(_))).collect();
        let row = |d: &mut Doc, vals: &[String], bold: bool, rgb: &str| {
            let mut x = M;
            for (i, s) in vals.iter().enumerate() {
                let s = fit(s, ws[i] - 6.0, 9.0);
                let dx = if right[i] { ws[i] - 4.0 - width(&s, if bold { 9.4 } else { 9.0 }) } else { 0.0 };
                d.text(x + dx, d.y - 10.0, 9.0, bold, rgb, &s);
                x += ws[i];
            }
            d.rect(M, d.y - 15.5, full, 0.5, LINE);
            d.y -= 17.0;
        };
        row(&mut d, &t.columns, true, GRAY);
        for c in &cells {
            if d.need(17.0) {
                row(&mut d, &t.columns, true, GRAY);
            }
            row(&mut d, c, false, INK);
        }
        d.y -= 20.0;
    }
    for n in &r.notes {
        d.need(14.0);
        d.text(M, d.y - 8.0, 8.5, false, GRAY, &fit(n, full, 8.5));
        d.y -= 13.0;
    }
    Ok(d.finish(&format!("Finance Desk. Generado el {}.", format_date(today, &st.date_format))))
}
