import { Ban, Ellipsis, Eye, Pencil } from "lucide-react";
import { useDialogs } from "@/app/DialogsContext";
import { Glyph, IconButton } from "@/components/ui/basics";
import { Menu, type MenuItem } from "@/components/ui/Menu";
import { useFormat } from "@/hooks/useFormat";
import type { Payment } from "@/types/models";
import { useSubscriptionActions } from "./actions";
import { PaymentBadge } from "./status";

export function PaymentsTable({ items, withName }: { items: Payment[]; withName?: boolean }) {
  const f = useFormat();
  const { open } = useDialogs();
  const actions = useSubscriptionActions();
  const menu = (p: Payment): MenuItem[] => [
    ...(p.status === "completed" && p.transaction_id ? [
      { label: "Ver gasto", icon: Eye, onSelect: () => open({ kind: "transaction-detail", id: p.transaction_id! }) },
      { label: "Editar pago", icon: Pencil, onSelect: () => open({ kind: "payment", value: p }) },
    ] : []),
    { label: p.status === "skipped" ? "Deshacer omisión" : "Anular pago", icon: Ban, danger: true, onSelect: () => actions.voidPayment(p) },
  ];
  return (
    <div className="overflow-x-auto">
      <table className="data-table min-w-[520px]">
        <thead><tr>{withName && <th>Suscripción</th>}<th>Vencimiento</th><th>Pagado</th><th>Cuenta</th><th>Estado</th><th className="!text-right">Importe</th><th><span className="sr-only">Acciones</span></th></tr></thead>
        <tbody>
          {items.map((p) => (
            <tr key={p.id}>
              {withName && <td><span className="flex items-center gap-3"><Glyph icon={p.icon} name={p.subscription_name} fallback="repeat" color={p.color} size={28} /><button type="button" className="font-medium hover:underline" onClick={() => open({ kind: "subscription-detail", id: p.subscription_id })}>{p.subscription_name}</button></span></td>}
              <td className="num whitespace-nowrap">{f.date(p.due_date)}</td>
              <td className="num whitespace-nowrap text-soft">{f.date(p.paid_date)}</td>
              <td className="text-soft">{p.account_name ?? "–"}</td>
              <td><PaymentBadge status={p.status} />{p.notes && <span className="mt-1 block max-w-60 truncate text-xs text-faint" title={p.notes}>{p.notes}</span>}</td>
              <td className="num text-right whitespace-nowrap">
                <span className={p.status === "completed" ? "font-medium" : "text-faint line-through"}>{f.money(p.amount_minor, p.currency)}</span>
                {p.status === "completed" && p.account_currency !== p.currency && p.account_amount_minor && <span className="block text-xs text-faint">{f.money(p.account_amount_minor, p.account_currency!)}</span>}
              </td>
              <td className="w-10 !px-1">{p.status !== "voided" && <Menu trigger={(t) => <IconButton icon={Ellipsis} label={`Acciones del pago del ${f.date(p.due_date)}`} {...t} />} items={menu(p)} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
