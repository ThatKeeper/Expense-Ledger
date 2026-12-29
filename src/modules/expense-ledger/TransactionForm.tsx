import { Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { z } from "zod";
import { Button, Empty, Segmented } from "@/components/ui/basics";
import { AmountField, FormError, SelectField, TextArea, TextField } from "@/components/ui/fields";
import { Modal } from "@/components/ui/Modal";
import { useForm } from "@/hooks/useForm";
import { useFormat } from "@/hooks/useFormat";
import { useCategories, useCmd, useCurrencies, useRun, useSettings } from "@/services/queries";
import type { Account, FlowType, Transaction } from "@/types/models";
import { today } from "@/utils/dates";
import { FLOW_LABEL, METHOD_LABEL, options } from "@/utils/labels";
import { isoDate, optionalText, readAmount } from "@/utils/schemas";

export interface TransactionPreset {
  type?: FlowType;
  account_id?: string;
  category_id?: string;
  /** Movimiento existente que se edita. */
  edit?: Transaction;
}

export function TransactionForm({ preset, onClose }: { preset?: TransactionPreset; onClose: () => void }) {
  const accounts = useCmd<Account[]>("accounts_list").data;
  const settings = useSettings().data;
  const navigate = useNavigate();
  if (!accounts || !settings) return null;
  const usable = accounts.filter((a) => a.is_active || a.id === preset?.edit?.account_id || a.id === preset?.edit?.to_account_id);
  if (!usable.length)
    return (
      <Modal title="Nueva transacción" size="sm" onClose={onClose}>
        <Empty icon={Wallet} title="Primero crea una cuenta" action={<Button variant="primary" onClick={() => { onClose(); navigate("/accounts?new=1"); }}>Crear cuenta</Button>}>
          Cada movimiento entra o sale de una cuenta: efectivo, banco, tarjeta o ahorros.
        </Empty>
      </Modal>
    );
  return <Form accounts={usable} defaultAccount={settings.default_account_id} preset={preset ?? {}} onClose={onClose} />;
}

function Form({ accounts, defaultAccount, preset, onClose }: { accounts: Account[]; defaultAccount: string | null; preset: TransactionPreset; onClose: () => void }) {
  const f = useFormat();
  const run = useRun();
  const currencies = useCurrencies();
  const t = preset.edit;
  const has = (id?: string | null) => (accounts.some((a) => a.id === id) ? id! : undefined);
  const firstAccount = t?.account_id ?? has(preset.account_id) ?? has(defaultAccount) ?? accounts[0]!.id;
  const currencyOf = (id: string) => accounts.find((a) => a.id === id)?.currency ?? f.primary;
  const foreign = t?.original_currency ?? null;
  const [another, setAnother] = useState(false);

  const schema = useMemo(
    () =>
      z
        .object({
          type: z.enum(["income", "expense", "transfer"]), amount: z.string(), currency: z.string(), account_amount: z.string(), account_id: z.string().min(1, "Selecciona una cuenta"),
          to_account_id: z.string(), to_amount: z.string(), category_id: z.string(), date: isoDate, description: z.string().trim().max(200, "Máximo 200 caracteres"), payment_method: z.string(), notes: optionalText(2000),
        })
        .transform((v, ctx) => {
          const cur = currencyOf(v.account_id);
          const transfer = v.type === "transfer";
          const charged = transfer ? cur : v.currency || cur;
          const toCur = v.to_account_id ? currencyOf(v.to_account_id) : cur;
          if (transfer && !v.to_account_id) ctx.addIssue({ code: "custom", path: ["to_account_id"], message: "Selecciona la cuenta de destino" });
          if (transfer && v.to_account_id === v.account_id) ctx.addIssue({ code: "custom", path: ["to_account_id"], message: "Elige una cuenta distinta de la de origen" });
          return {
            id: t?.id ?? null, type: v.type, description: v.description, amount_minor: readAmount(f, v.amount, charged, "amount", ctx), currency: charged,
            account_amount_minor: charged !== cur && v.account_amount.trim() ? readAmount(f, v.account_amount, cur, "account_amount", ctx) : null,
            account_id: v.account_id, to_account_id: transfer ? v.to_account_id : null,
            to_amount_minor: transfer && toCur !== cur && v.to_amount.trim() ? readAmount(f, v.to_amount, toCur, "to_amount", ctx) : null,
            category_id: transfer ? null : v.category_id || null, date: v.date, payment_method: v.payment_method || null, notes: v.notes,
          };
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [f, accounts, t],
  );

  const initial = {
    type: (t?.type ?? preset.type ?? "expense") as FlowType, amount: f.input(foreign ? t!.original_amount_minor : t?.amount_minor, foreign ?? currencyOf(firstAccount)), currency: foreign ?? "",
    account_amount: foreign ? f.input(t!.amount_minor, t!.currency) : "", account_id: firstAccount, to_account_id: t?.to_account_id ?? "",
    to_amount: t?.to_amount_minor && t.to_currency !== t.currency ? f.input(t.to_amount_minor, t.to_currency!) : "", category_id: t?.category_id ?? preset.category_id ?? "",
    date: t?.date ?? today(), description: t?.description ?? "", payment_method: t?.payment_method ?? "", notes: t?.notes ?? "",
  };
  const form = useForm(initial, schema, async (out) => {
    await run("transaction_save", out, t ? "Cambios guardados" : `${FLOW_LABEL[out.type]} registrado`.replace("Transferencia registrado", "Transferencia registrada"));
    if (another && !t) form.setValues((v) => ({ ...v, amount: "", account_amount: "", to_amount: "", description: "", notes: "" }));
    else onClose();
  });
  const v = form.values;
  const categories = useCategories(v.type === "income" ? "income" : "expense");
  const cur = currencyOf(v.account_id);
  const transfer = v.type === "transfer";
  const charged = transfer ? cur : v.currency || cur;
  const toCur = v.to_account_id ? currencyOf(v.to_account_id) : cur;
  const [from, to] = transfer ? [cur, toCur] : [charged, cur];
  const minor = f.parse(v.amount, charged);
  const quote = useCmd<{ minor: number | null }>("convert", { minor: minor ?? 0, from, to, date: v.date }, from !== to && !!minor && minor > 0 && !!v.date).data?.minor;
  const rateHint = quote != null && minor ? `Según la tasa registrada: ${f.money(quote, to)}. Déjalo vacío para usarla.` : "Sin tasa registrada: escribe el importe.";
  const accountOptions = accounts.map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }));

  return (
    <Modal title={t ? "Editar movimiento" : "Nueva transacción"} onClose={onClose} onSubmit={form.submit}
      footer={<>
        {!t && <label className="mr-auto flex cursor-pointer items-center gap-2 text-soft"><input type="checkbox" checked={another} onChange={(e) => setAnother(e.target.checked)} className="size-4 accent-[var(--accent)]" /> Registrar otra al guardar</label>}
        <Button onClick={onClose}>Cancelar</Button>
        <Button type="submit" variant="primary" busy={form.busy}>{t ? "Guardar cambios" : `Registrar ${FLOW_LABEL[v.type].toLowerCase()}`}</Button>
      </>}>
      <Segmented label="Tipo de movimiento" className="mb-4 flex w-full" value={v.type} onChange={(x) => { form.set("type", x); form.set("category_id", ""); if (x === "transfer") form.set("currency", ""); }}
        items={[{ value: "expense", label: "Gasto" }, { value: "income", label: "Ingreso" }, { value: "transfer", label: "Transferencia" }]} />
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 max-[560px]:grid-cols-1">
        <AmountField label="Cantidad" symbol={f.symbol(charged)} value={v.amount} onValue={(x) => form.set("amount", x)} error={form.errors.amount} autoFocus />
        <TextField label="Fecha" type="date" value={v.date} onValue={(x) => form.set("date", x)} error={form.errors.date} />
        <SelectField label={transfer ? "Desde la cuenta" : "Cuenta"} value={v.account_id} onValue={(x) => form.set("account_id", x)} options={accountOptions} error={form.errors.account_id} />
        {transfer ? (
          <SelectField label="Hacia la cuenta" value={v.to_account_id} onValue={(x) => form.set("to_account_id", x)} options={accountOptions.filter((a) => a.value !== v.account_id)} empty="Seleccionar" error={form.errors.to_account_id} />
        ) : (
          <SelectField label="Categoría" value={v.category_id} onValue={(x) => form.set("category_id", x)} options={categories.map((c) => ({ value: c.id, label: c.name }))} empty="Sin categoría" error={form.errors.category_id} />
        )}
        {transfer && toCur !== cur && (
          <AmountField className="col-span-full" label={`Importe recibido en ${toCur}`} symbol={f.symbol(toCur)} value={v.to_amount} onValue={(x) => form.set("to_amount", x)} error={form.errors.to_amount} hint={rateHint} />
        )}
        {!transfer && charged !== cur && (
          <AmountField className="col-span-full" label={`Importe en la cuenta (${cur})`} symbol={f.symbol(cur)} value={v.account_amount} onValue={(x) => form.set("account_amount", x)} error={form.errors.account_amount} hint={rateHint} />
        )}
        <TextField className="col-span-full" label="Descripción (opcional)" value={v.description} onValue={(x) => form.set("description", x)} error={form.errors.description} maxLength={200}
          placeholder={transfer ? "Transferencia" : categories.find((c) => c.id === v.category_id)?.name ?? FLOW_LABEL[v.type]} />
      </div>
      <details className="group mt-4" open={!!t && (!!t.notes || !!foreign)}>
        <summary className="text-soft hover:text-ink">Más detalles</summary>
        <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3.5 max-[560px]:grid-cols-1">
          <SelectField label="Método de pago" value={v.payment_method} onValue={(x) => form.set("payment_method", x)} options={options(METHOD_LABEL)} empty="Según la cuenta" />
          {!transfer && <SelectField label="Moneda del cargo" value={v.currency === cur ? "" : v.currency} onValue={(x) => form.set("currency", x)} empty={`La de la cuenta (${cur})`}
            options={currencies.filter((c) => (c.is_active || c.code === v.currency) && c.code !== cur).map((c) => ({ value: c.code, label: `${c.code}, ${c.name}` }))} />}
          <TextArea className="col-span-full" label="Notas" value={v.notes} onValue={(x) => form.set("notes", x)} error={form.errors.notes} />
        </div>
      </details>
      <FormError>{form.errors.form}</FormError>
    </Modal>
  );
}
