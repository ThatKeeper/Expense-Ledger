/** Fechas civiles como texto AAAA-MM-DD. Los cálculos usan UTC para no depender de la zona horaria. */
export type PeriodKind = "day" | "week" | "month" | "year" | "custom";
export interface Period {
  kind: PeriodKind;
  from: string;
  to: string;
}

const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (d: Date) => d.toISOString().slice(0, 10);
const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function addDays(iso: string, n: number): string {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return toIso(d);
}
export function diffDays(a: string, b: string): number {
  return Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86_400_000);
}
export function monthStart(iso: string, shift = 0): string {
  const d = toDate(iso);
  return toIso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + shift, 1)));
}
export const monthEnd = (iso: string) => addDays(monthStart(iso, 1), -1);
export function weekStart(iso: string, start: "monday" | "sunday"): string {
  const day = toDate(iso).getUTCDay();
  return addDays(iso, -(start === "sunday" ? day : (day + 6) % 7));
}

export function periodOf(kind: Exclude<PeriodKind, "custom">, date: string, start: "monday" | "sunday"): Period {
  if (kind === "day") return { kind, from: date, to: date };
  if (kind === "week") {
    const from = weekStart(date, start);
    return { kind, from, to: addDays(from, 6) };
  }
  if (kind === "month") return { kind, from: monthStart(date), to: monthEnd(date) };
  const y = date.slice(0, 4);
  return { kind, from: `${y}-01-01`, to: `${y}-12-31` };
}

/** Periodo contiguo: `dir` -1 retrocede, 1 avanza. */
export function shiftPeriod(p: Period, dir: -1 | 1, start: "monday" | "sunday"): Period {
  if (p.kind === "custom") {
    const n = (diffDays(p.from, p.to) + 1) * dir;
    return { ...p, from: addDays(p.from, n), to: addDays(p.to, n) };
  }
  return periodOf(p.kind, dir === 1 ? addDays(p.to, 1) : addDays(p.from, -1), start);
}

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
export const shortMonth = (iso: string) => MONTHS[Number(iso.slice(5, 7)) - 1]!.slice(0, 3);
export function monthName(iso: string): string {
  const m = MONTHS[Number(iso.slice(5, 7)) - 1]!;
  return `${m[0]!.toUpperCase()}${m.slice(1)} ${iso.slice(0, 4)}`;
}
export const weekday = (iso: string) => toDate(iso).getUTCDay();

export function formatDate(iso: string, format: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-") as [string, string, string];
  switch (format) {
    case "yyyy-mm-dd": return `${y}-${m}-${d}`;
    case "mm/dd/yyyy": return `${m}/${d}/${y}`;
    case "d mmm yyyy": return `${Number(d)} ${shortMonth(iso)} ${y}`;
    default: return `${d}/${m}/${y}`;
  }
}

export function relativeDay(iso: string, now = today()): string {
  const n = diffDays(now, iso);
  if (n === 0) return "hoy";
  if (n === 1) return "mañana";
  if (n === -1) return "ayer";
  return n > 0 ? `en ${n} días` : `hace ${-n} días`;
}
