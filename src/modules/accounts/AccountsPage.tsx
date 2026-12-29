import { Ellipsis, List, Pencil, Plus, Power, Trash2, Wallet } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { sectionName } from "@/app/sections";
import { Badge, Button, Empty, Glyph, IconButton, PageHeader, Panel, Query, cx } from "@/components/ui/basics";
import { AmountField, FormError, LookPicker, SelectField, TextField } from "@/components/ui/fields";
import { Menu } from "@/components/ui/Menu";
import { Modal, useConfirm } from "@/components/ui/Modal";
import { useForm } from "@/hooks/useForm";
import { useFormat } from "@/hooks/useFormat";
import { useAct, useCmd, useCurrencies, useRun, useSettings } from "@/services/queries";
import type { Account } from "@/types/models";
import { ACCOUNT_TYPE_LABEL, options, plural } from "@/utils/labels";
import { optionalText, readAmount, requiredText } from "@/utils/schemas";

export default function AccountsPage() {
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState<{ value?: Account } | null>(null);
  const lang = useSettings().data?.section_names;
  const q = useCmd<Account[]>("accounts_list");
  useEffect(() => {
    if (params.has("new")) {
      setForm({});
      setParams({}, { replace: true });
    }
  }, [params, setParams]);
  const add = <Button variant="primary" icon={Plus} onClick={() => setForm({})}>Nueva cuenta</Button>;
  return (
    <>
      <PageHeader title={sectionName("/accounts", lang)} description="Cada saldo se calcula en la moneda de su cuenta a partir del saldo inicial y sus movimientos.">{!!q.data?.length && add}</PageHeader>
      <Query q={q}>{(list) => {
        if (!list.length) return <Panel><Empty icon={Wallet} title="Aún no tienes cuentas" action={add}>Crea una por cada lugar donde guardas dinero: efectivo, banco, tarjeta o ahorros.</Empty></Panel>;
        const groups = [...new Set(list.map((a) => a.currency))].map((c) => ({ currency: c, items: list.filter((a) => a.currency === c) }));
        return <div className="space-y-5">{groups.map((g) => <Group key={g.currency} {...g} onEdit={(value) => setForm({ value })} />)}</div>;
      }}</Query>
      {form && <AccountForm a={form.value} onClose={() => setForm(null)} />}
    </>
  );
}

function Group({ currency, items, onEdit }: { currency: string; items: Account[]; onEdit: (a: Account) => void }) {
  const f = useFormat();
  const act = useAct();
  const run = useRun();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const total = items.filter((a) => a.is_active).reduce((s, a) => s + a.balance_minor, 0);
  const name = useCurrencies().find((c) => c.code === currency)?.name ?? currency;
  return (
    <Panel title={name} action={<span className="num font-semibold">{f.money(total, currency)}</span>} flush>
      <ul className="mt-1 divide-y divide-line/60 border-t border-line">
        {items.map((a) => (
          <li key={a.id} className={cx("flex items-center gap-3 px-4 py-3", !a.is_active && "opacity-60")}>
            <Glyph icon={a.icon} color={a.color} size={36} />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 font-medium"><span className="truncate">{a.name}</span>{!a.is_active && <Badge>Inactiva</Badge>}</p>
              <p className="text-[13px] text-soft">{a.custom_type ?? ACCOUNT_TYPE_LABEL[a.type]}, {plural(a.transaction_count, "movimiento", "movimientos")}</p>
            </div>
            <div className="num text-right">
              <p className={cx("text-base font-semibold", a.balance_minor < 0 && "text-neg")}>{f.money(a.balance_minor, currency)}</p>
              <p className="text-[13px] text-soft">{a.scheduled_minor !== 0 ? `${f.money(a.scheduled_minor, currency, { sign: true })} programado` : currency !== f.primary && a.converted_minor != null ? `≈ ${f.money(a.converted_minor)}` : `Inicial ${f.money(a.initial_balance_minor, currency)}`}</p>
            </div>
            <Menu trigger={(p) => <IconButton icon={Ellipsis} label={`Acciones de ${a.name}`} {...p} />} items={[
              { label: "Ver movimientos", icon: List, onSelect: () => navigate(`/transactions?account=${a.id}`) },
              { label: "Editar", icon: Pencil, onSelect: () => onEdit(a) },
              { label: a.is_active ? "Desactivar" : "Activar", icon: Power, onSelect: () => a.is_active
                ? confirm({ title: "Desactivar cuenta", body: `«${a.name}» dejará de aparecer en los formularios y su saldo no contará en el balance total. Conserva su historial y podrás activarla de nuevo.`, confirm: "Desactivar", action: () => run("account_set_active", { id: a.id, value: false }, "Cuenta desactivada") })
                : void act("account_set_active", { id: a.id, value: true }, "Cuenta activada") },
              { label: "Eliminar", icon: Trash2, danger: true, onSelect: () => confirm({ title: "Eliminar cuenta", body: `Se eliminará «${a.name}». Solo es posible si no tiene historial.`, confirm: "Eliminar", danger: true, action: () => run("account_delete", { id: a.id }, "Cuenta eliminada") }) },
            ]} />
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const DEFAULT_ICON: Record<string, string> = { cash: "banknote", bank: "landmark", card: "credit-card", savings: "piggy-bank", other: "wallet" };

function AccountForm({ a, onClose }: { a?: Account; onClose: () => void }) {
  const f = useFormat();
  const run = useRun();
  const currencies = useCurrencies();
  const locked = !!a && a.transaction_count > 0;
  const schema = useMemo(() => z.object({ name: requiredText("Nombre", 80), type: z.string(), custom_type: optionalText(40), currency: z.string(), initial: z.string(), color: z.string(), icon: z.string() })
    .transform(({ initial, ...v }, ctx) => ({ ...v, id: a?.id ?? null, initial_balance_minor: initial.trim() ? readAmount(f, initial, v.currency, "initial", ctx, true) : 0 })), [f, a]);
  const cur = a?.currency ?? f.primary;
  const form = useForm({ name: a?.name ?? "", type: (a?.type ?? "bank") as string, custom_type: a?.custom_type ?? "", currency: cur, initial: a ? f.input(a.initial_balance_minor, cur) : "", color: a?.color ?? "#338ced", icon: a?.icon ?? "landmark" },
    schema, async (out) => { await run("account_save", out, a ? "Cambios guardados" : "Cuenta creada"); onClose(); });
  const v = form.values;
  const e = form.errors;
  return (
    <Modal title={a ? "Editar cuenta" : "Nueva cuenta"} onClose={onClose} onSubmit={form.submit} footer={<><Button onClick={onClose}>Cancelar</Button><Button type="submit" variant="primary" busy={form.busy}>{a ? "Guardar cambios" : "Crear cuenta"}</Button></>}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 max-[560px]:grid-cols-1">
        <TextField className="col-span-full" label="Nombre" value={v.name} onValue={(x) => form.set("name", x)} error={e.name} placeholder="Cuenta de nómina" autoFocus />
        <SelectField label="Tipo" value={v.type} onValue={(x) => { if (v.icon === DEFAULT_ICON[v.type]) form.set("icon", DEFAULT_ICON[x]!); form.set("type", x); }} options={options(ACCOUNT_TYPE_LABEL)} />
        <SelectField label="Moneda" value={v.currency} onValue={(x) => form.set("currency", x)} disabled={locked} error={e.currency} hint={locked ? "No cambia si ya hay movimientos" : undefined} options={currencies.filter((c) => c.is_active || c.code === v.currency).map((c) => ({ value: c.code, label: `${c.code}, ${c.name}` }))} />
        {v.type === "other" && <TextField className="col-span-full" label="Nombre del tipo (opcional)" value={v.custom_type} onValue={(x) => form.set("custom_type", x)} error={e.custom_type} placeholder="Monedero electrónico" />}
        <AmountField className="col-span-full" label="Saldo inicial" symbol={f.symbol(v.currency)} value={v.initial} onValue={(x) => form.set("initial", x)} error={e.initial ?? e.initial_balance_minor} hint="El dinero que tiene hoy. Usa un importe negativo si es una deuda de tarjeta." />
        <LookPicker color={v.color} icon={v.icon} onColor={(x) => form.set("color", x)} onIcon={(x) => form.set("icon", x)} />
      </div>
      <FormError>{e.form}</FormError>
    </Modal>
  );
}
