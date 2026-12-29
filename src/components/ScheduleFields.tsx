import type { Frequency, Unit } from "@/types/models";
import { FREQUENCY_LABEL, options, unitOptions } from "@/utils/labels";
import { SelectField, TextField } from "./ui/fields";

/** «monthdays» solo existe en el formulario: se guarda como días elegidos del mes. */
export type FormFrequency = Frequency | "monthdays";

/** Frecuencia y, si es personalizada, su intervalo. Común a suscripciones y recurrentes. */
export function ScheduleFields(p: { frequency: FormFrequency; withDays?: boolean; count: string; unit: Unit; onFrequency: (f: FormFrequency) => void; onCount: (c: string) => void; onUnit: (u: Unit) => void; error?: string }) {
  return (
    <>
      <SelectField label="Frecuencia" value={p.frequency} onValue={(x) => p.onFrequency(x as FormFrequency)} options={[...(p.withDays ? [{ value: "monthdays", label: "Días elegidos del mes" }] : []), ...options(FREQUENCY_LABEL)]} hint={p.frequency === "semimonthly" ? "Dos cobros al mes, por ejemplo los días 15 y 30" : undefined} />
      {p.frequency === "custom" && (
        <div className="grid grid-cols-2 gap-2">
          <TextField label="Cada" type="number" min={1} max={999} value={p.count} onValue={p.onCount} error={p.error} />
          <SelectField label="Unidad" value={p.unit} onValue={(x) => p.onUnit(x as Unit)} options={unitOptions(Number(p.count))} />
        </div>
      )}
    </>
  );
}
