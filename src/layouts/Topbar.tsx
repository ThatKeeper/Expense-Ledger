import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ChevronDown, Plus, Repeat, Settings } from "lucide-react";
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useDialogs } from "@/app/DialogsContext";
import { Button, IconButton } from "@/components/ui/basics";
import { Menu } from "@/components/ui/Menu";
import { GlobalSearch } from "./GlobalSearch";
import { NotificationCenter } from "./NotificationCenter";
import { PeriodPicker } from "./PeriodPicker";

/** El selector solo aparece donde el periodo cambia lo que se ve. */
const WITH_PERIOD = new Set(["/", "/transactions", "/budgets", "/subscriptions", "/reports"]);

export function Topbar({ path }: { path: string }) {
  const { open } = useDialogs();
  const navigate = useNavigate();
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n" && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        open({ kind: "transaction" });
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open]);
  return (
    <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-6 py-2 max-[900px]:px-4">
      {WITH_PERIOD.has(path) && <PeriodPicker />}
      <GlobalSearch />
      <div className="flex items-center gap-1.5">
        <div className="flex">
          <Button variant="primary" icon={Plus} className="rounded-r-none" title="Nueva transacción (Ctrl+N)" onClick={() => open({ kind: "transaction" })}>Nueva transacción</Button>
          <Menu trigger={(p) => <Button variant="primary" aria-label="Más opciones para crear" className="rounded-l-none border-l border-white/25 !px-2" {...p}><ChevronDown size={16} aria-hidden /></Button>}
            items={[
              { label: "Nuevo gasto", icon: ArrowUpRight, onSelect: () => open({ kind: "transaction", preset: { type: "expense" } }) },
              { label: "Nuevo ingreso", icon: ArrowDownLeft, onSelect: () => open({ kind: "transaction", preset: { type: "income" } }) },
              { label: "Nueva transferencia", icon: ArrowLeftRight, onSelect: () => open({ kind: "transaction", preset: { type: "transfer" } }) },
              { label: "Nueva suscripción", icon: Repeat, onSelect: () => open({ kind: "subscription" }) },
            ]} />
        </div>
        <NotificationCenter />
        <IconButton icon={Settings} label="Abrir configuración" size={18} className="size-9" onClick={() => navigate("/settings")} />
      </div>
    </header>
  );
}
