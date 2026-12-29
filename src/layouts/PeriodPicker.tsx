import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { usePeriod } from "@/app/PeriodContext";
import { Button, IconButton } from "@/components/ui/basics";
import { TextField } from "@/components/ui/fields";
import { usePopover } from "@/components/ui/Menu";
import { useFormat } from "@/hooks/useFormat";
import { monthName, periodOf, shiftPeriod, today, type Period, type PeriodKind } from "@/utils/dates";

const KINDS: { value: PeriodKind; label: string }[] = [
  { value: "day", label: "Día" }, { value: "week", label: "Semana" }, { value: "month", label: "Mes" }, { value: "year", label: "Año" }, { value: "custom", label: "Personalizado" },
];

export function usePeriodLabel() {
  const f = useFormat();
  return (p: Period) => (p.kind === "month" ? monthName(p.from) : p.kind === "year" ? p.from.slice(0, 4) : p.kind === "day" ? f.date(p.from) : `${f.date(p.from)} – ${f.date(p.to)}`);
}

export function PeriodPicker() {
  const { period, setPeriod, weekStart } = usePeriod();
  const label = usePeriodLabel()(period);
  const { open, setOpen, ref } = usePopover();
  const [from, setFrom] = useState(period.from);
  const [to, setTo] = useState(period.to);
  const now = today();
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to;

  function choose(kind: PeriodKind) {
    if (kind === "custom") {
      setFrom(period.from);
      setTo(period.to);
      setOpen(true);
      return;
    }
    // Mantiene el contexto: al ampliar o reducir se queda en el periodo que se estaba viendo.
    setPeriod(periodOf(kind, now >= period.from && now <= period.to ? now : period.from, weekStart));
    setOpen(false);
  }
  return (
    <div ref={ref} className="relative flex items-center">
      <select aria-label="Tipo de periodo" className="control !h-9 !w-auto" value={period.kind} onChange={(e) => choose(e.target.value as PeriodKind)}>
        {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
      </select>
      <IconButton icon={ChevronLeft} label="Periodo anterior" title="Periodo anterior (Alt+←)" className="ml-1" onClick={() => setPeriod(shiftPeriod(period, -1, weekStart))} />
      <button type="button" className="num min-w-[116px] rounded-md px-1 py-1 text-center font-medium whitespace-nowrap hover:bg-raised"
        title={period.kind === "custom" ? "Cambiar fechas" : "Volver a hoy (Alt+H)"} onClick={() => (period.kind === "custom" ? choose("custom") : setPeriod(periodOf(period.kind, now, weekStart)))}>
        <span key={label} className="fade-in inline-block">{label}</span>
      </button>
      <IconButton icon={ChevronRight} label="Periodo siguiente" title="Periodo siguiente (Alt+→)" onClick={() => setPeriod(shiftPeriod(period, 1, weekStart))} />
      {open && (
        <form className="pop absolute top-full left-0 z-40 mt-2 w-80 rounded-lg border border-line bg-raised p-4 shadow-xl"
          onSubmit={(e) => { e.preventDefault(); if (valid) { setPeriod({ kind: "custom", from, to }); setOpen(false); } }}>
          <div className="grid grid-cols-2 gap-3">
            <TextField label="Desde" type="date" value={from} onValue={setFrom} />
            <TextField label="Hasta" type="date" value={to} onValue={setTo} error={from && to && from > to ? "Debe ser posterior" : undefined} />
          </div>
          <div className="mt-3 flex justify-end"><Button type="submit" variant="primary" small disabled={!valid}>Aplicar periodo</Button></div>
        </form>
      )}
    </div>
  );
}
