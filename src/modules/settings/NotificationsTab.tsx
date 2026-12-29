import { useState } from "react";
import { Panel } from "@/components/ui/basics";
import { TextField, Toggle } from "@/components/ui/fields";
import { useAct } from "@/services/queries";
import type { NotificationPrefs, Settings } from "@/types/models";

const KINDS: [keyof NotificationPrefs, string, string][] = [
  ["subscriptions", "Suscripciones", "Renovaciones próximas y pagos pendientes"], ["recurring", "Movimientos recurrentes", "Los que esperan a que los registres"],
  ["budgets", "Presupuestos", "Al acercarte al límite o superarlo"], ["goals", "Objetivos de ahorro", "Metas alcanzadas y fechas límite"], ["events", "Eventos del calendario", "Los que creas tú"],
];

export function NotificationsTab({ s }: { s: Settings }) {
  const act = useAct();
  const n = s.notifications;
  const [days, setDays] = useState(String(n.days_before));
  const set = (patch: Partial<NotificationPrefs>) => void act("settings_update", { notifications: { ...n, ...patch } }, "Preferencia guardada");
  const valid = /^\d{1,2}$/.test(days) && Number(days) <= 60;
  return (
    <Panel title="Notificaciones">
      <Toggle label="Activar avisos" hint="Se calculan en tu equipo, sin conexión" checked={n.enabled} onChange={(enabled) => set({ enabled })} />
      <Toggle label="Mostrar también en el escritorio" hint="Notificaciones de Windows mientras Finance Desk esté abierto" checked={n.desktop} disabled={!n.enabled} onChange={(desktop) => set({ desktop })} />
      <TextField className="my-3 max-w-56" label="Días de antelación" type="number" min={0} max={60} value={days} disabled={!n.enabled} error={valid ? undefined : "Entre 0 y 60"} onValue={setDays} onBlur={() => valid && Number(days) !== n.days_before && set({ days_before: Number(days) })} />
      <div className="border-t border-line pt-2">{KINDS.map(([k, label, hint]) => <Toggle key={k} label={label} hint={hint} checked={n[k] as boolean} disabled={!n.enabled} onChange={(v) => set({ [k]: v })} />)}</div>
    </Panel>
  );
}
