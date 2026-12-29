import { Wallet } from "lucide-react";
import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { z } from "zod";
import { ScheduleFields } from "@/components/ScheduleFields";
import { Button, Empty } from "@/components/ui/basics";
import { AmountField, FormError, LookPicker, SelectField, TextArea, TextField } from "@/components/ui/fields";
import { Modal } from "@/components/ui/Modal";
import { useForm } from "@/hooks/useForm";
import { useFormat } from "@/hooks/useFormat";
import { useCategories, useCmd, useCurrencies, useRun, useSettings } from "@/services/queries";
import type { Account, Frequency, Subscription, Unit } from "@/types/models";
import { today } from "@/utils/dates";
import { isoDate, optionalDate, optionalText, readAmount, requiredText, webUrl } from "@/utils/schemas";

export function SubscriptionForm({ value, onClose }: { value?: Subscription; onClose: () => void }) {
  const accounts = useCmd<Account[]>("accounts_list").data;
  const settings = useSettings().data;
  const navigate = useNavigate();
  if (!accounts || !settings) return null;
  const usable = accounts.filter((a) => a.is_active || a.id === value?.account_id);
  if (!usable.length)
    return (
      <Modal title="Nueva suscripción" size="sm" onClose={onClose}>
        <Empty icon={Wallet} title="Primero crea una cuenta" action={<Button variant="primary" onClick={() => { onClose(); navigate("/accounts?new=1"); }}>Crear cuenta</Button>}>Los pagos de la suscripción se registran como gastos de una cuenta.</Empty>
      </Modal>
    );
  const fallback = usable.find((a) => a.id === settings.default_account_id) ?? usable[0]!;
  return <Form s={value} accounts={usable} fallback={fallback} onClose={onClose} />;
}

function Form({ s, accounts, fallback, onClose }: { s?: Subscription; accounts: Account[]; fallback: Account; onClose: () => void }) {
  const f = useFormat();
  const run = useRun();
  const currencies = useCurrencies();
  const categories = useCategories("expense");
  const schema = useMemo(() => z.object({
    name: requiredText("Nombre", 100), description: optionalText(500), provider: optionalText(100), price: z.string(), currency: z.string(), frequency: z.string(), interval_count: z.string(), interval_unit: z.string(),
    start_date: isoDate, next_due_date: optionalDate, category_id: z.string().transform((x) => x || null), account_id: z.string().min(1, "Selecciona una cuenta"), notes: optionalText(2000), url: webUrl, color: z.string(), icon: z.string(),
  }).transform(({ price, ...v }, ctx) => {
    if (v.next_due_date && v.next_due_date < v.start_date) ctx.addIssue({ code: "custom", path: ["next_due_date"], message: "No puede ser anterior a la contratación" });
    return { ...v, id: s?.id ?? null, interval_count: Number(v.interval_count) || 0, price_minor: readAmount(f, price, v.currency, "price", ctx) };
  }), [f, s]);
  const currency = s?.currency ?? fallback.currency;
  const form = useForm({
    name: s?.name ?? "", description: s?.description ?? "", provider: s?.provider ?? "", price: f.input(s?.price_minor, currency), currency, frequency: (s?.frequency ?? "monthly") as string, interval_count: String(s?.interval_count ?? 1),
    interval_unit: (s?.interval_unit ?? "month") as string, start_date: s?.start_date ?? today(), next_due_date: s?.next_due_date ?? "", category_id: s?.category_id ?? "", account_id: s?.account_id ?? fallback.id, notes: s?.notes ?? "", url: s?.url ?? "",
    color: s?.color ?? "#338ced", icon: s?.icon ?? "auto",
  }, schema, async (out) => { await run("subscription_save", out, s ? "Cambios guardados" : "Suscripción creada"); onClose(); });
  const v = form.values;
  const e = form.errors;
  return (
    <Modal title={s ? `Editar ${s.name}` : "Nueva suscripción"} onClose={onClose} onSubmit={form.submit} footer={<><Button onClick={onClose}>Cancelar</Button><Button type="submit" variant="primary" busy={form.busy}>{s ? "Guardar cambios" : "Crear suscripción"}</Button></>}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 max-[560px]:grid-cols-1">
        <TextField className="col-span-full" label="Nombre" value={v.name} onValue={(x) => form.set("name", x)} error={e.name} placeholder="Netflix, Spotify, ChatGPT…" autoFocus />
        <AmountField label="Precio" symbol={f.symbol(v.currency)} value={v.price} onValue={(x) => form.set("price", x)} error={e.price} hint={s && s.payment_count > 0 ? "Los pagos anteriores no cambian" : undefined} />
        <SelectField label="Moneda" value={v.currency} onValue={(x) => form.set("currency", x)} error={e.currency} options={currencies.filter((c) => c.is_active || c.code === v.currency).map((c) => ({ value: c.code, label: `${c.code}, ${c.name}` }))} />
        <ScheduleFields frequency={v.frequency as Frequency} count={v.interval_count} unit={v.interval_unit as Unit} onFrequency={(x) => form.set("frequency", x)} onCount={(x) => form.set("interval_count", x)} onUnit={(x) => form.set("interval_unit", x)} error={e.interval_count} />
        <SelectField label="Cuenta de pago" value={v.account_id} onValue={(x) => form.set("account_id", x)} error={e.account_id} options={accounts.map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }))} />
        <TextField label="Fecha de contratación" type="date" value={v.start_date} onValue={(x) => form.set("start_date", x)} error={e.start_date} />
        <TextField label="Próximo cobro" type="date" value={v.next_due_date} onValue={(x) => form.set("next_due_date", x)} error={e.next_due_date} hint={v.next_due_date ? undefined : "Vacío: se calcula desde la contratación"} />
        <SelectField label="Categoría" value={v.category_id} onValue={(x) => form.set("category_id", x)} error={e.category_id} empty="Sin categoría" options={categories.map((c) => ({ value: c.id, label: c.name }))} />
        <LookPicker color={v.color} icon={v.icon} onColor={(x) => form.set("color", x)} onIcon={(x) => form.set("icon", x)} auto={{ name: v.name, fallback: "repeat" }} />
      </div>
      <details className="mt-4" open={!!s && !!(s.provider || s.url || s.notes || s.description)}>
        <summary className="text-soft hover:text-ink">Más detalles</summary>
        <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3.5 max-[560px]:grid-cols-1">
          <TextField label="Proveedor" value={v.provider} onValue={(x) => form.set("provider", x)} error={e.provider} />
          <TextField label="Web del servicio" value={v.url} onValue={(x) => form.set("url", x)} error={e.url} placeholder="https://" />
          <TextField className="col-span-full" label="Descripción" value={v.description} onValue={(x) => form.set("description", x)} error={e.description} />
          <TextArea className="col-span-full" label="Notas" value={v.notes} onValue={(x) => form.set("notes", x)} error={e.notes} />
        </div>
      </details>
      <FormError>{e.form}</FormError>
    </Modal>
  );
}
