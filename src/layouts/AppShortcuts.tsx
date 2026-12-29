import { useCallback, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useDialogs } from "@/app/DialogsContext";
import { usePeriod } from "@/app/PeriodContext";
import { ShortcutsHelp } from "@/app/ShortcutsHelp";
import { useSync } from "@/app/SyncContext";
import { FOCUS_SEARCH, useShortcuts } from "@/app/shortcuts";
import { useAct } from "@/services/queries";
import type { Settings } from "@/types/models";
import { periodOf, shiftPeriod, today } from "@/utils/dates";
import { WITH_PERIOD } from "./Topbar";

const THEMES = ["midnight", "charcoal", "light"] as const;

/** Traduce cada atajo en la acción que ya existe en la interfaz. */
export function AppShortcuts({ settings }: { settings: Settings }) {
  const [help, setHelp] = useState(false);
  const { open } = useDialogs();
  const { period, setPeriod, weekStart } = usePeriod();
  const { status, sync } = useSync();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const act = useAct();
  useShortcuts(useCallback((id: string) => {
    if (id.startsWith("go:")) return void navigate(id.slice(3));
    if (id.startsWith("period-")) {
      if (!WITH_PERIOD.has(pathname)) return;
      if (id === "period-today") setPeriod(periodOf(period.kind === "custom" ? "month" : period.kind, today(), weekStart));
      else setPeriod(shiftPeriod(period, id === "period-next" ? 1 : -1, weekStart));
      return;
    }
    switch (id) {
      case "new": return open({ kind: "transaction" });
      case "new-expense": return open({ kind: "transaction", preset: { type: "expense" } });
      case "new-income": return open({ kind: "transaction", preset: { type: "income" } });
      case "new-transfer": return open({ kind: "transaction", preset: { type: "transfer" } });
      case "new-subscription": return open({ kind: "subscription" });
      case "new-recurring": return void navigate("/transactions?tab=recurring&new=1");
      case "search": return void window.dispatchEvent(new Event(FOCUS_SEARCH));
      case "sync": return void (status?.is_connected ? sync() : navigate("/settings?tab=sync"));
      case "sidebar": return void act("settings_update", { is_sidebar_collapsed: !settings.is_sidebar_collapsed });
      case "theme": return void act("settings_update", { theme: THEMES[(THEMES.indexOf(settings.theme) + 1) % THEMES.length] });
      case "help": return setHelp(true);
    }
  }, [act, navigate, open, pathname, period, setPeriod, settings, status, sync, weekStart]));
  return help ? <ShortcutsHelp onClose={() => setHelp(false)} /> : null;
}
