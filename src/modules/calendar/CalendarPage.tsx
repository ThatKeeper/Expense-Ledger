import { Check, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Clock, Flag, Pause, Pencil, Plus, SkipForward, Trash2, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { useDialogs } from "@/app/DialogsContext";
import { sectionName } from "@/app/sections";
import { Button, Glyph, IconButton, PageHeader, Panel, Query, cx } from "@/components/ui/basics";
import { AmountField, FormError, SelectField, TextArea, TextField, Toggle } from "@/components/ui/fields";
import { Modal, useConfirm } from "@/components/ui/Modal";
import { useForm } from "@/hooks/useForm";
import { useFormat } from "@/hooks/useFormat";
import { useAct, useCmd, useCurrencies, useRun, useSettings } from "@/services/queries";
import type { CalendarItem } from "@/types/models";
import { WEEKDAYS, addDays, monthEnd, monthName, monthStart, relativeDay, today, weekStart } from "@/utils/dates";
import { isoDate, optionalText, readAmount, requiredText } from "@/utils/schemas";

type Look = { label: string; icon: LucideIcon; className: string };
/** Cada estado combina color, icono y nombre: nunca se distingue solo por el color. */
const LOOK: Record<string, Look> = {
  overdue: { label: "Vencido", icon: CircleAlert, className: "text-neg bg-neg/14" },
  pending: { label: "Pendiente hoy", icon: Clock, className: "text-warn bg-warn/14" },
  upcoming: { label: "Próximo", icon: Clock, className: "text-info bg-info/14" },
  completed: { label: "Completado", icon: CircleCheck, className: "text-pos bg-pos/14" },
  skipped: { label: "Omitido", icon: SkipForward, className: "text-soft bg-raised" },
  paused: { label: "En pausa", icon: Pause, className: "text-soft bg-raised" },
  important: { label: "Fecha importante", icon: Flag, className: "text-ink bg-raised" },
};
const lookOf = (i: CalendarItem): Look => ((i.kind === "event" || i.kind === "goal") && (i.status === "upcoming" || i.status === "pending") ? LOOK.important! : LOOK[i.status]!);
const KIND: Record<CalendarItem["kind"], string> = { subscription: "Renovación", payment: "Pago de suscripción", recurring: "Movimiento recurrente", goal: "Objetivo de ahorro", event: "Evento" };

export default function CalendarPage() {
  const [params, setParams] = useSearchParams();
  const settings = useSettings().data;
  const start = settings?.week_start ?? "monday";
  const now = today();
  const [day, setDay] = useState(params.get("date") ?? now);
  const [form, setForm] = useState<{ value?: CalendarItem } | null>(null);
  useEffect(() => {
    const d = params.get("date");
    if (!d) return;
    setDay(d);
    setParams({}, { replace: true });
  }, [params, setParams]);
  const month = monthStart(day);
  const first = weekStart(month, start);
  const last = addDays(weekStart(monthEnd(month), start), 6);
  const days = useMemo(() => {
    const out: string[] = [];
    for (let d = first; d <= last; d = addDays(d, 1)) out.push(d);
    return out;
  }, [first, last]);
  const q = useCmd<CalendarItem[]>("calendar", { from: first, to: last });
  const names = Array.from({ length: 7 }, (_, i) => WEEKDAYS[(i + (start === "monday" ? 1 : 0)) % 7]!);
  return (
    <>
      <PageHeader title={sectionName("/calendar", settings?.section_names)}><Button variant="primary" icon={Plus} onClick={() => setForm({})}>Nuevo evento</Button></PageHeader>
      <Query q={q}>{(items) => (
        <div className="grid grid-cols-[1fr_320px] items-start gap-5 max-[1080px]:grid-cols-1">
          <section className="panel overflow-hidden">
            <header className="flex flex-wrap items-center gap-2 px-4 py-3">
              <h2 className="num mr-auto text-base font-semibold">{monthName(month)}</h2>
              <IconButton icon={ChevronLeft} label="Mes anterior" onClick={() => setDay(monthStart(month, -1))} />
              <Button small onClick={() => setDay(now)}>Hoy</Button>
              <IconButton icon={ChevronRight} label="Mes siguiente" onClick={() => setDay(monthStart(month, 1))} />
            </header>
            <div className="grid grid-cols-7 border-t border-line text-center text-[13px] text-soft">{names.map((n) => <span key={n} className="py-1.5"><abbr title={n} className="no-underline">{n.slice(0, 3)}</abbr></span>)}</div>
            <div key={month} className="month-in grid grid-cols-7 gap-px border-t border-line bg-line">
              {days.map((d) => {
                const list = items.filter((i) => i.date === d);
                const inside = d.slice(0, 7) === month.slice(0, 7);
                return (
                  <button key={d} type="button" onClick={() => setDay(d)} aria-pressed={d === day} aria-label={`${Number(d.slice(8))} de ${monthName(d)}, ${list.length} eventos`}
                    className={cx("flex min-h-[92px] min-w-0 flex-col gap-1 p-1.5 text-left align-top", inside ? "bg-surface" : "bg-bg", "transition-colors", d === day ? "relative z-[1] outline-2 -outline-offset-2 outline-info" : "hover:bg-raised/60")}>
                    <span className={cx("num grid size-6 place-items-center rounded-full text-[13px]", d === now ? "bg-accent font-semibold text-on-accent" : inside ? "text-ink" : "text-faint")}>{Number(d.slice(8))}</span>
                    {list.slice(0, 3).map((i, n) => {
                      const L = lookOf(i);
                      return <span key={n} title={`${i.title}: ${L.label}`} className={cx("flex w-full items-center gap-1 rounded px-1 py-px text-xs", L.className)}><L.icon size={11} className="shrink-0" aria-hidden /><span className="truncate max-[700px]:hidden">{i.title}</span></span>;
                    })}
                    {list.length > 3 && <span className="px-1 text-xs text-soft">{list.length - 3} más</span>}
                  </button>
                );
              })}
            </div>
            <ul aria-label="Leyenda" className="flex flex-wrap gap-x-4 gap-y-1.5 px-4 py-3 text-[13px] text-soft">
              {Object.values(LOOK).map((l) => <li key={l.label} className="flex items-center gap-1.5"><span className={cx("grid size-5 place-items-center rounded", l.className)}><l.icon size={12} aria-hidden /></span>{l.label}</li>)}
            </ul>
          </section>
          <DayPanel day={day} items={items.filter((i) => i.date === day)} onAdd={() => setForm({})} onEdit={(value) => setForm({ value })} />
        </div>
      )}</Query>
      {form && <EventForm e={form.value} day={day} onClose={() => setForm(null)} />}
    </>
  );
}

function DayPanel({ day, items, onAdd, onEdit }: { day: string; items: CalendarItem[]; onAdd: () => void; onEdit: (i: CalendarItem) => void }) {
  const f = useFormat();
  const { open } = useDialogs();
  const act = useAct();
  const run = useRun();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const view = (i: CalendarItem) => {
    if (i.kind === "subscription" || i.kind === "payment") open({ kind: "subscription-detail", id: i.ref_id });
    else if (i.kind === "recurring") navigate("/transactions?tab=recurring");
    else if (i.kind === "goal") navigate(`/savings?id=${i.ref_id}`);
    else onEdit(i);
  };
  const event = (i: CalendarItem, done: boolean) => ({ id: i.ref_id, title: i.title, date: i.date, amount_minor: i.amount_minor, currency: i.currency, notes: i.notes ?? null, is_done: done });
  return (
    <Panel title={<>{f.date(day)} <span className="font-normal text-soft">{relativeDay(day)}</span></>} action={<IconButton icon={Plus} label="Nuevo evento este día" onClick={onAdd} />}>
      {items.length === 0 && <p className="py-6 text-center text-soft">Nada programado</p>}
      <ul className="space-y-4">
        {items.map((i, n) => {
          const L = lookOf(i);
          return (
            <li key={n}>
              <div className="flex items-start gap-2.5">
                {i.kind === "event" ? <span className={cx("grid size-7 shrink-0 place-items-center rounded-md", L.className)}><L.icon size={15} aria-hidden /></span>
                  : <Glyph icon={i.kind === "recurring" ? "auto" : i.icon} name={i.title} fallback={i.icon ?? "wallet"} color={i.color} size={28} />}
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => view(i)}><span className="block font-medium break-words hover:underline">{i.title}</span><span className="block text-[13px] text-soft">{KIND[i.kind]}, {L.label.toLowerCase()}</span></button>
                {i.amount_minor != null && i.currency && <span className="num font-medium whitespace-nowrap">{f.money(i.amount_minor, i.currency)}</span>}
              </div>
              {i.notes && <p className="selectable mt-1 ml-[38px] text-[13px] text-soft">{i.notes}</p>}
              {i.is_actionable && (
                <div className="mt-2 ml-[38px] flex flex-wrap gap-1.5">
                  {i.kind === "subscription" && <Button small icon={Check} onClick={() => open({ kind: "pay", id: i.ref_id, due: i.date })}>Registrar pago</Button>}
                  {i.kind === "recurring" && <Button small icon={Check} onClick={() => void act("recurring_post", { id: i.ref_id, date: i.date }, "Movimiento registrado")}>Registrar</Button>}
                  {i.kind === "event" && <>
                    <Button small icon={Check} onClick={() => void act("event_save", event(i, !i.is_done), i.is_done ? "Evento reabierto" : "Evento completado")}>{i.is_done ? "Reabrir" : "Completar"}</Button>
                    <IconButton icon={Pencil} size={15} label={`Editar ${i.title}`} onClick={() => onEdit(i)} />
                    <IconButton icon={Trash2} size={15} label={`Eliminar ${i.title}`} onClick={() => confirm({ title: "Eliminar evento", body: `Se eliminará «${i.title}» del calendario.`, confirm: "Eliminar", danger: true, action: () => run("event_delete", { id: i.ref_id }, "Evento eliminado") })} />
                  </>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function EventForm({ e: ev, day, onClose }: { e?: CalendarItem; day: string; onClose: () => void }) {
  const f = useFormat();
  const run = useRun();
  const currencies = useCurrencies();
  const schema = useMemo(() => z.object({ title: requiredText("Título", 120), date: isoDate, amount: z.string(), currency: z.string(), notes: optionalText(1000), is_done: z.boolean() })
    .transform(({ amount, currency, ...v }, ctx) => ({ ...v, id: ev?.ref_id ?? null, amount_minor: amount.trim() ? readAmount(f, amount, currency, "amount", ctx) : null, currency: amount.trim() ? currency : null })), [f, ev]);
  const cur = ev?.currency ?? f.primary;
  const form = useForm({ title: ev?.title ?? "", date: ev?.date ?? day, amount: f.input(ev?.amount_minor, cur), currency: cur, notes: ev?.notes ?? "", is_done: ev?.is_done ?? false }, schema, async (out) => { await run("event_save", out, ev ? "Cambios guardados" : "Evento creado"); onClose(); });
  const v = form.values;
  const e = form.errors;
  return (
    <Modal title={ev ? "Editar evento" : "Nuevo evento"} onClose={onClose} onSubmit={form.submit} footer={<><Button onClick={onClose}>Cancelar</Button><Button type="submit" variant="primary" busy={form.busy}>{ev ? "Guardar cambios" : "Crear evento"}</Button></>}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 max-[560px]:grid-cols-1">
        <TextField className="col-span-full" label="Título" value={v.title} onValue={(x) => form.set("title", x)} error={e.title} placeholder="Declaración de impuestos" autoFocus />
        <TextField className="col-span-full" label="Fecha" type="date" value={v.date} onValue={(x) => form.set("date", x)} error={e.date} />
        <AmountField label="Importe (opcional)" symbol={f.symbol(v.currency)} value={v.amount} onValue={(x) => form.set("amount", x)} error={e.amount} hint="Solo informativo: no crea un movimiento" />
        <SelectField label="Moneda" value={v.currency} onValue={(x) => form.set("currency", x)} options={currencies.filter((c) => c.is_active || c.code === v.currency).map((c) => ({ value: c.code, label: `${c.code}, ${c.name}` }))} />
        <TextArea className="col-span-full" label="Notas" value={v.notes} onValue={(x) => form.set("notes", x)} error={e.notes} />
        {ev && <div className="col-span-full"><Toggle label="Completado" checked={v.is_done} onChange={(x) => form.set("is_done", x)} /></div>}
      </div>
      <FormError>{e.form}</FormError>
    </Modal>
  );
}
