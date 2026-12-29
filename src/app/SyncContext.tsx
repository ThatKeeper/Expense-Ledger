import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/basics";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { api, toApiError } from "@/services/api";
import { DATA_CHANGED, useCmd } from "@/services/queries";
import type { SyncChoice, SyncResult, SyncStatus } from "@/types/models";
import { plural } from "@/utils/labels";

const Ctx = createContext<{ status?: SyncStatus; busy: boolean; sync: (choice?: SyncChoice) => Promise<void> } | null>(null);
const EVERY = 5 * 60_000;
const AFTER_CHANGE = 8_000;

function describe(r: Extract<SyncResult, { state: "synced" }>): string {
  if (!r.received && !r.sent) return "Todo está al día";
  const parts = [r.received ? `${plural(r.received, "cambio recibido", "cambios recibidos")}` : "", r.sent ? `${plural(r.sent, "enviado", "enviados")}` : ""].filter(Boolean);
  return `Sincronizado: ${parts.join(", ")}`;
}

/** Sincronización con el repositorio privado: a petición y, si está activada, en segundo plano. */
export function SyncProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const toast = useToast();
  const status = useCmd<SyncStatus>("sync_status").data;
  const [busy, setBusy] = useState(false);
  const [choose, setChoose] = useState<Extract<SyncResult, { state: "choose" }> | null>(null);
  const running = useRef(false);

  const run = useCallback(async (choice?: SyncChoice, quiet = false) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      const r = await api<SyncResult>("sync_now", choice ? { choice } : {});
      if (r.state === "choose") {
        if (!quiet) setChoose(r);
      } else {
        setChoose(null);
        if (r.received) await client.invalidateQueries();
        if (!quiet) toast.show(describe(r));
        else if (r.received) toast.show(`${plural(r.received, "cambio recibido", "cambios recibidos")} de tu otro equipo`);
        if (r.conflicts) toast.show(`${plural(r.conflicts, "dato cambiado", "datos cambiados")} en los dos equipos: se conservó la edición más reciente`);
      }
    } catch (e) {
      const x = toApiError(e);
      // En segundo plano, un fallo queda a la vista en la barra superior sin interrumpir.
      if (!quiet) toast.error(x.message);
    } finally {
      running.current = false;
      setBusy(false);
      await client.invalidateQueries({ queryKey: ["sync_status"] });
    }
  }, [client, toast]);

  const auto = !!status?.is_connected && status.auto;
  useEffect(() => {
    if (!auto) return;
    let soon: ReturnType<typeof setTimeout>;
    // Con una ventana abierta se espera: no conviene cambiar los datos bajo un formulario.
    const tick = () => {
      if (document.querySelector("dialog[open]")) changed();
      else void run(undefined, true);
    };
    const changed = () => { clearTimeout(soon); soon = setTimeout(tick, AFTER_CHANGE); };
    const first = setTimeout(tick, 1_500);
    const every = setInterval(tick, EVERY);
    window.addEventListener(DATA_CHANGED, changed);
    window.addEventListener("online", tick);
    return () => {
      clearTimeout(first);
      clearTimeout(soon);
      clearInterval(every);
      window.removeEventListener(DATA_CHANGED, changed);
      window.removeEventListener("online", tick);
    };
  }, [auto, run]);

  const value = useMemo(() => ({ status, busy, sync: (c?: SyncChoice) => run(c) }), [status, busy, run]);
  const count = (s: { accounts: number; transactions: number; subscriptions: number }) => `${plural(s.accounts, "cuenta", "cuentas")}, ${plural(s.transactions, "movimiento", "movimientos")} y ${plural(s.subscriptions, "suscripción", "suscripciones")}`;
  return (
    <Ctx.Provider value={value}>
      {children}
      {choose && (
        <Modal title="Hay datos en los dos sitios" onClose={() => setChoose(null)}>
          <p className="text-soft">Este equipo y el repositorio tienen datos distintos y nunca se habían sincronizado entre sí. Elige cómo empezar. Antes de cambiar nada en este equipo se guarda una copia de seguridad.</p>
          <dl className="my-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5"><dt className="text-soft">Este equipo</dt><dd>{count(choose.local)}</dd><dt className="text-soft">Repositorio</dt><dd>{count(choose.remote)}</dd></dl>
          <ul className="divide-y divide-line border-t border-line">
            {([["merge", "Combinar", "Conserva lo de ambos. Si registraste lo mismo a mano en los dos, aparecerá dos veces."], ["keep_remote", "Usar los del repositorio", "Los datos de este equipo se sustituyen."], ["keep_local", "Usar los de este equipo", "Los datos del repositorio se sustituyen; los anteriores quedan en su historial de git."]] as const).map(([c, label, text]) => (
              <li key={c} className="flex items-center gap-4 py-3"><p className="min-w-0 flex-1 text-[13px] text-soft">{text}</p><Button variant={c === "merge" ? "primary" : "secondary"} busy={busy} onClick={() => void run(c)}>{label}</Button></li>
            ))}
          </ul>
        </Modal>
      )}
    </Ctx.Provider>
  );
}
export function useSync() {
  const v = useContext(Ctx);
  if (!v) throw new Error("SyncProvider ausente");
  return v;
}
