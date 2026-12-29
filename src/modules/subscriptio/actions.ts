import { useDialogs } from "@/app/DialogsContext";
import { useConfirm } from "@/components/ui/Modal";
import { useFormat } from "@/hooks/useFormat";
import { useAct, useRun } from "@/services/queries";
import type { Payment, Subscription } from "@/types/models";

export function useSubscriptionActions() {
  const { open, close } = useDialogs();
  const confirm = useConfirm();
  const run = useRun();
  const act = useAct();
  const f = useFormat();
  return {
    pay: (s: { id: string }, due?: string) => open({ kind: "pay", id: s.id, due }),
    pause: (s: Subscription) => act("subscription_pause", { id: s.id }, `${s.name} en pausa`),
    resume: (s: Subscription) => act("subscription_resume", { id: s.id }, `${s.name} reactivada`),
    visit: (s: Subscription) => act("open_subscription_url", { id: s.id }),
    skip: (s: Subscription) => confirm({
      title: "Omitir vencimiento", body: `El vencimiento del ${f.date(s.next_due_date)} de «${s.name}» quedará como omitido, sin generar un gasto, y la suscripción avanzará al siguiente.`,
      confirm: "Omitir vencimiento", action: () => run("subscription_skip", { id: s.id, date: s.next_due_date }, "Vencimiento omitido"),
    }),
    cancel: (s: Subscription) => confirm({
      title: "Cancelar suscripción", body: `«${s.name}» dejará de contar en los costes y el calendario. Su historial de pagos y sus gastos se conservan. Esto no cancela el servicio con el proveedor.`,
      confirm: "Cancelar suscripción", danger: true, action: () => run("subscription_cancel", { id: s.id }, `${s.name} cancelada`),
    }),
    remove: (s: Subscription) => confirm({
      title: "Eliminar suscripción", body: `Se eliminará «${s.name}». No tiene pagos registrados.`, confirm: "Eliminar", danger: true,
      action: async () => { await run("subscription_delete", { id: s.id }, "Suscripción eliminada"); close(); },
    }),
    voidPayment: (p: Payment) => confirm({
      title: p.status === "skipped" ? "Deshacer omisión" : "Anular pago",
      body: p.status === "skipped" ? `El vencimiento del ${f.date(p.due_date)} volverá a quedar pendiente.` : `Se retirará del libro el gasto de ${f.money(p.amount_minor, p.currency)} y el vencimiento del ${f.date(p.due_date)} podrá pagarse de nuevo. El registro anulado se conserva.`,
      confirm: p.status === "skipped" ? "Deshacer omisión" : "Anular pago", danger: true, action: () => run("payment_void", { id: p.id }, p.status === "skipped" ? "Omisión deshecha" : "Pago anulado"),
    }),
  };
}
