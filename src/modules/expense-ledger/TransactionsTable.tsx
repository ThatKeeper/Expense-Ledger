import { Copy, Ellipsis, Eye, Pencil, Repeat, RotateCw, Trash2 } from "lucide-react";
import { useDialogs } from "@/app/DialogsContext";
import { Badge, Glyph, IconButton } from "@/components/ui/basics";
import { Menu } from "@/components/ui/Menu";
import { FlowAmount } from "@/components/ui/Money";
import { SortHead, type Sort } from "@/components/ui/Table";
import { useFormat } from "@/hooks/useFormat";
import type { Transaction } from "@/types/models";
import { today } from "@/utils/dates";
import { useTransactionActions } from "./actions";

export type TxSort = "date" | "description" | "category" | "account" | "amount";

export function TransactionsTable({ items, sort, onSort }: { items: Transaction[]; sort?: Sort<TxSort>; onSort?: (s: Sort<TxSort>) => void }) {
  const f = useFormat();
  const actions = useTransactionActions();
  const { open } = useDialogs();
  const now = today();
  const s = sort ?? { key: "date" as const, desc: true };
  const head = (k: TxSort, label: string, right = false) =>
    onSort ? <SortHead k={k} sort={s} onSort={onSort} right={right}>{label}</SortHead> : <th className={right ? "!text-right" : ""}>{label}</th>;
  return (
    <div className="overflow-x-auto">
      <table className="data-table min-w-[640px]">
        <thead><tr>{head("date", "Fecha")}{head("description", "Descripción")}{head("category", "Categoría")}{head("account", "Cuenta")}{head("amount", "Importe", true)}<th><span className="sr-only">Acciones</span></th></tr></thead>
        <tbody>
          {items.map((t) => (
            <tr key={t.id} className="row-hover cursor-pointer" onClick={() => open({ kind: "transaction-detail", id: t.id })}>
              <td className="num whitespace-nowrap text-soft">{f.date(t.date)}{t.date > now && <span className="ml-2"><Badge>Programado</Badge></span>}</td>
              <td className="max-w-[320px]">
                <span className="flex items-center gap-3"><Glyph icon="auto" name={t.subscription_name ?? t.description} fallback={t.category_icon ?? (t.type === "transfer" ? "wallet" : null)} color={t.category_color} size={30} /><span className="min-w-0">
                <button type="button" className="block max-w-full truncate text-left font-medium" onClick={(e) => { e.stopPropagation(); open({ kind: "transaction-detail", id: t.id }); }}>{t.description}</button>
                {t.source === "subscription" && <Badge tone="info" icon={Repeat}>Suscripción</Badge>}
                {t.source === "recurring" && <Badge icon={RotateCw}>Recurrente</Badge>}
                </span></span>
              </td>
              <td>{t.type === "transfer" ? <span className="text-soft">Transferencia</span> : (
                <span className="flex items-center gap-2 whitespace-nowrap"><span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: t.category_color ?? "var(--faint)" }} aria-hidden />{t.category_name ?? <span className="text-soft">Sin categoría</span>}</span>
              )}</td>
              <td className="text-soft">{t.account_name}{t.to_account_name && <> a {t.to_account_name}</>}</td>
              <td className="text-right">
                <FlowAmount type={t.type} minor={t.amount_minor} currency={t.currency} converted={t.converted_minor} />
                {t.original_currency && <span className="num block text-xs text-faint">{f.money(t.original_amount_minor!, t.original_currency)}</span>}
              </td>
              <td className="w-10 !px-1">
                <Menu trigger={(p) => <IconButton icon={Ellipsis} label={`Acciones de ${t.description}`} {...p} />} items={[
                  { label: "Ver detalle", icon: Eye, onSelect: () => open({ kind: "transaction-detail", id: t.id }) },
                  { label: t.source === "subscription" ? "Editar pago" : "Editar", icon: Pencil, onSelect: () => actions.edit(t) },
                  { label: "Duplicar", icon: Copy, onSelect: () => void actions.duplicate(t) },
                  { label: t.source === "subscription" ? "Anular pago" : "Eliminar", icon: Trash2, danger: true, onSelect: () => actions.remove(t) },
                ]} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
