import { ChartColumn, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { usePeriod } from "@/app/PeriodContext";
import { Bars } from "@/components/charts/charts";
import { Button, Glyph, IconButton, Panel, Query } from "@/components/ui/basics";
import { FormError, LookPicker, SelectField, TextField } from "@/components/ui/fields";
import { MissingRates } from "@/components/ui/Money";
import { Modal, useConfirm } from "@/components/ui/Modal";
import { useForm } from "@/hooks/useForm";
import { useFormat } from "@/hooks/useFormat";
import { usePeriodLabel } from "@/layouts/PeriodPicker";
import { useCategories, useCmd, useRun } from "@/services/queries";
import type { Category, CategoryStats } from "@/types/models";
import { monthName, shortMonth } from "@/utils/dates";
import { plural } from "@/utils/labels";
import { requiredText } from "@/utils/schemas";

type Kind = "income" | "expense";
export function CategoriesTab() {
  const [form, setForm] = useState<{ value?: Category; kind: Kind } | null>(null);
  const [stats, setStats] = useState<Category | null>(null);
  return (
    <div className="grid grid-cols-2 items-start gap-5 max-[820px]:grid-cols-1">
      <List kind="expense" title="Gastos" onForm={setForm} onStats={setStats} />
      <List kind="income" title="Ingresos" onForm={setForm} onStats={setStats} />
      {form && <CategoryForm c={form.value} kind={form.kind} onClose={() => setForm(null)} />}
      {stats && <Stats c={stats} onClose={() => setStats(null)} />}
    </div>
  );
}

function List({ kind, title, onForm, onStats }: { kind: Kind; title: string; onForm: (f: { value?: Category; kind: Kind }) => void; onStats: (c: Category) => void }) {
  const list = useCategories(kind);
  const run = useRun();
  const confirm = useConfirm();
  return (
    <Panel title={title} action={<Button small icon={Plus} onClick={() => onForm({ kind })}>Añadir</Button>} flush>
      <ul className="divide-y divide-line/60 border-t border-line">
        {list.map((c) => (
          <li key={c.id} className="flex items-center gap-3 px-4 py-2">
            <Glyph icon={c.icon} color={c.color} size={28} />
            <span className="min-w-0 flex-1"><span className="block truncate">{c.name}</span>{c.use_count > 0 && <span className="block text-xs text-soft">{plural(c.use_count, "uso", "usos")}</span>}</span>
            <IconButton icon={ChartColumn} size={15} label={`Estadísticas de ${c.name}`} onClick={() => onStats(c)} />
            <IconButton icon={Pencil} size={15} label={`Editar ${c.name}`} onClick={() => onForm({ value: c, kind })} />
            <IconButton icon={Trash2} size={15} label={c.use_count ? `${c.name} está en uso y no se puede eliminar` : `Eliminar ${c.name}`} disabled={c.use_count > 0} onClick={() => confirm({ title: "Eliminar categoría", body: `Se eliminará «${c.name}».`, confirm: "Eliminar", danger: true, action: () => run("category_delete", { id: c.id }, "Categoría eliminada") })} />
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const schema = z.object({ id: z.string().nullable(), name: requiredText("Nombre", 50), kind: z.string(), color: z.string(), icon: z.string() });
function CategoryForm({ c, kind, onClose }: { c?: Category; kind: Kind; onClose: () => void }) {
  const run = useRun();
  const form = useForm({ id: c?.id ?? null, name: c?.name ?? "", kind: (c?.kind ?? kind) as string, color: c?.color ?? "#338ced", icon: c?.icon ?? "circle" }, schema, async (out) => { await run("category_save", out, c ? "Cambios guardados" : "Categoría creada"); onClose(); });
  const v = form.values;
  return (
    <Modal title={c ? "Editar categoría" : "Nueva categoría"} onClose={onClose} onSubmit={form.submit} footer={<><Button onClick={onClose}>Cancelar</Button><Button type="submit" variant="primary" busy={form.busy}>{c ? "Guardar cambios" : "Crear categoría"}</Button></>}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
        <TextField label="Nombre" value={v.name} onValue={(x) => form.set("name", x)} error={form.errors.name} autoFocus />
        <SelectField label="Tipo" value={v.kind} onValue={(x) => form.set("kind", x)} error={form.errors.kind} disabled={!!c && c.use_count > 0} options={[{ value: "expense", label: "Gasto" }, { value: "income", label: "Ingreso" }]} />
        <LookPicker color={v.color} icon={v.icon} onColor={(x) => form.set("color", x)} onIcon={(x) => form.set("icon", x)} />
      </div>
      <FormError>{form.errors.form}</FormError>
    </Modal>
  );
}

function Stats({ c, onClose }: { c: Category; onClose: () => void }) {
  const { period } = usePeriod();
  const label = usePeriodLabel()(period);
  const f = useFormat();
  const q = useCmd<CategoryStats>("category_stats", { id: c.id, from: period.from, to: period.to });
  return (
    <Modal title={c.name} onClose={onClose}>
      <Query q={q}>{(d) => (
        <>
          <p className="mb-3 text-soft">{label}</p>
          <dl className="mb-2 grid grid-cols-4 gap-4 max-[560px]:grid-cols-2">
            {([["Total", f.money(d.total.minor)], ["Movimientos", String(d.count)], ["Promedio", f.money(d.average_minor)], ["Mayor", f.money(d.max_minor)]] as const).map(([k, v]) => <div key={k}><dt className="text-[13px] text-soft">{k}</dt><dd className="num font-semibold">{v}</dd></div>)}
          </dl>
          <MissingRates total={d.total} />
          <h3 className="mt-5 mb-2 font-semibold">12 meses hasta {monthName(`${d.series[11]!.month}-01`).toLowerCase()}</h3>
          <Bars label={`${c.name} por mes`} currency={d.currency} keys={[{ key: "v", label: c.name, tone: c.kind }]} rows={d.series.map((x) => ({ label: shortMonth(`${x.month}-01`), title: monthName(`${x.month}-01`), v: x.minor }))} />
        </>
      )}</Query>
    </Modal>
  );
}
