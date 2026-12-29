import type { ReactNode } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { motionOn } from "@/components/ui/motion";
import { useFormat } from "@/hooks/useFormat";

const COLOR = { income: "var(--bar-pos)", expense: "var(--bar-neg)", info: "var(--info)" };
export type SeriesTone = keyof typeof COLOR;
export interface ChartKey {
  key: string;
  label: string;
  tone: SeriesTone;
}
export type ChartRow = { label: string; title?: string } & Record<string, string | number | null | undefined>;

const tick = { fill: "var(--faint)", fontSize: 12 };

function Tip({ active, payload, keys, currency }: { active?: boolean; payload?: readonly { payload?: ChartRow }[]; keys: ChartKey[]; currency: string }) {
  const f = useFormat();
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="rounded-lg border border-line bg-raised px-3 py-2 text-[13px] shadow-lg">
      <p className="mb-1 font-medium">{row.title ?? row.label}</p>
      {keys.map((k) => typeof row[k.key] === "number" && (
        <p key={k.key} className="flex items-center gap-2">
          <span className="size-2 rounded-[2px]" style={{ background: COLOR[k.tone] }} aria-hidden />
          <span className="text-soft">{k.label}</span>
          <span className="num ml-auto pl-4 font-medium">{f.money(row[k.key] as number, currency)}</span>
        </p>
      ))}
    </div>
  );
}

export function Legend({ keys }: { keys: ChartKey[] }) {
  return (
    <ul className="flex flex-wrap gap-4 text-[13px] text-soft">
      {keys.map((k) => <li key={k.key} className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: COLOR[k.tone] }} aria-hidden />{k.label}</li>)}
    </ul>
  );
}

interface Props {
  rows: ChartRow[];
  keys: ChartKey[];
  currency: string;
  height?: number;
  label: string;
}
/** Tabla equivalente para lectores de pantalla. */
function Alt({ rows, keys, currency, label }: Props) {
  const f = useFormat();
  return (
    <table className="sr-only">
      <caption>{label}</caption>
      <thead><tr><th>Periodo</th>{keys.map((k) => <th key={k.key}>{k.label}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}><td>{r.title ?? r.label}</td>{keys.map((k) => <td key={k.key}>{typeof r[k.key] === "number" ? f.money(r[k.key] as number, currency) : "–"}</td>)}</tr>)}</tbody>
    </table>
  );
}
function Frame({ children, ...p }: Props & { children: ReactNode }) {
  return (
    <figure className="relative m-0">
      <div aria-hidden style={{ height: p.height ?? 220 }}>{children}</div>
      <Alt {...p} />
    </figure>
  );
}

export function Bars(p: Props) {
  const f = useFormat();
  return (
    <Frame {...p}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={p.rows} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barGap={2} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--line)" }} tick={tick} minTickGap={14} />
          <YAxis tickLine={false} axisLine={false} tick={tick} width={52} tickFormatter={(v: number) => f.axis(v, p.currency)} />
          <Tooltip cursor={{ fill: "var(--raised)", opacity: 0.6 }} isAnimationActive={false} content={(t) => <Tip active={t.active} payload={t.payload as never} keys={p.keys} currency={p.currency} />} />
          {p.keys.map((k) => <Bar key={k.key} dataKey={k.key} fill={COLOR[k.tone]} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={motionOn()} animationDuration={450} />)}
        </BarChart>
      </ResponsiveContainer>
    </Frame>
  );
}

export function Line(p: Props) {
  const f = useFormat();
  const k = p.keys[0]!;
  const values = p.rows.map((r) => r[k.key]).filter((v): v is number => typeof v === "number");
  return (
    <Frame {...p}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={p.rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--line)" }} tick={tick} minTickGap={24} />
          <YAxis tickLine={false} axisLine={false} tick={tick} width={52} domain={["auto", "auto"]} tickFormatter={(v: number) => f.axis(v, p.currency)} />
          {values.some((v) => v < 0) && <ReferenceLine y={0} stroke="var(--faint)" />}
          <Tooltip cursor={{ stroke: "var(--faint)" }} isAnimationActive={false} content={(t) => <Tip active={t.active} payload={t.payload as never} keys={p.keys} currency={p.currency} />} />
          <Area type="linear" dataKey={k.key} stroke={COLOR[k.tone]} strokeWidth={2} fill={COLOR[k.tone]} fillOpacity={0.1} baseValue="dataMin" isAnimationActive={motionOn()} animationDuration={600}
            dot={values.length === 1 ? { r: 4, fill: COLOR[k.tone] } : false} activeDot={{ r: 5, stroke: "var(--surface)", strokeWidth: 2 }} />
        </AreaChart>
      </ResponsiveContainer>
    </Frame>
  );
}

/** Distribución ordenada: una barra por categoría, con su importe y porcentaje legibles. */
export function Ranking({ items, currency, onSelect, max = 7 }: { items: { id?: string | null; name: string; color?: string; minor: number }[]; currency: string; onSelect?: (id: string) => void; max?: number }) {
  const f = useFormat();
  const total = items.reduce((s, i) => s + i.minor, 0);
  const rest = items.slice(max);
  const shown = rest.length > 1 ? [...items.slice(0, max), { id: undefined, name: `Otras ${rest.length}`, color: "#7c8aa0", minor: rest.reduce((s, i) => s + i.minor, 0) }] : items;
  const top = Math.max(1, ...shown.map((i) => i.minor));
  return (
    <ul className="space-y-1">
      {shown.map((i, n) => {
        const content = (
          <>
            <span className="flex items-baseline justify-between gap-3">
              <span className="truncate">{i.name}</span>
              <span className="num shrink-0 font-medium">{f.money(i.minor, currency)}<span className="ml-2 inline-block w-12 text-right font-normal text-soft">{f.percent(total ? (i.minor / total) * 100 : 0)}</span></span>
            </span>
            <span className="grow-x mt-1.5 block h-2 rounded-r-[4px] transition-[width] duration-500" style={{ width: `${Math.max(0.6, (i.minor / top) * 100)}%`, background: i.color ?? "var(--info)" }} />
          </>
        );
        return (
          <li key={i.id ?? `x${n}`}>
            {onSelect && i.id ? <button type="button" onClick={() => onSelect(i.id!)} className="row-hover -mx-2 block w-[calc(100%+16px)] rounded-md px-2 py-1.5 text-left">{content}</button> : <div className="py-1.5">{content}</div>}
          </li>
        );
      })}
    </ul>
  );
}
