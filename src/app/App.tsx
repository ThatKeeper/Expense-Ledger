import { lazy, Suspense, useEffect, useRef } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { Button, Loading } from "@/components/ui/basics";
import { useToast } from "@/components/ui/Toast";
import { AppLayout } from "@/layouts/AppLayout";
import { api, toApiError } from "@/services/api";
import { useRun, useSettings } from "@/services/queries";
import { plural } from "@/utils/labels";
import { DialogsProvider } from "./DialogsContext";
import { SyncProvider } from "./SyncContext";
import { PeriodProvider } from "./PeriodContext";

const OverviewPage = lazy(() => import("@/modules/overview/OverviewPage"));
const TransactionsPage = lazy(() => import("@/modules/expense-ledger/TransactionsPage"));
const AccountsPage = lazy(() => import("@/modules/accounts/AccountsPage"));
const BudgetsPage = lazy(() => import("@/modules/budgets/BudgetsPage"));
const SavingsPage = lazy(() => import("@/modules/savings/SavingsPage"));
const SubscriptionsPage = lazy(() => import("@/modules/subscriptio/SubscriptionsPage"));
const CalendarPage = lazy(() => import("@/modules/calendar/CalendarPage"));
const ReportsPage = lazy(() => import("@/modules/reports/ReportsPage"));
const SettingsPage = lazy(() => import("@/modules/settings/SettingsPage"));

/** Tareas periódicas: registrar recurrentes automáticos y mostrar avisos de escritorio. */
function useBackgroundTasks(ready: boolean) {
  const run = useRun();
  const toast = useToast();
  const started = useRef(false);
  useEffect(() => {
    if (!ready) return;
    const tick = async () => {
      try {
        const r = await run<{ posted: number; failed: { description: string; message: string }[] }>("recurring_run_due");
        if (r.posted) toast.show(`${plural(r.posted, "movimiento recurrente registrado", "movimientos recurrentes registrados")} automáticamente`);
        for (const f of r.failed) toast.error(`No se registró «${f.description}». ${f.message}`);
        await api("deliver_notifications");
      } catch (e) {
        console.error("Tareas periódicas:", toApiError(e).message);
      }
    };
    if (!started.current) {
      started.current = true;
      void tick();
    }
    const t = setInterval(() => void tick(), 30 * 60_000);
    return () => clearInterval(t);
  }, [ready, run, toast]);
}

export function App() {
  const settings = useSettings();
  const s = settings.data;
  useBackgroundTasks(!!s);
  useEffect(() => {
    if (!s) return;
    const root = document.documentElement;
    root.dataset.motion = s.is_animated ? "on" : "off";
    if (root.dataset.theme !== s.theme) {
      // Los colores se funden solo durante el cambio, no en cada interacción.
      root.classList.add("theme-fade");
      setTimeout(() => root.classList.remove("theme-fade"), 350);
    }
    root.dataset.theme = s.theme;
    document.documentElement.dataset.compact = String(s.is_compact);
  }, [s]);

  if (!s) {
    if (!settings.error) return <Loading label="Abriendo tus datos" />;
    return (
      <main role="alert" className="mx-auto flex h-full max-w-lg flex-col items-start justify-center gap-3 p-8">
        <h1 className="text-xl font-semibold">Finance Desk no pudo abrir tus datos</h1>
        <p className="selectable text-soft">{settings.error.message}</p>
        <p className="text-soft">Tus archivos no se han modificado.</p>
        <Button variant="primary" onClick={() => void settings.refetch()}>Reintentar</Button>
      </main>
    );
  }
  return (
    <HashRouter>
      <PeriodProvider settings={s}>
        <DialogsProvider>
          <SyncProvider>
          <AppLayout settings={s}>
            <Suspense fallback={<Loading />}>
              <Routes>
                <Route path="/" element={<OverviewPage />} />
                <Route path="/transactions" element={<TransactionsPage />} />
                <Route path="/accounts" element={<AccountsPage />} />
                <Route path="/budgets" element={<BudgetsPage />} />
                <Route path="/savings" element={<SavingsPage />} />
                <Route path="/subscriptions" element={<SubscriptionsPage />} />
                <Route path="/calendar" element={<CalendarPage />} />
                <Route path="/reports" element={<ReportsPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </AppLayout>
          </SyncProvider>
        </DialogsProvider>
      </PeriodProvider>
    </HashRouter>
  );
}
