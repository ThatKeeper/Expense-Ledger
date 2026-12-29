import { useMemo } from "react";
import { z } from "zod";
import { Button, Glyph } from "@/components/ui/basics";
import { AmountField, FormError, SelectField, TextArea, TextField } from "@/components/ui/fields";
import { Modal } from "@/components/ui/Modal";
import { useForm } from "@/hooks/useForm";
import { useFormat } from "@/hooks/useFormat";
import { useCmd, useRun } from "@/services/queries";
import type { Account, Subscription } from "@/types/models";
import { today } from "@/utils/dates";
import { frequencyLabel } from "@/utils/labels";
import { isoDate, optionalText, readAmount } from "@/utils/schemas";
import { AccountCharge } from "./AccountCharge";

export function PayForm({ id, due, onClose }: { id: string; due?: string; onClose: () => void }) {
  const s = useCmd<Subscription>("subscription_get", { id }).data;
  const accounts = useCmd<Account[]>("accounts_list").data;
  return s && accounts ? <Form s={s} due={due} accounts={accounts.filter((a) => a.is_active || a.id === s.account_id)} onClose={onClose} /> : null;
}

function Form({ s, due, accounts, onClose }: { s: Subscription; due?: string; accounts: Account[]; onClose: () => void }) {
  const f = useFormat();
  const run = useRun();
  const now = today();
  const cur = (id: string) => accounts.find((a) => a.id === id)?.currency ?? s.account_currency;
  const schema = useMemo(() => z.object({ due_date: isoDate, paid_date: isoDate, amount: z.string(), account_id: z.string(), account_amount: z.string(), notes: optionalText(2000) }).transform(({ amount, account_amount, ...v }, ctx) => ({
    ...v, subscription_id: s.id, amount_minor: readAmount(f, amount, s.currency, "amount", ctx),
    account_amount_minor: cur(v.account_id) !== s.currency && account_amount.trim() ? readAmount(f, account_amount, cur(v.account_id), "account_amount", ctx) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [f, s, accounts]);
  const next = due ?? s.next_due_date;
  // El vencimiento se fija al abrir: aunque los datos se refresquen, un reenvío apunta al mismo ciclo.
  const form = useForm({ due_date: next, paid_date: next < now ? next : now, amount: f.input(s.price_minor, s.currency), account_id: s.account_id, account_amount: "", notes: "" }, schema, async (out) => {
    await run("subscription_pay", out, `Pago de ${s.name} registrado`);
    onClose();
  });
  const v = form.values;
  const e = form.errors;
  return (
    <Modal title="Registrar pago" onClose={onClose} onSubmit={form.submit} footer={<><Button onClick={onClose}>Cancelar</Button><Button type="submit" variant="primary" busy={form.busy}>Registrar pago</Button></>}>
      <div className="mb-5 flex items-center gap-3">
        <Glyph icon={s.icon} name={s.name} fallback="repeat" color={s.color} size={40} />
        <div><p className="font-semibold">{s.name}</p><p className="text-soft">{f.money(s.price_minor, s.currency)}, {frequencyLabel(s).toLowerCase()}</p></div>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 max-[560px]:grid-cols-1">
        <TextField label="Vencimiento que pagas" type="date" value={v.due_date} max={s.next_due_date} onValue={(x) => form.set("due_date", x)} error={e.due_date} hint={v.due_date < s.next_due_date ? "Pago anterior al próximo vencimiento" : undefined} />
        <TextField label="Fecha de pago" type="date" value={v.paid_date} max={now} onValue={(x) => form.set("paid_date", x)} error={e.paid_date} />
        <AmountField label="Importe" symbol={f.symbol(s.currency)} value={v.amount} onValue={(x) => form.set("amount", x)} error={e.amount} autoFocus />
        <SelectField label="Cuenta" value={v.account_id} onValue={(x) => form.set("account_id", x)} error={e.account_id} options={accounts.map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }))} />
        <AccountCharge amount={v.amount} currency={s.currency} accountCurrency={cur(v.account_id)} date={v.paid_date} value={v.account_amount} onValue={(x) => form.set("account_amount", x)} error={e.account_amount} />
        <TextArea className="col-span-full" label="Notas" value={v.notes} onValue={(x) => form.set("notes", x)} error={e.notes} />
      </div>
      <p className="mt-4 text-[13px] text-soft">Se creará un gasto en la cuenta y la suscripción pasará a su siguiente vencimiento. Finance Desk no realiza cobros reales.</p>
      <FormError>{e.form}</FormError>
    </Modal>
  );
}
