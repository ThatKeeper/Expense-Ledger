import { useId } from "react";
import { cx } from "@/components/ui/basics";
import { SelectField } from "@/components/ui/fields";
import { useFormat } from "@/hooks/useFormat";
import { useCmd } from "@/services/queries";
import type { WeekendRule } from "@/types/models";
import { WEEKDAYS, weekday } from "@/utils/dates";

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

export const usePayDays = (days: string, weekend: WeekendRule) =>
  useCmd<string[]>("pay_days_preview", { pay_days: days, weekend_rule: weekend }, !!days).data;

/** Días del mes en que llega un cobro, con las próximas fechas ya calculadas por el núcleo. */
export function PayDays({ days, weekend, onDays, onWeekend, error }: { days: string; weekend: WeekendRule; onDays: (d: string) => void; onWeekend: (w: WeekendRule) => void; error?: string }) {
  const f = useFormat();
  const id = useId();
  const chosen = new Set(days.split(",").filter(Boolean).map(Number));
  const next = usePayDays(days, weekend);
  const toggle = (d: number) => {
    if (!chosen.delete(d)) chosen.add(d);
    onDays([...chosen].sort((a, b) => a - b).join(","));
  };
  return (
    <fieldset className="col-span-full rounded-lg bg-bg p-3 ring-1 ring-line" aria-describedby={`${id}-msg`}>
      <legend className="float-left mb-2 text-[13px] font-medium text-soft">Días en que lo recibes</legend>
      <div className="clear-both grid grid-cols-8 gap-1 max-[560px]:grid-cols-7">
        {DAYS.map((d) => (
          <button key={d} type="button" aria-pressed={chosen.has(d)} aria-label={d === 31 ? "Último día del mes" : `Día ${d}`} onClick={() => toggle(d)}
            className={cx("num h-8 rounded-md text-[13px] transition-[background-color,color,scale] active:scale-90", d === 31 && "col-span-2", chosen.has(d) ? "bg-accent font-semibold text-on-accent" : "bg-raised text-soft hover:text-ink")}>{d === 31 ? "Último día" : d}</button>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-4 max-[560px]:grid-cols-1">
        <SelectField label="Si cae en fin de semana" value={weekend} onValue={(w) => onWeekend(w as WeekendRule)} options={[{ value: "none", label: "Mantener la fecha" }, { value: "before", label: "Pasar al viernes anterior" }, { value: "after", label: "Pasar al lunes siguiente" }]} />
        <div>
          <p className="mb-1.5 text-[13px] font-medium text-soft">Próximas fechas</p>
          <p id={`${id}-msg`} className={cx("num text-[13px]", error ? "text-neg" : "text-ink")} role={error ? "alert" : undefined}>
            {error ?? (days && next ? next.slice(0, 4).map((d) => `${WEEKDAYS[weekday(d)]!.slice(0, 3)} ${f.date(d)}`).join(", ") : "Elige uno o varios días")}
          </p>
        </div>
      </div>
    </fieldset>
  );
}
