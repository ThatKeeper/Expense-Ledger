import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { TransactionDetail } from "@/modules/expense-ledger/TransactionDetail";
import { TransactionForm, type TransactionPreset } from "@/modules/expense-ledger/TransactionForm";
import { PaymentEditForm } from "@/modules/subscriptio/PaymentEditForm";
import { PayForm } from "@/modules/subscriptio/PayForm";
import { SubscriptionDetail } from "@/modules/subscriptio/SubscriptionDetail";
import { SubscriptionForm } from "@/modules/subscriptio/SubscriptionForm";
import type { Payment, Subscription } from "@/types/models";

type Open =
  | { kind: "transaction"; preset?: TransactionPreset }
  | { kind: "transaction-detail"; id: string }
  | { kind: "subscription"; value?: Subscription }
  | { kind: "subscription-detail"; id: string }
  | { kind: "pay"; id: string; due?: string }
  | { kind: "payment"; value: Payment };

const Ctx = createContext<{ open: (d: Open) => void; close: () => void } | null>(null);

/**
 * Diálogos accesibles desde cualquier pantalla. Es el punto donde se conectan los dos
 * módulos en la interfaz: ninguno importa los componentes del otro.
 */
export function DialogsProvider({ children }: { children: ReactNode }) {
  const [d, setD] = useState<Open | null>(null);
  const value = useMemo(() => ({ open: setD, close: () => setD(null) }), []);
  const close = value.close;
  return (
    <Ctx.Provider value={value}>
      {children}
      {d?.kind === "transaction" && <TransactionForm preset={d.preset} onClose={close} />}
      {d?.kind === "transaction-detail" && <TransactionDetail key={d.id} id={d.id} onClose={close} />}
      {d?.kind === "subscription" && <SubscriptionForm value={d.value} onClose={close} />}
      {d?.kind === "subscription-detail" && <SubscriptionDetail key={d.id} id={d.id} onClose={close} />}
      {d?.kind === "pay" && <PayForm id={d.id} due={d.due} onClose={close} />}
      {d?.kind === "payment" && <PaymentEditForm payment={d.value} onClose={close} />}
    </Ctx.Provider>
  );
}
export function useDialogs() {
  const v = useContext(Ctx);
  if (!v) throw new Error("DialogsProvider ausente");
  return v;
}
