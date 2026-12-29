import { Check, Ellipsis, Pause, Pencil, Play, Plus, RotateCw, SkipForward, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { z } from "zod";
import { ScheduleFields } from "@/components/ScheduleFields";
import { Badge, Button, Empty, Glyph, IconButton, Panel, Query, Segmented } from "@/components/ui/basics";
import { AmountField, FormError, SelectField, TextField, Toggle } from "@/components/ui/fields";
import { Menu } from "@/components/ui/Menu";
import { FlowAmount } from "@/components/ui/Money";
import { Modal, useConfirm } from "@/components/ui/Modal";
import { useForm } from "@/hooks/useForm";
import { useFormat } from "@/hooks/useFormat";
import { useAccounts, useAct, useCategories, useCmd, useRun } from "@/services/queries";
import type { FlowType, Frequency, RecurringRule, Unit } from "@/types/models";
import { relativeDay, today } from "@/utils/dates";
import { frequencyLabel } from "@/utils/labels";
import { isoDate, optionalDate, readAmount, requiredText } from "@/utils/schemas";

export function RecurringTab() {
  const q = useCmd<RecurringRule[]>("recurring_list");
  const accounts = useAccounts();
  const f = useFormat();
  const act = useAct();
  const run = useRun();
  const confirm = useConfirm();
  const [form, setForm] = useState<{ value?: RecurringRule } | null>(null);
  const add = <Button variant="primary" icon={Plus} disabled={!accounts.some((a) => a.is_active)} onClick={() => setForm({})}>Nuevo recurrente</Button>;
  return (
    <>
      <Query q={q}>{(rules) => (
        <Panel title="Movimientos recurrentes" action={rules.length > 0 && add} flush>
          {rules.length === 0 ? (
            <Empty icon={RotateCw} title="Sin movimientos recurrentes" action={add}>Programa tu salario, el alquiler o una transferencia periódica. Las suscripciones se administran en su propia sección.</Empty>
          ) : (
            <ul className="mt-2 divide-y divide-line/60 border-t border-line">
              {rules.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <Glyph icon={r.category_icon ?? "wallet"} color={r.category_color} />
                  <div className="min-w-40 flex-1">
                    <p className="font-medium">{r.description}</p>
                    <p className="text-[13px] text-soft">{frequencyLabel(r)}, {r.account_name}{r.to_account_name && ` a ${r.to_account_name}`}{r.is_auto && ", registro automático"}</p>
                  </div>
                  <div className="text-right">
                    <FlowAmount type={r.type} minor={r.amount_minor} currency={r.currency} />
                    <p className="text-[13px] text-soft">{r.status === "finished" ? "Finalizado" : r.status === "paused" ? "En pausa" : `${f.date(r.next_date)}, ${relativeDay(r.next_date)}`}</p>
                  </div>
                  {r.is_due && <><Badge tone="warn">Por registrar</Badge><Button small variant="primary" icon={Check} onClick={() => void act("recurring_post", { id: r.id, date: r.next_date }, "Movimiento registrado")}>Registrar</Button></>}
                  <Menu trigger={(p) => <IconButton icon={Ellipsis} label={`Acciones de ${r.description}`} {...p} />} items={[
                    { label: "Editar", icon: Pencil, onSelect: () => setForm({ value: r }) },
                    ...(r.status === "active" ? [
                      ...(r.is_due ? [] : [{ label: "Registrar ahora", icon: Check, onSelect: () => void act("recurring_post", { id: r.id, date: r.next_date }, `Registrado con fecha ${f.date(r.next_date)}`) }]),
                      { label: "Omitir esta fecha", icon: SkipForward, onSelect: () => void act("recurring_skip", { id: r.id, date: r.next_date }, "Fecha omitida") },
                      { label: "Pausar", icon: Pause, onSelect: () => void act("recurring_set_paused", { id: r.id, value: true }, "Recurrente en pausa") },
                    ] : r.status === "paused" ? [{ label: "Reanudar", icon: Play, onSelect: () => void act("recurring_set_paused", { id: r.id, value: false }, "Recurrente reanudado") }] : []),
                    { label: "Eliminar", icon: Trash2, danger: true, onSelect: () => confirm({ title: "Eliminar recurrente", body: `Se dejará de programar «${r.description}». Los movimientos ya registrados se conservan.`, confirm: "Eliminar", danger: true, action: () => run("recurring_delete", { id: r.id }, "Recurrente eliminado") }) },
                  ]} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}</Query>
      {form && <RecurringForm value={form.value} onClose={() => setForm(null)} />}
    </>
  );
}

function RecurringForm({ value: r, onClose }: { value?: RecurringRule; onClose: () => void }) {
  const f = useFormat();
  const run = useRun();
  const accounts = useAccounts().filter((a) => a.is_active || a.id === r?.account_id || a.id === r?.to_account_id);
  const cur = (id: string) => accounts.find((a) => a.id === id)?.currency ?? f.primary;
  const schema = useMemo(() => z.object({
    type: z.enum(["income", "expense", "transfer"]), description: requiredText("Descripción", 200), amount: z.string(), account_id: z.string().min(1, "Selecciona una cuenta"), to_account_id: z.string(), to_amount: z.string(),
    category_id: z.string(), frequency: z.string(), interval_count: z.string(), interval_unit: z.string(), next_date: isoDate, end_date: optionalDate, is_auto: z.boolean(),
  }).transform((v, ctx) => {
    const transfer = v.type === "transfer";
    if (transfer && !v.to_account_id) ctx.addIssue({ code: "custom", path: ["to_account_id"], message: "Selecciona la cuenta de destino" });
    const { amount, to_amount, ...rest } = v;
    return {
      ...rest, id: r?.id ?? null, amount_minor: readAmount(f, amount, cur(v.account_id), "amount", ctx), interval_count: Number(v.interval_count) || 0, to_account_id: transfer ? v.to_account_id : null,
      to_amount_minor: transfer && to_amount.trim() && cur(v.to_account_id) !== cur(v.account_id) ? readAmount(f, to_amount, cur(v.to_account_id), "to_amount", ctx) : null,
      category_id: transfer ? null : v.category_id || null, payment_method: r?.payment_method ?? null, notes: r?.notes ?? null,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [f, accounts, r]);
  const first = r?.account_id ?? accounts.find((a) => a.is_active)?.id ?? "";
  const form = useForm({
    type: (r?.type ?? "expense") as FlowType, description: r?.description ?? "", amount: f.input(r?.amount_minor, cur(first)), account_id: first, to_account_id: r?.to_account_id ?? "",
    to_amount: r?.to_amount_minor ? f.input(r.to_amount_minor, r.to_currency!) : "", category_id: r?.category_id ?? "", frequency: (r?.frequency ?? "monthly") as string,
    interval_count: String(r?.interval_count ?? 1), interval_unit: (r?.interval_unit ?? "month") as string, next_date: r?.next_date ?? today(), end_date: r?.end_date ?? "", is_auto: r?.is_auto ?? false,
  }, schema, async (out) => { await run("recurring_save", out, r ? "Cambios guardados" : "Recurrente creado"); onClose(); });
  const v = form.values;
  const categories = useCategories(v.type === "income" ? "income" : "expense");
  const opts = accounts.map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }));
  const transfer = v.type === "transfer";
  return (
    <Modal title={r ? "Editar recurrente" : "Nuevo recurrente"} onClose={onClose} onSubmit={form.submit}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button type="submit" variant="primary" busy={form.busy}>{r ? "Guardar cambios" : "Crear recurrente"}</Button></>}>
      <Segmented label="Tipo" className="mb-4 flex w-full" value={v.type} onChange={(x) => { form.set("type", x); form.set("category_id", ""); }} items={[{ value: "expense", label: "Gasto" }, { value: "income", label: "Ingreso" }, { value: "transfer", label: "Transferencia" }]} />
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 max-[560px]:grid-cols-1">
        <TextField className="col-span-full" label="Descripción" value={v.description} onValue={(x) => form.set("description", x)} error={form.errors.description} placeholder="Alquiler" autoFocus />
        <AmountField label="Cantidad" symbol={f.symbol(cur(v.account_id))} value={v.amount} onValue={(x) => form.set("amount", x)} error={form.errors.amount} />
        <SelectField label={transfer ? "Desde la cuenta" : "Cuenta"} value={v.account_id} onValue={(x) => form.set("account_id", x)} options={opts} error={form.errors.account_id} />
        {transfer ? <SelectField label="Hacia la cuenta" value={v.to_account_id} onValue={(x) => form.set("to_account_id", x)} options={opts.filter((o) => o.value !== v.account_id)} empty="Seleccionar" error={form.errors.to_account_id} />
          : <SelectField label="Categoría" value={v.category_id} onValue={(x) => form.set("category_id", x)} options={categories.map((c) => ({ value: c.id, label: c.name }))} empty="Sin categoría" error={form.errors.category_id} />}
        {transfer && v.to_account_id && cur(v.to_account_id) !== cur(v.account_id) && <AmountField label={`Importe recibido en ${cur(v.to_account_id)}`} symbol={f.symbol(cur(v.to_account_id))} value={v.to_amount} onValue={(x) => form.set("to_amount", x)} error={form.errors.to_amount} hint="Vacío: se usa la tasa de cada fecha" />}
        <ScheduleFields frequency={v.frequency as Frequency} count={v.interval_count} unit={v.interval_unit as Unit} onFrequency={(x) => form.set("frequency", x)} onCount={(x) => form.set("interval_count", x)} onUnit={(x) => form.set("interval_unit", x)} error={form.errors.interval_count} />
        <TextField label="Próxima fecha" type="date" value={v.next_date} onValue={(x) => form.set("next_date", x)} error={form.errors.next_date} />
        <TextField label="Finaliza (opcional)" type="date" value={v.end_date} onValue={(x) => form.set("end_date", x)} error={form.errors.end_date} />
        <div className="col-span-full"><Toggle label="Registrar automáticamente" hint="Al llegar la fecha se crea el movimiento sin preguntar. Si no, quedará por registrar." checked={v.is_auto} onChange={(x) => form.set("is_auto", x)} /></div>
      </div>
      <FormError>{form.errors.form}</FormError>
    </Modal>
  );
}
