import { useDialogs } from "@/app/DialogsContext";
import { useConfirm } from "@/components/ui/Modal";
import { useAct, useRun } from "@/services/queries";
import type { Transaction } from "@/types/models";
import { today } from "@/utils/dates";

/** Acciones sobre un movimiento, compartidas por la tabla y el detalle. */
export function useTransactionActions() {
  const dialogs = useDialogs();
  const confirm = useConfirm();
  const run = useRun();
  const act = useAct();
  return {
    edit(t: Transaction) {
      // Los gastos de suscripciones se editan en su pago, para que ambos registros coincidan.
      if (t.source === "subscription" && t.subscription_id) dialogs.open({ kind: "subscription-detail", id: t.subscription_id });
      else dialogs.open({ kind: "transaction", preset: { edit: t } });
    },
    duplicate: (t: Transaction) => act("transaction_duplicate", { id: t.id, date: today() }, "Movimiento duplicado con fecha de hoy"),
    remove(t: Transaction, done?: () => void) {
      const linked = t.source === "subscription";
      confirm({
        title: linked ? "Anular pago de suscripción" : "Eliminar movimiento",
        body: linked
          ? `«${t.description}» procede de una suscripción. Se anulará el pago y su vencimiento volverá a quedar pendiente. El pago anulado permanece en el historial.`
          : `«${t.description}» dejará de afectar a los saldos. Podrás recuperarlo desde la papelera en Settings.`,
        confirm: linked ? "Anular pago" : "Eliminar", danger: true,
        action: async () => {
          await run("transaction_delete", { id: t.id }, linked ? "Pago anulado" : "Movimiento enviado a la papelera");
          done?.();
        },
      });
    },
  };
}
