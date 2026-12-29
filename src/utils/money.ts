export type NumberFormat = "comma" | "point";

const separators = (f: NumberFormat) => (f === "comma" ? { group: ",", point: "." } : { group: ".", point: "," });

/** Escribe unidades menores como texto, sin pasar nunca por coma flotante. */
export function formatMinor(minor: number, decimals: number, f: NumberFormat, grouped = true): string {
  const { group, point } = separators(f);
  const digits = String(Math.abs(minor)).padStart(decimals + 1, "0");
  const int = digits.slice(0, digits.length - decimals);
  const frac = decimals ? point + digits.slice(-decimals) : "";
  return (minor < 0 ? "-" : "") + (grouped ? int.replace(/\B(?=(\d{3})+$)/g, group) : int) + frac;
}

/**
 * Lee un importe escrito a mano. Devuelve `null` si es ambiguo o tiene más decimales de
 * los que admite la moneda: es preferible pedir una corrección a adivinar una cantidad.
 */
export function parseMinor(text: string, decimals: number, f: NumberFormat): number | null {
  const { group, point } = separators(f);
  const s = text.replace(/\s/g, "");
  const g = `\\${group}`;
  const re = new RegExp(`^(-?)(\\d+|\\d{1,3}(?:${g}\\d{3})+)?(?:\\${point}(\\d*))?$`);
  const m = re.exec(s);
  if (!m || (!m[2] && !m[3])) return null;
  const frac = m[3] ?? "";
  if (frac.length > decimals) return null;
  const n = Number((m[2] ?? "0").replaceAll(group, "") + frac.padEnd(decimals, "0"));
  if (!Number.isSafeInteger(n)) return null;
  return m[1] && n ? -n : n;
}

/** Notación breve para ejes: 1.2 K, 3.5 M. */
export function compact(minor: number, decimals: number, f: NumberFormat): string {
  const v = minor / 10 ** decimals;
  const a = Math.abs(v);
  const [n, suffix] = a >= 1e9 ? [v / 1e9, "MM"] : a >= 1e6 ? [v / 1e6, "M"] : a >= 1e4 ? [v / 1e3, "K"] : [v, ""];
  const s = String(Math.round(n * 10) / 10);
  return (f === "point" ? s.replace(".", ",") : s) + suffix;
}
