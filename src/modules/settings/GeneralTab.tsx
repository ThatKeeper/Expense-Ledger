import { Panel } from "@/components/ui/basics";
import { SelectField, Toggle } from "@/components/ui/fields";
import { useAccounts, useAct, useCmd } from "@/services/queries";
import type { AppInfo, Settings } from "@/types/models";
import { formatDate } from "@/utils/dates";

export function GeneralTab({ s }: { s: Settings }) {
  const act = useAct();
  const accounts = useAccounts().filter((a) => a.is_active);
  const info = useCmd<AppInfo>("app_info").data;
  const set = (k: keyof Settings) => (v: string | boolean | null) => void act("settings_update", { [k]: v }, "Preferencia guardada");
  const sample = "2026-03-09";
  return (
    <div className="space-y-5">
      <Panel title="Apariencia">
        <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
          <SelectField label="Tema" value={s.theme} onValue={set("theme")} options={[{ value: "midnight", label: "Medianoche (azul oscuro)" }, { value: "charcoal", label: "Carbón (gris oscuro)" }, { value: "light", label: "Claro" }]} />
          <SelectField label="Nombres de las secciones" value={s.section_names} onValue={set("section_names")} options={[{ value: "en", label: "Inglés (Overview, Budgets…)" }, { value: "es", label: "Español (Resumen, Presupuestos…)" }]} />
        </div>
        <div className="mt-3"><Toggle label="Tablas compactas" hint="Muestra más filas en pantalla" checked={s.is_compact} onChange={set("is_compact")} />
          <Toggle label="Animaciones" hint="Se apagan solas si Windows está configurado para reducir el movimiento" checked={s.is_animated} onChange={set("is_animated")} /></div>
      </Panel>
      <Panel title="Formatos">
        <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
          <SelectField label="Fecha" value={s.date_format} onValue={set("date_format")} options={["dd/mm/yyyy", "mm/dd/yyyy", "yyyy-mm-dd", "d mmm yyyy"].map((v) => ({ value: v, label: formatDate(sample, v) }))} />
          <SelectField label="Números" value={s.number_format} onValue={set("number_format")} options={[{ value: "comma", label: "1,234.56" }, { value: "point", label: "1.234,56" }]} />
          <SelectField label="La semana empieza el" value={s.week_start} onValue={set("week_start")} options={[{ value: "monday", label: "Lunes" }, { value: "sunday", label: "Domingo" }]} />
        </div>
      </Panel>
      <Panel title="Al abrir y registrar">
        <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
          <SelectField label="Periodo inicial" value={s.default_period} onValue={set("default_period")} options={[{ value: "day", label: "Día" }, { value: "week", label: "Semana" }, { value: "month", label: "Mes" }, { value: "year", label: "Año" }]} hint="Se aplica la próxima vez que abras la aplicación" />
          <SelectField label="Cuenta predeterminada" value={s.default_account_id ?? ""} onValue={(v) => set("default_account_id")(v || null)} empty="La primera disponible" options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
        </div>
      </Panel>
      {info && <p className="selectable text-[13px] text-soft">Finance Desk {info.version}. Tus datos están en {info.data_dir}</p>}
    </div>
  );
}
