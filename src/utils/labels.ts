import type { FlowType, Frequency, Unit } from "@/types/models";

export const FLOW_LABEL: Record<FlowType, string> = { income: "Ingreso", expense: "Gasto", transfer: "Transferencia" };
export const METHOD_LABEL: Record<string, string> = { cash: "Efectivo", card: "Tarjeta", transfer: "Transferencia bancaria", debit: "Débito automático", other: "Otro" };
export const SOURCE_LABEL: Record<string, string> = { manual: "Manual", subscription: "Suscripción", recurring: "Recurrente", import: "Importado" };
export const ACCOUNT_TYPE_LABEL: Record<string, string> = { cash: "Efectivo", bank: "Cuenta bancaria", card: "Tarjeta", savings: "Ahorros", other: "Otra" };
export const FREQUENCY_LABEL: Record<Frequency, string> = {
  weekly: "Semanal", semimonthly: "Quincenal", monthly: "Mensual", quarterly: "Trimestral", semiannual: "Semestral", annual: "Anual", custom: "Personalizada",
};
const UNIT_LABEL: Record<Unit, [string, string]> = { day: ["día", "días"], week: ["semana", "semanas"], month: ["mes", "meses"], year: ["año", "años"] };

export function frequencyLabel(s: { frequency: Frequency; interval_count: number; interval_unit: Unit }): string {
  if (s.frequency !== "custom") return FREQUENCY_LABEL[s.frequency];
  const [one, many] = UNIT_LABEL[s.interval_unit];
  return s.interval_count === 1 ? `Cada ${one}` : `Cada ${s.interval_count} ${many}`;
}
export const unitOptions = (n: number) =>
  (Object.keys(UNIT_LABEL) as Unit[]).map((u) => ({ value: u, label: UNIT_LABEL[u][n === 1 ? 0 : 1] }));
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));
