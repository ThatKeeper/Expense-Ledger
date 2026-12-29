import { Archive, ArchiveRestore, CircleCheck, Minus, Pencil, PiggyBank, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { z } from "zod";
import { sectionName } from "@/app/sections";
import { Badge, Button, Empty, Glyph, IconButton, Meter, PageHeader, Panel, Query, Segmented, cx } from "@/components/ui/basics";
import { AmountField, FormError, LookPicker, SelectField, TextField } from "@/components/ui/fields";
import { Modal, useConfirm } from "@/components/ui/Modal";
import { useForm } from "@/hooks/useForm";
import { useFormat } from "@/hooks/useFormat";
import { useAct, useCmd, useCurrencies, useRun, useSettings } from "@/services/queries";
import type { Goal } from "@/types/models";
import { diffDays, relativeDay, today } from "@/utils/dates";
import { isoDate, optionalDate, optionalText, readAmount, requiredText } from "@/utils/schemas";

type Open = { kind: "form"; value?: Goal } | { kind: "detail"; id: string } | { kind: "move"; goal: Goal; type: "deposit" | "withdrawal" };

export default function SavingsPage() {
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState<Open | null>(null);
  const lang = useSettings().data?.section_names;
  const q = useCmd<Goal[]>("goals_list");
  const id = params.get("id");
  useEffect(() => {
    if (!id) return;
    setOpen({ kind: "detail", id });
    setParams({}, { replace: true });
  }, [id, setParams]);
  const add = <Button variant="primary" icon={Plus} onClick={() => setOpen({ kind: "form" })}>Nuevo objetivo</Button>;
  return (
    <>
      <PageHeader title={sectionName("/savings", lang)} description="Las aportaciones apartan dinero para una meta. No cambian el saldo de tus cuentas: para moverlo, registra una transferencia.">{!!q.data?.length && add}</PageHeader>
      <Query q={q}>{(list) => {
        if (!list.length) return <Panel><Empty icon={PiggyBank} title="¿Para qué quieres ahorrar?" action={add}>Define una cantidad y, si quieres, una fecha límite. Verás cuánto falta y cuánto aportar cada mes.</Empty></Panel>;
        const active = list.filter((g) => !g.is_archived);
        const archived = list.filter((g) => g.is_archived);
        const grid = (l: Goal[]) => <ul className="grid grid-cols-2 gap-4 max-[900px]:grid-cols-1">{l.map((g) => <GoalItem key={g.id} g={g} onOpen={setOpen} />)}</ul>;
        return <>{active.length ? grid(active) : <p className="py-6 text-soft">No hay objetivos activos.</p>}{archived.length > 0 && <details className="mt-6"><summary className="mb-3 text-soft hover:text-ink">Archivados ({archived.length})</summary>{grid(archived)}</details>}</>;
      }}</Query>
      {open?.kind === "form" && <GoalForm g={open.value} onClose={() => setOpen(null)} />}
      {open?.kind === "detail" && <GoalDetail id={open.id} onOpen={setOpen} onClose={() => setOpen(null)} />}
      {open?.kind === "move" && <MoveForm g={open.goal} type={open.type} onClose={() => setOpen({ kind: "detail", id: open.goal.id })} />}
    </>
  );
}

/** Aportación mensual necesaria para llegar a la fecha límite. */
function usePace(g: Goal): string | null {
  const f = useFormat();
  const left = g.target_minor - g.saved_minor;
  if (!g.deadline || left <= 0) return null;
  const days = diffDays(today(), g.deadline);
  if (days <= 0) return `La fecha límite pasó ${relativeDay(g.deadline)}`;
  const months = Math.max(1, days / 30.44);
  return `Aporta ${f.money(Math.ceil(left / months), g.currency)} al mes para llegar a tiempo`;
}

function GoalItem({ g, onOpen }: { g: Goal; onOpen: (o: Open) => void }) {
  const f = useFormat();
  const pace = usePace(g);
  return (
    <li className={cx("panel p-4", g.is_archived && "opacity-70")}>
      <div className="flex items-start gap-3">
        <Glyph icon={g.icon} color={g.color} size={40} />
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpen({ kind: "detail", id: g.id })}>
          <span className="block truncate text-[15px] font-semibold hover:underline">{g.name}</span>
          <span className="block text-[13px] text-soft">{g.deadline ? `Hasta el ${f.date(g.deadline)}` : "Sin fecha límite"}</span>
        </button>
        {g.is_reached ? <Badge tone="pos" icon={CircleCheck}>Alcanzada</Badge> : <span className="num text-lg font-semibold">{f.percent(g.percent)}</span>}
      </div>
      <div className="mt-4 mb-2"><Meter label={`Progreso de ${g.name}`} percent={g.percent} color={g.color} /></div>
      <p className="num flex flex-wrap justify-between gap-x-4 text-soft"><span><strong className="font-semibold text-ink">{f.money(g.saved_minor, g.currency)}</strong> de {f.money(g.target_minor, g.currency)}</span>{!g.is_reached && <span>Faltan {f.money(g.target_minor - g.saved_minor, g.currency)}</span>}</p>
      <div className="mt-3 flex min-h-8 items-center justify-between gap-3">
        <p className="num text-[13px] text-soft">{pace}</p>
        {!g.is_archived && <Button small icon={Plus} aria-label={`Aportar a ${g.name}`} onClick={() => onOpen({ kind: "move", goal: g, type: "deposit" })}>Aportar</Button>}
      </div>
    </li>
  );
}

function GoalDetail({ id, onOpen, onClose }: { id: string; onOpen: (o: Open) => void; onClose: () => void }) {
  const q = useCmd<Goal>("goal_get", { id });
  const f = useFormat();
  const act = useAct();
  const run = useRun();
  const confirm = useConfirm();
  const g = q.data;
  return (
    <Modal title={g?.name ?? "Objetivo"} onClose={onClose} footer={g && <>
      <div className="mr-auto flex gap-1">
        <Button variant="ghost" icon={g.is_archived ? ArchiveRestore : Archive} onClick={() => void act("goal_archive", { id, value: !g.is_archived }, g.is_archived ? "Objetivo recuperado" : "Objetivo archivado")}>{g.is_archived ? "Recuperar" : "Archivar"}</Button>
        {g.contributions?.length === 0 && <Button variant="ghost" icon={Trash2} onClick={() => confirm({ title: "Eliminar objetivo", body: `Se eliminará «${g.name}», que no tiene aportaciones.`, confirm: "Eliminar", danger: true, action: async () => { await run("goal_delete", { id }, "Objetivo eliminado"); onClose(); } })}>Eliminar</Button>}
      </div>
      <Button icon={Pencil} onClick={() => onOpen({ kind: "form", value: g })}>Editar</Button>
      {g.saved_minor > 0 && <Button icon={Minus} onClick={() => onOpen({ kind: "move", goal: g, type: "withdrawal" })}>Retirar</Button>}
      <Button variant="primary" icon={Plus} onClick={() => onOpen({ kind: "move", goal: g, type: "deposit" })}>Aportar</Button>
    </>}>
      <Query q={q}>{(g) => (
        <>
          {g.description && <p className="selectable mb-4 text-soft">{g.description}</p>}
          <p className="num text-2xl font-semibold">{f.money(g.saved_minor, g.currency)}</p>
          <p className="num mb-3 text-soft">{f.percent(g.percent)} de {f.money(g.target_minor, g.currency)}</p>
          <Meter label="Progreso" percent={g.percent} color={g.color} />
          <h3 className="mt-6 mb-1 font-semibold">Historial</h3>
          {g.contributions?.length ? (
            <table className="data-table"><thead><tr><th>Fecha</th><th>Movimiento</th><th className="!text-right">Importe</th><th><span className="sr-only">Acciones</span></th></tr></thead><tbody>
              {g.contributions.map((c) => (
                <tr key={c.id}><td className="num">{f.date(c.date)}</td><td>{c.kind === "deposit" ? "Aportación" : "Retirada"}{c.notes && <span className="block text-[13px] text-soft">{c.notes}</span>}</td>
                  <td className={cx("num text-right font-medium", c.kind === "deposit" ? "text-pos" : "text-neg")}>{f.money(c.kind === "deposit" ? c.amount_minor : -c.amount_minor, g.currency, { sign: true })}</td>
                  <td className="w-10 !px-1"><IconButton icon={Trash2} size={15} label="Eliminar este registro" onClick={() => confirm({ title: "Eliminar registro", body: `Se eliminará ${c.kind === "deposit" ? "la aportación" : "la retirada"} de ${f.money(c.amount_minor, g.currency)}.`, confirm: "Eliminar", danger: true, action: () => run("contribution_delete", { id: c.id }, "Registro eliminado") })} /></td></tr>
              ))}
            </tbody></table>
          ) : <p className="py-4 text-soft">Todavía no hay aportaciones.</p>}
        </>
      )}</Query>
    </Modal>
  );
}

function MoveForm({ g, type, onClose }: { g: Goal; type: "deposit" | "withdrawal"; onClose: () => void }) {
  const f = useFormat();
  const run = useRun();
  const schema = useMemo(() => z.object({ kind: z.enum(["deposit", "withdrawal"]), amount: z.string(), date: isoDate, notes: optionalText(500) }).transform(({ amount, ...v }, ctx) => ({ ...v, goal_id: g.id, amount_minor: readAmount(f, amount, g.currency, "amount", ctx) })), [f, g]);
  const form = useForm({ kind: type, amount: "", date: today(), notes: "" }, schema, async (out) => { await run("goal_contribute", out, out.kind === "deposit" ? "Aportación registrada" : "Retirada registrada"); onClose(); });
  const v = form.values;
  return (
    <Modal size="sm" title={g.name} onClose={onClose} onSubmit={form.submit} footer={<><Button onClick={onClose}>Cancelar</Button><Button type="submit" variant="primary" busy={form.busy}>{v.kind === "deposit" ? "Registrar aportación" : "Registrar retirada"}</Button></>}>
      <Segmented label="Operación" className="mb-4 flex w-full" value={v.kind} onChange={(x) => form.set("kind", x)} items={[{ value: "deposit", label: "Aportar" }, { value: "withdrawal", label: "Retirar" }]} />
      <div className="space-y-3.5">
        <AmountField label="Cantidad" symbol={f.symbol(g.currency)} value={v.amount} onValue={(x) => form.set("amount", x)} error={form.errors.amount} hint={`Acumulado: ${f.money(g.saved_minor, g.currency)}`} autoFocus />
        <TextField label="Fecha" type="date" value={v.date} onValue={(x) => form.set("date", x)} error={form.errors.date} />
        <TextField label="Nota (opcional)" value={v.notes} onValue={(x) => form.set("notes", x)} error={form.errors.notes} />
      </div>
      <FormError>{form.errors.form}</FormError>
    </Modal>
  );
}

function GoalForm({ g, onClose }: { g?: Goal; onClose: () => void }) {
  const f = useFormat();
  const run = useRun();
  const currencies = useCurrencies();
  const schema = useMemo(() => z.object({ name: requiredText("Nombre", 80), description: optionalText(500), target: z.string(), currency: z.string(), deadline: optionalDate, color: z.string(), icon: z.string() })
    .transform(({ target, ...v }, ctx) => ({ ...v, id: g?.id ?? null, target_minor: readAmount(f, target, v.currency, "target", ctx) })), [f, g]);
  const cur = g?.currency ?? f.primary;
  const form = useForm({ name: g?.name ?? "", description: g?.description ?? "", target: f.input(g?.target_minor, cur), currency: cur, deadline: g?.deadline ?? "", color: g?.color ?? "#00a888", icon: g?.icon ?? "target" }, schema, async (out) => { await run("goal_save", out, g ? "Cambios guardados" : "Objetivo creado"); onClose(); });
  const v = form.values;
  const e = form.errors;
  return (
    <Modal title={g ? "Editar objetivo" : "Nuevo objetivo"} onClose={onClose} onSubmit={form.submit} footer={<><Button onClick={onClose}>Cancelar</Button><Button type="submit" variant="primary" busy={form.busy}>{g ? "Guardar cambios" : "Crear objetivo"}</Button></>}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 max-[560px]:grid-cols-1">
        <TextField className="col-span-full" label="Nombre" value={v.name} onValue={(x) => form.set("name", x)} error={e.name} placeholder="Fondo de emergencia" autoFocus />
        <AmountField label="Cantidad objetivo" symbol={f.symbol(v.currency)} value={v.target} onValue={(x) => form.set("target", x)} error={e.target} />
        <SelectField label="Moneda" value={v.currency} onValue={(x) => form.set("currency", x)} error={e.currency} options={currencies.filter((c) => c.is_active || c.code === v.currency).map((c) => ({ value: c.code, label: `${c.code}, ${c.name}` }))} />
        <TextField label="Fecha límite (opcional)" type="date" value={v.deadline} onValue={(x) => form.set("deadline", x)} error={e.deadline} />
        <TextField label="Descripción (opcional)" value={v.description} onValue={(x) => form.set("description", x)} error={e.description} />
        <LookPicker color={v.color} icon={v.icon} onColor={(x) => form.set("color", x)} onIcon={(x) => form.set("icon", x)} />
      </div>
      <FormError>{e.form}</FormError>
    </Modal>
  );
}
