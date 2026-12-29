import { Copy, Pencil, Repeat, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { useDialogs } from "@/app/DialogsContext";
import { Badge, Button, Glyph, Query } from "@/components/ui/basics";
import { FlowAmount } from "@/components/ui/Money";
import { Modal } from "@/components/ui/Modal";
import { useFormat } from "@/hooks/useFormat";
import { useCmd } from "@/services/queries";
import type { Transaction } from "@/types/models";
import { FLOW_LABEL, METHOD_LABEL, SOURCE_LABEL } from "@/utils/labels";
import { useTransactionActions } from "./actions";

export function Details({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
      {rows.filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => (
        <div key={k} className="contents"><dt className="text-soft">{k}</dt><dd className="selectable min-w-0 break-words whitespace-pre-line">{v}</dd></div>
      ))}
    </dl>
  );
}

export function TransactionDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useCmd<Transaction>("transaction_get", { id });
  const f = useFormat();
  const actions = useTransactionActions();
  const { open } = useDialogs();
  const t = q.data;
  const linked = t?.source === "subscription";
  return (
    <Modal title="Detalle del movimiento" onClose={onClose}
      footer={t && !t.deleted_at && <>
        <Button variant="ghost" icon={Trash2} className="mr-auto" onClick={() => actions.remove(t, onClose)}>{linked ? "Anular pago" : "Eliminar"}</Button>
        <Button icon={Copy} onClick={() => void actions.duplicate(t).then((ok) => ok && onClose())}>Duplicar</Button>
        {linked ? <Button variant="primary" icon={Repeat} onClick={() => open({ kind: "subscription-detail", id: t.subscription_id! })}>Ver suscripción</Button>
          : <Button variant="primary" icon={Pencil} onClick={() => actions.edit(t)}>Editar</Button>}
      </>}>
      <Query q={q}>{(t) => (
        <>
          <div className="mb-5 flex items-center gap-3">
            <Glyph icon="auto" name={t.subscription_name ?? t.description} fallback={t.category_icon ?? (t.type === "transfer" ? "wallet" : "circle")} color={t.category_color ?? "#7c8aa0"} size={42} />
            <div className="min-w-0 flex-1">
              <p className="selectable text-base font-semibold break-words">{t.description}</p>
              <p className="flex flex-wrap items-center gap-2 text-soft">{FLOW_LABEL[t.type]} {t.source !== "manual" && <Badge tone="info" icon={linked ? Repeat : undefined}>{SOURCE_LABEL[t.source]}</Badge>} {t.deleted_at && <Badge tone="neg">En la papelera</Badge>}</p>
            </div>
            <FlowAmount type={t.type} minor={t.amount_minor} currency={t.currency} converted={t.converted_minor} className="text-lg" />
          </div>
          <Details rows={[
            ["Fecha", f.date(t.date)],
            [t.type === "transfer" ? "Desde" : "Cuenta", t.account_name],
            ["Hacia", t.to_account_name && `${t.to_account_name}${t.to_currency !== t.currency ? ` (recibió ${f.money(t.to_amount_minor!, t.to_currency!)})` : ""}`],
            ["Categoría", t.type === "transfer" ? null : t.category_name ?? "Sin categoría"],
            ["Importe original", t.original_currency && f.money(t.original_amount_minor!, t.original_currency)],
            ["Método de pago", METHOD_LABEL[t.payment_method]],
            ["Suscripción", t.subscription_name],
            ["Vencimiento", t.payment_due_date && f.date(t.payment_due_date)],
            ["Notas", t.notes],
            ["Creado", `${f.date(t.created_at)} ${new Date(t.created_at).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}`],
            ["Identificador", <span className="text-[13px] text-soft">{t.id}</span>],
          ]} />
        </>
      )}</Query>
    </Modal>
  );
}
