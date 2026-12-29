import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import type { Settings } from "@/types/models";
import { periodOf, today, type Period } from "@/utils/dates";

const Ctx = createContext<{ period: Period; setPeriod: (p: Period) => void; weekStart: "monday" | "sunday" } | null>(null);

/** Periodo compartido por Overview, Transactions, Budgets, Subscriptions y Reports. */
export function PeriodProvider({ settings, children }: { settings: Settings; children: ReactNode }) {
  const [period, setPeriod] = useState(() => periodOf(settings.default_period, today(), settings.week_start));
  const value = useMemo(() => ({ period, setPeriod, weekStart: settings.week_start }), [period, settings.week_start]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function usePeriod() {
  const v = useContext(Ctx);
  if (!v) throw new Error("PeriodProvider ausente");
  return v;
}
