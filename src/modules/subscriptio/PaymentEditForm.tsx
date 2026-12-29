import { useMemo } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/basics";
import { AmountField, FormError, SelectField, TextArea, TextField } from "@/components/ui/fields";
import { Modal } from "@/components/ui/Modal";
import { useForm } from "@/hooks/useForm";
import { useFormat } from "@/hooks/useFormat";
import { useCmd, useRun } from "@/services/queries";
import type { Account, Payment } from "@/types/models";
import { today } from "@/utils/dates";
import { isoDate, optionalText, readAmount } from "@/utils/schemas";
import { AccountCharge } from "./AccountCharge";

export function PaymentEditForm({ payment: p, onClose }: { payment: Payment; onClose: () => void }) {
  const accounts = useCmd<Account[]>("accounts_list").data;
  return accounts ? <Form p={p} accounts={accounts.filter((a) => a.is_active || a.id === p.account_id)} onClose={onClose} /> : null;
}

function Form({ p, accounts, onClose }: { p: Payment; accounts: Account[]; onClose: () => void }) {
  const f = useFormat();
  const run = useRun();
  const cur = (id: string) => accounts.find((a) => a.id === id)?.currency ?? p.currency;
  const schema = useMemo(() => z.object({ paid_date: isoDate, amount: z.string(), account_id: z.string(), account_amount: z.string(), notes: optionalText(2000) }).transform(({ amount, account_amount, ...v }, ctx) => ({
    ...v, id: p.id, amount_minor: readAmount(f, amount, p.currency, "amount", ctx),
    account_amount_minor: cur(v.account_id) !== p.currency && account_amount.trim() ? readAmount(f, account_amount, cur(v.account_id), "account_amount", ctx) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [f, p, accounts]);
  const foreign = p.account_currency && p.account_currency !== p.currency;
  const form = useForm({ paid_date: p.paid_date ?? today(), amount: f.input(p.amount_minor, p.currency), account_id: p.account_id ?? "", account_amount: foreign ? f.input(p.account_amount_minor, p.account_currency!) : "", notes: p.notes ?? "" },
    schema, async (out) => { await run("payment_update", out, "Pago y gasto actualizados"); onClose(); });
  const v = form.values;
  const e = form.errors;
  return (
    <Modal title={`Editar pago de ${p.subscription_name}`} onClose={onClose} onSubmit={form.submit} footer={<><Button onClick={onClose}>Cancelar</Button><Button type="submit" variant="primary" busy={form.busy}>Guardar cambios</Button></>}>
      <p className="mb-4 text-soft">Vencimiento del {f.date(p.due_date)}. Los cambios se aplican también al gasto vinculado.</p>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 max-[560px]:grid-cols-1">
        <AmountField label="Importe" symbol={f.symbol(p.currency)} value={v.amount} onValue={(x) => form.set("amount", x)} error={e.amount} autoFocus />
        <TextField label="Fecha de pago" type="date" value={v.paid_date} max={today()} onValue={(x) => form.set("paid_date", x)} error={e.paid_date} />
        <SelectField className="col-span-full" label="Cuenta" value={v.account_id} onValue={(x) => { form.set("account_id", x); form.set("account_amount", ""); }} error={e.account_id} options={accounts.map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }))} />
        <AccountCharge amount={v.amount} currency={p.currency} accountCurrency={cur(v.account_id)} date={v.paid_date} value={v.account_amount} onValue={(x) => form.set("account_amount", x)} error={e.account_amount} />
        <TextArea className="col-span-full" label="Notas" value={v.notes} onValue={(x) => form.set("notes", x)} error={e.notes} />
      </div>
      <FormError>{e.form}</FormError>
    </Modal>
  );
}
