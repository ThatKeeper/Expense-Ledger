import { Ban, Check, ExternalLink, Pause, Pencil, Play, ReceiptText, SkipForward, Trash2 } from "lucide-react";
import { useDialogs } from "@/app/DialogsContext";
import { Button, Empty, Glyph, Query } from "@/components/ui/basics";
import { Modal } from "@/components/ui/Modal";
import { useFormat } from "@/hooks/useFormat";
import { useCmd } from "@/services/queries";
import type { Subscription } from "@/types/models";
import { relativeDay } from "@/utils/dates";
import { frequencyLabel, plural } from "@/utils/labels";
import { useSubscriptionActions } from "./actions";
import { PaymentsTable } from "./PaymentsTable";
import { StatusBadge } from "./status";

export function SubscriptionDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useCmd<Subscription>("subscription_get", { id });
  const f = useFormat();
  const a = useSubscriptionActions();
  const { open } = useDialogs();
  const s = q.data;
  return (
    <Modal size="lg" title={s?.name ?? "Suscripción"} onClose={onClose}
      footer={s && <>
        <div className="mr-auto flex flex-wrap gap-1">
          {s.status === "active" && <Button variant="ghost" icon={Pause} onClick={() => void a.pause(s)}>Pausar</Button>}
          {s.status !== "active" && <Button variant="ghost" icon={Play} onClick={() => void a.resume(s)}>Reactivar</Button>}
          {s.status !== "cancelled" && <Button variant="ghost" icon={Ban} onClick={() => a.cancel(s)}>Cancelar suscripción</Button>}
          {s.payment_count === 0 && <Button variant="ghost" icon={Trash2} onClick={() => a.remove(s)}>Eliminar</Button>}
        </div>
        <Button icon={Pencil} onClick={() => open({ kind: "subscription", value: s })}>Editar</Button>
        {s.status === "active" && <Button icon={SkipForward} onClick={() => a.skip(s)}>Omitir</Button>}
        <Button variant="primary" icon={Check} onClick={() => a.pay(s)}>Registrar pago</Button>
      </>}>
      <Query q={q}>{(s) => (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <Glyph icon={s.icon} name={s.name} fallback="repeat" color={s.color} size={44} />
            <div className="min-w-0 flex-1">
              <p className="num text-lg font-semibold">{f.money(s.price_minor, s.currency)} <span className="text-sm font-normal text-soft">{frequencyLabel(s).toLowerCase()}</span></p>
              <p className="flex flex-wrap items-center gap-2 text-soft"><StatusBadge status={s.effective_status} />{s.provider}</p>
            </div>
            {s.url && <Button small icon={ExternalLink} onClick={() => void a.visit(s)}>Abrir web</Button>}
          </div>
          <dl className="mb-6 grid grid-cols-3 gap-x-6 gap-y-4 max-[640px]:grid-cols-2">
            {([
              ["Próximo cobro", s.status === "cancelled" ? "Sin cobros" : <>{f.date(s.next_due_date)}<span className="block text-[13px] text-soft">{s.pending_cycles > 1 ? plural(s.pending_cycles, "vencimiento sin pagar", "vencimientos sin pagar") : relativeDay(s.next_due_date)}</span></>],
              ["Coste mensual", <>{f.money(s.monthly_minor, s.currency)}{s.currency !== f.primary && s.monthly_converted_minor != null && <span className="block text-[13px] text-faint">≈ {f.money(s.monthly_converted_minor)}</span>}</>],
              ["Coste anual", <>{f.money(s.annual_minor, s.currency)}{s.currency !== f.primary && s.annual_converted_minor != null && <span className="block text-[13px] text-faint">≈ {f.money(s.annual_converted_minor)}</span>}</>],
              ["Cuenta de pago", s.account_name], ["Categoría", s.category_name ?? "Sin categoría"], ["Contratada", f.date(s.start_date)],
            ] as const).map(([k, v]) => <div key={k}><dt className="text-[13px] text-soft">{k}</dt><dd className="num font-medium">{v}</dd></div>)}
          </dl>
          {(s.description || s.notes) && <p className="selectable mb-6 max-w-[70ch] whitespace-pre-line text-soft">{[s.description, s.notes].filter(Boolean).join("\n")}</p>}
          <h3 className="mb-1 font-semibold">Historial de pagos</h3>
          {s.payments?.length ? <div className="-mx-3"><PaymentsTable items={s.payments} /></div> : <Empty icon={ReceiptText} title="Todavía no hay pagos registrados" />}
        </>
      )}</Query>
    </Modal>
  );
}
