import { Ellipsis, List, Pencil, Plus, SlidersHorizontal, Trash2, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { usePeriod } from "@/app/PeriodContext";
import { sectionName } from "@/app/sections";
import { Badge, Button, Empty, Glyph, IconButton, Meter, PageHeader, Panel, Query } from "@/components/ui/basics";
import { AmountField, FormError, SelectField, TextField, Toggle } from "@/components/ui/fields";
import { Menu } from "@/components/ui/Menu";
import { MissingRates } from "@/components/ui/Money";
import { Modal, useConfirm } from "@/components/ui/Modal";
import { useForm } from "@/hooks/useForm";
import { useFormat } from "@/hooks/useFormat";
import { useCategories, useCmd, useCurrencies, useRun, useSettings } from "@/services/queries";
import type { Budget } from "@/types/models";
import { monthEnd, monthStart, today } from "@/utils/dates";
import { options } from "@/utils/labels";
import { readAmount } from "@/utils/schemas";

const PERIOD = { weekly: "Semanal", monthly: "Mensual", yearly: "Anual", custom: "Fechas concretas" };

export default function BudgetsPage() {
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState<{ value?: Budget } | null>(null);
  const { period } = usePeriod();
  const f = useFormat();
  const run = useRun();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const lang = useSettings().data?.section_names;
  const now = today();
  // Se muestra la ventana de cada presupuesto que contiene hoy, o el final del periodo si es otro.
  const date = now >= period.from && now <= period.to ? now : period.to;
  const q = useCmd<Budget[]>("budgets_list", { date });
  useEffect(() => {
    if (params.has("new")) {
      setForm({});
      setParams({}, { replace: true });
    }
  }, [params, setParams]);
  const add = <Button variant="primary" icon={Plus} onClick={() => setForm({})}>Nuevo presupuesto</Button>;
  return (
    <>
      <PageHeader title={sectionName("/budgets", lang)}>{!!q.data?.length && add}</PageHeader>
      <Query q={q}>{(list) => list.length === 0 ? (
        <Panel><Empty icon={SlidersHorizontal} title="Sin presupuestos" action={add}>Asigna un límite a una categoría y el gasto se irá descontando con cada movimiento que registres.</Empty></Panel>
      ) : (
        <ul className="panel divide-y divide-line">
          {list.map((b) => (
            <li key={b.id} className="grid grid-cols-[minmax(180px,1fr)_2fr_180px] items-center gap-x-6 gap-y-3 px-4 py-4 max-[820px]:grid-cols-[1fr_auto]">
              <div className="flex min-w-0 items-center gap-3">
                <Glyph icon={b.category_icon} color={b.category_color} size={36} />
                <div className="min-w-0"><p className="truncate font-medium">{b.category_name}</p><p className="num text-[13px] text-soft">{b.period === "custom" ? "" : `${PERIOD[b.period]}, `}{f.date(b.window_from)} a {f.date(b.window_to)}</p></div>
              </div>
              <div className="max-[820px]:order-last max-[820px]:col-span-2">
                <Meter label={`Consumo de ${b.category_name}`} percent={b.percent} tone={b.state === "over" ? "neg" : b.state === "warning" ? "warn" : "info"} />
                <dl className="num mt-2 grid grid-cols-4 gap-3 text-[13px] max-[560px]:grid-cols-2">
                  {([["Asignado", f.money(b.amount_minor, b.currency)], ["Gastado", f.money(b.spent_minor, b.currency)], ["Restante", f.money(b.remaining_minor, b.currency)], ["Consumido", f.percent(b.percent)]] as const).map(([k, v]) => (
                    <div key={k}><dt className="text-soft">{k}</dt><dd className={k === "Restante" && b.remaining_minor < 0 ? "font-medium text-neg" : "font-medium"}>{v}</dd></div>
                  ))}
                </dl>
                <MissingRates total={b} />
              </div>
              <div className="flex items-center gap-2 justify-self-end">
                {b.state !== "ok" && <Badge tone={b.state === "over" ? "neg" : "warn"} icon={TriangleAlert}>{b.state === "over" ? "Superado" : "Cerca del límite"}</Badge>}
                <Menu trigger={(p) => <IconButton icon={Ellipsis} label={`Acciones del presupuesto de ${b.category_name}`} {...p} />} items={[
                  { label: "Ver gastos", icon: List, onSelect: () => navigate(`/transactions?category=${b.category_id}`) },
                  { label: "Editar", icon: Pencil, onSelect: () => setForm({ value: b }) },
                  { label: "Eliminar", icon: Trash2, danger: true, onSelect: () => confirm({ title: "Eliminar presupuesto", body: `Se eliminará el límite de ${b.category_name}. Los gastos registrados no cambian.`, confirm: "Eliminar", danger: true, action: () => run("budget_delete", { id: b.id }, "Presupuesto eliminado") }) },
                ]} />
              </div>
            </li>
          ))}
        </ul>
      )}</Query>
      {form && <BudgetForm b={form.value} onClose={() => setForm(null)} />}
    </>
  );
}

function BudgetForm({ b, onClose }: { b?: Budget; onClose: () => void }) {
  const f = useFormat();
  const run = useRun();
  const categories = useCategories("expense");
  const currencies = useCurrencies();
  const schema = useMemo(() => z.object({
    category_id: z.string().min(1, "Selecciona una categoría"), period: z.string(), amount: z.string(), currency: z.string(), start_date: z.string(), end_date: z.string(),
    alert_threshold: z.string().refine((s) => /^\d+$/.test(s) && Number(s) >= 1 && Number(s) <= 100, "Entre 1 y 100").transform(Number), is_alert: z.boolean(),
  }).transform(({ amount, ...v }, ctx) => {
    const custom = v.period === "custom";
    if (custom && (!v.start_date || !v.end_date || v.end_date < v.start_date)) ctx.addIssue({ code: "custom", path: ["end_date"], message: "Elige dos fechas en orden" });
    return { ...v, id: b?.id ?? null, start_date: custom ? v.start_date : null, end_date: custom ? v.end_date : null, amount_minor: readAmount(f, amount, v.currency, "amount", ctx) };
  }), [f, b]);
  const cur = b?.currency ?? f.primary;
  const form = useForm({ category_id: b?.category_id ?? "", period: (b?.period ?? "monthly") as string, amount: f.input(b?.amount_minor, cur), currency: cur, start_date: b?.start_date ?? monthStart(today()), end_date: b?.end_date ?? monthEnd(today()), alert_threshold: String(b?.alert_threshold ?? 80), is_alert: b?.is_alert ?? true },
    schema, async (out) => { await run("budget_save", out, b ? "Cambios guardados" : "Presupuesto creado"); onClose(); });
  const v = form.values;
  const e = form.errors;
  return (
    <Modal title={b ? "Editar presupuesto" : "Nuevo presupuesto"} onClose={onClose} onSubmit={form.submit} footer={<><Button onClick={onClose}>Cancelar</Button><Button type="submit" variant="primary" busy={form.busy}>{b ? "Guardar cambios" : "Crear presupuesto"}</Button></>}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 max-[560px]:grid-cols-1">
        <SelectField label="Categoría" value={v.category_id} onValue={(x) => form.set("category_id", x)} error={e.category_id} empty="Seleccionar" options={categories.map((c) => ({ value: c.id, label: c.name }))} />
        <SelectField label="Periodo" value={v.period} onValue={(x) => form.set("period", x)} options={options(PERIOD)} />
        <AmountField label="Cantidad asignada" symbol={f.symbol(v.currency)} value={v.amount} onValue={(x) => form.set("amount", x)} error={e.amount} />
        <SelectField label="Moneda" value={v.currency} onValue={(x) => form.set("currency", x)} options={currencies.filter((c) => c.is_active || c.code === v.currency).map((c) => ({ value: c.code, label: `${c.code}, ${c.name}` }))} />
        {v.period === "custom" && <><TextField label="Desde" type="date" value={v.start_date} onValue={(x) => form.set("start_date", x)} /><TextField label="Hasta" type="date" value={v.end_date} onValue={(x) => form.set("end_date", x)} error={e.end_date} /></>}
        <div className="col-span-full border-t border-line pt-3"><Toggle label="Avisarme" hint="Muestra un aviso al alcanzar el porcentaje y otro al superar el límite" checked={v.is_alert} onChange={(x) => form.set("is_alert", x)} /></div>
        {v.is_alert && <TextField label="Avisar al consumir (%)" type="number" min={1} max={100} value={v.alert_threshold} onValue={(x) => form.set("alert_threshold", x)} error={e.alert_threshold} />}
      </div>
      <FormError>{e.form}</FormError>
    </Modal>
  );
}
