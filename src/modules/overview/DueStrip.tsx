import { useDialogs } from "@/app/DialogsContext";
import { cx } from "@/components/ui/basics";
import { iconFor } from "@/components/ui/icons";
import { useFormat } from "@/hooks/useFormat";
import type { CalendarItem } from "@/types/models";
import { addDays, relativeDay, shortMonth, today, weekday } from "@/utils/dates";
import { useNavigate } from "react-router-dom";

const DAYS = 31;

/**
 * Cinta de los próximos 30 días: cada compromiso se sitúa en su fecha, de modo que se
 * vea de un golpe cuándo se concentran los pagos. Une Subscriptio con los recurrentes.
 */
export function DueStrip({ items }: { items: CalendarItem[] }) {
  const f = useFormat();
  const { open } = useDialogs();
  const navigate = useNavigate();
  const now = today();
  const late = items.filter((i) => i.date < now);
  const days = Array.from({ length: DAYS }, (_, n) => addDays(now, n));
  const go = (i: CalendarItem) => (i.kind === "subscription" ? open({ kind: "subscription-detail", id: i.ref_id }) : navigate("/transactions?tab=recurring"));
  const mark = (i: CalendarItem, n: number) => {
    const Icon = iconFor(i.icon ?? "wallet");
    const name = `${i.title}, ${i.amount_minor && i.currency ? f.money(i.amount_minor, i.currency) : ""}, ${relativeDay(i.date)}`;
    return (
      <button key={`${i.ref_id}${i.date}${n}`} type="button" title={name} aria-label={name} onClick={() => go(i)}
        className="grid size-7 place-items-center rounded-md hover:brightness-125" style={{ color: i.color ?? "var(--soft)", background: `color-mix(in srgb, ${i.color ?? "var(--soft)"} 22%, transparent)` }}>
        <Icon size={15} aria-hidden />
      </button>
    );
  };
  return (
    <div className="flex gap-4 overflow-x-auto pb-1">
      {late.length > 0 && (
        <div className="flex shrink-0 flex-col justify-between border-r border-line pr-4">
          <div className="flex max-w-40 flex-wrap content-end gap-1" style={{ minHeight: 60 }}>{late.slice(0, 8).map(mark)}</div>
          <span className="mt-2 text-xs font-medium text-neg">{late.length === 1 ? "1 vencido" : `${late.length} vencidos`}</span>
        </div>
      )}
      <ol className="grid min-w-[900px] flex-1" style={{ gridTemplateColumns: `repeat(${DAYS}, minmax(0, 1fr))` }}>
        {days.map((d, n) => {
          const list = items.filter((i) => i.date === d);
          const first = n === 0 || d.endsWith("-01");
          const weekend = [0, 6].includes(weekday(d));
          return (
            <li key={d} className="flex flex-col items-center">
              <div className="flex flex-1 flex-col items-center justify-end gap-1" style={{ minHeight: 60 }}>{list.slice(0, 3).map(mark)}{list.length > 3 && <span className="text-xs text-soft">+{list.length - 3}</span>}</div>
              <span className={cx("mt-2 h-1 w-full", n === 0 ? "rounded-l bg-info" : list.length ? "bg-faint" : "bg-raised")} aria-hidden />
              <span className={cx("num mt-1 text-xs", n === 0 ? "font-semibold text-info" : list.length ? "text-ink" : weekend ? "text-faint/70" : "text-faint")}>{Number(d.slice(8))}</span>
              <span className="h-4 text-[11px] text-soft">{n === 0 ? "hoy" : first ? shortMonth(d) : ""}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
