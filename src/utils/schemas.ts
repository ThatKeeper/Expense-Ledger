import { z } from "zod";
import type { Format } from "@/hooks/useFormat";
import { formatMinor } from "./money";

const MAX_MINOR = 100_000_000_000_000;

export const requiredText = (label: string, max: number) =>
  z.string().trim().min(1, `${label}: este campo es obligatorio`).max(max, `${label}: máximo ${max} caracteres`);
export const optionalText = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres`).transform((s) => s || null);
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Elige una fecha");
export const optionalDate = z.union([z.literal(""), isoDate]).transform((s) => s || null);
export const webUrl = z.string().trim().max(500, "Máximo 500 caracteres")
  .refine((s) => !s || /^https?:\/\/[^\s/"<>][^\s"<>]*$/i.test(s), "La dirección debe comenzar con http:// o https://")
  .transform((s) => s || null);

/** Añade al contexto el error de un importe no válido y devuelve su valor en unidades menores. */
export function readAmount(fmt: Format, text: string, currency: string, path: string, ctx: z.RefinementCtx, allowNonPositive = false): number {
  const n = fmt.parse(text, currency);
  const fail = (message: string) => ctx.addIssue({ code: "custom", path: [path], message });
  if (n === null) fail(text.trim() ? `Escribe una cantidad como ${fmt.input(123450, currency)}` : "Escribe una cantidad");
  else if (!allowNonPositive && n <= 0) fail("La cantidad debe ser mayor que cero");
  else if (Math.abs(n) > MAX_MINOR) fail(`La cantidad máxima es ${formatMinor(MAX_MINOR, 2, "comma")}`);
  return n ?? 0;
}
