import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ChevronDown, CloudAlert, CloudCheck, Keyboard, Plus, RefreshCw, Repeat, Settings } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useDialogs } from "@/app/DialogsContext";
import { ShortcutsHelp } from "@/app/ShortcutsHelp";
import { useSync } from "@/app/SyncContext";
import { hint } from "@/app/shortcuts";
import { Button, IconButton } from "@/components/ui/basics";
import { Menu } from "@/components/ui/Menu";
import { GlobalSearch } from "./GlobalSearch";
import { NotificationCenter } from "./NotificationCenter";
import { PeriodPicker } from "./PeriodPicker";

/** El selector solo aparece donde el periodo cambia lo que se ve. */
export const WITH_PERIOD = new Set(["/", "/transactions", "/budgets", "/subscriptions", "/reports"]);

export function Topbar({ path }: { path: string }) {
  const { open } = useDialogs();
  const navigate = useNavigate();
  const [help, setHelp] = useState(false);
  return (
    <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-6 py-2 max-[900px]:px-4">
      {WITH_PERIOD.has(path) && <PeriodPicker />}
      <GlobalSearch />
      <div className="flex items-center gap-1.5">
        <div className="flex">
          <Button variant="primary" icon={Plus} className="rounded-r-none" title="Nueva transacción (Ctrl+N)" onClick={() => open({ kind: "transaction" })}>Nueva transacción</Button>
          <Menu trigger={(p) => <Button variant="primary" aria-label="Más opciones para crear" className="rounded-l-none border-l border-white/25 !px-2" {...p}><ChevronDown size={16} aria-hidden /></Button>}
            items={[
              { label: "Nuevo gasto", hint: hint("new-expense"), icon: ArrowUpRight, onSelect: () => open({ kind: "transaction", preset: { type: "expense" } }) },
              { label: "Nuevo ingreso", hint: hint("new-income"), icon: ArrowDownLeft, onSelect: () => open({ kind: "transaction", preset: { type: "income" } }) },
              { label: "Nueva transferencia", hint: hint("new-transfer"), icon: ArrowLeftRight, onSelect: () => open({ kind: "transaction", preset: { type: "transfer" } }) },
              { label: "Nueva suscripción", hint: hint("new-subscription"), icon: Repeat, onSelect: () => open({ kind: "subscription" }) },
            ]} />
        </div>
        <SyncButton />
        <NotificationCenter />
        <IconButton icon={Keyboard} label="Atajos de teclado" title={`Atajos de teclado (${hint("help")})`} size={18} className="size-9 max-[900px]:hidden" onClick={() => setHelp(true)} />
        <IconButton icon={Settings} label="Abrir configuración" size={18} className="size-9" onClick={() => navigate("/settings")} />
      </div>
      {help && <ShortcutsHelp onClose={() => setHelp(false)} />}
    </header>
  );
}

/** Estado de la sincronización; solo aparece cuando hay un repositorio conectado. */
function SyncButton() {
  const { status, busy, sync } = useSync();
  const navigate = useNavigate();
  if (!status?.is_connected) return null;
  const failed = !!status.last_error;
  const label = busy ? "Sincronizando" : failed ? `Sin sincronizar: ${status.last_error}` : `Sincronizar ahora (${hint("sync")})`;
  return <IconButton icon={busy ? RefreshCw : failed ? CloudAlert : CloudCheck} label={label} disabled={busy} size={18} className={`size-9 ${busy ? "[&>svg]:animate-spin" : failed ? "!text-warn" : ""}`} onClick={() => (failed ? navigate("/settings?tab=sync") : void sync())} />;
}
