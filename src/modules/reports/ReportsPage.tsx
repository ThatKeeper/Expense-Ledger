import { FileJson, FileSpreadsheet, FileText, Info } from "lucide-react";
import { useState } from "react";
import { usePeriod } from "@/app/PeriodContext";
import { sectionName } from "@/app/sections";
import { Bars, Legend, Line, Ranking, type ChartKey, type ChartRow } from "@/components/charts/charts";
import { Button, PageHeader, Panel, Query, cx } from "@/components/ui/basics";
import { FilterSelect } from "@/components/ui/fields";
import { Pager } from "@/components/ui/Table";
import { useExport } from "@/hooks/useExport";
import { useFormat, type Format } from "@/hooks/useFormat";
import { usePeriodLabel } from "@/layouts/PeriodPicker";
import { useAccounts, useCategories, useCmd, useSettings } from "@/services/queries";
import type { Cell, Report } from "@/types/models";
import { monthName, periodOf, shortMonth } from "@/utils/dates";

const KINDS = [
  { value: "monthly_summary", label: "Resumen mensual", period: "month" }, { value: "annual_summary", label: "Resumen anual", period: "year" },
  { value: "income_expense", label: "Ingresos frente a gastos" }, { value: "expenses_by_category", label: "Gastos por categoría" }, { value: "balance_evolution", label: "Evolución de balances" },
  { value: "subscription_history", label: "Historial de suscripciones" }, { value: "recurring_costs", label: "Costes recurrentes" }, { value: "budget_progress", label: "Progreso de presupuestos" },
] as const;
type Kind = (typeof KINDS)[number]["value"];
/** Filtros que cada informe aplica de verdad. */
const FILTERS: Record<Kind, { account?: boolean; category?: boolean }> = {
  monthly_summary: { account: true, category: true }, annual_summary: { account: true, category: true }, income_expense: { account: true, category: true }, expenses_by_category: { account: true, category: true },
  balance_evolution: {}, subscription_history: { account: true }, recurring_costs: { account: true, category: true }, budget_progress: { category: true },
};

function cellText(c: Cell, f: Format): string {
  switch (c.t) {
    case "text": return c.v;
    case "date": return f.date(c.v);
    case "int": return String(c.v);
    case "percent": return f.percent(c.v);
    case "money": return f.money(c.v.minor, c.v.currency);
    default: return "–";
  }
}
const isNumber = (c?: Cell) => c?.t === "money" || c?.t === "int" || c?.t === "percent";

export default function ReportsPage() {
  const [kind, setKind] = useState<Kind>("monthly_summary");
  const [account, setAccount] = useState("");
  const [category, setCategory] = useState("");
  const { period, setPeriod, weekStart } = usePeriod();
  const label = usePeriodLabel()(period);
  const accounts = useAccounts();
  const categories = useCategories();
  const exporter = useExport();
  const lang = useSettings().data?.section_names;
  const fits = FILTERS[kind];
  const request = { kind, from: period.from, to: period.to, account_id: fits.account && account ? account : null, category_id: fits.category && category ? category : null };
  const q = useCmd<Report>("report", request);
  const save = (format: string) => void exporter.save({ what: "report", format, report: request });

  function choose(k: (typeof KINDS)[number]) {
    setKind(k.value);
    if ("period" in k && period.kind !== k.period) setPeriod(periodOf(k.period, period.to, weekStart));
  }
  return (
    <>
      <PageHeader title={sectionName("/reports", lang)}>
        <Button icon={FileText} busy={exporter.busy} onClick={() => save("pdf")}>PDF</Button>
        <Button icon={FileSpreadsheet} disabled={exporter.busy} onClick={() => save("csv")}>CSV</Button>
        <Button icon={FileJson} disabled={exporter.busy} onClick={() => save("json")}>JSON</Button>
      </PageHeader>
      <div className="grid grid-cols-[220px_1fr] items-start gap-6 max-[1000px]:grid-cols-1">
        <nav aria-label="Informes" className="flex flex-col gap-0.5 max-[1000px]:flex-row max-[1000px]:flex-wrap">
          {KINDS.map((k) => <button key={k.value} type="button" aria-current={k.value === kind ? "page" : undefined} onClick={() => choose(k)} className={cx("rounded-[7px] px-3 py-2 text-left font-medium", k.value === kind ? "bg-raised text-ink" : "text-soft hover:text-ink")}>{k.label}</button>)}
        </nav>
        <div className="min-w-0">
          {(fits.account || fits.category) && (
            <div className="mb-4 flex flex-wrap gap-2">
              {fits.account && <FilterSelect label="Cuenta" value={account} onValue={setAccount} empty="Todas las cuentas" options={accounts.map((a) => ({ value: a.id, label: a.name }))} />}
              {fits.category && <FilterSelect label="Categoría" value={category} onValue={setCategory} empty="Todas las categorías" options={categories.map((c) => ({ value: c.id, label: `${c.name}${c.name === "Otros" ? (c.kind === "income" ? " (ingresos)" : " (gastos)") : ""}` }))} />}
            </div>
          )}
          <Query q={q}>{(r) => <ReportView r={r} label={label} />}</Query>
        </div>
      </div>
    </>
  );
}

function pointLabel(l: string, f: Format): { label: string; title: string } {
  if (/^\d{4}-\d{2}-\d{2}$/.test(l)) return { label: `${Number(l.slice(8))} ${shortMonth(l)}`, title: f.date(l) };
  if (/^\d{4}-\d{2}$/.test(l)) return { label: shortMonth(`${l}-01`), title: monthName(`${l}-01`) };
  return { label: l, title: l };
}

function ReportView({ r, label }: { r: Report; label: string }) {
  const f = useFormat();
  const s = r.series;
  const keys: ChartKey[] = s?.keys.map((k, i) => ({ key: `s${i}`, label: k.label, tone: k.tone })) ?? [];
  const rows: ChartRow[] = s?.labels.map((l, i) => ({ ...pointLabel(l, f), ...Object.fromEntries(s.values[i]!.map((v, j) => [`s${j}`, v])) })) ?? [];
  const chart = { rows, keys, currency: r.currency, label: r.title, height: 260 };
  return (
    <article className="space-y-5">
      <Panel title={r.title} action={<span className="text-[13px] text-soft">{label}</span>}>
        <dl className="mb-4 flex flex-wrap gap-x-10 gap-y-3">
          {r.kpis.map((k) => <div key={k.label}><dt className="text-[13px] text-soft">{k.label}</dt><dd className={cx("num text-xl font-semibold", k.value.t === "money" && k.value.v.minor < 0 && "text-neg")}>{cellText(k.value, f)}</dd></div>)}
        </dl>
        {s && s.values.length > 0 && (s.shape === "ranking" ? <Ranking max={12} currency={r.currency} items={s.labels.map((name, i) => ({ name, minor: s.values[i]![0]! }))} />
          : <>{keys.length > 1 && <div className="mb-2"><Legend keys={keys} /></div>}{s.shape === "line" ? <Line {...chart} /> : <Bars {...chart} />}</>)}
      </Panel>
      {r.tables.map((t) => <ReportTable key={t.title} t={t} />)}
      {r.notes.map((n) => <p key={n} className="flex items-start gap-2 text-[13px] text-soft"><Info size={15} className="mt-0.5 shrink-0" aria-hidden />{n}</p>)}
    </article>
  );
}

function ReportTable({ t }: { t: Report["tables"][number] }) {
  const f = useFormat();
  const [page, setPage] = useState(0);
  const size = 25;
  const at = page * size < t.rows.length ? page : 0;
  const first = t.rows[0];
  return (
    <Panel title={t.title} flush>
      {t.rows.length === 0 ? <p className="px-4 py-8 text-center text-soft">Sin datos en este periodo</p> : (
        <div className="overflow-x-auto"><table className="data-table">
          <thead><tr>{t.columns.map((c, i) => <th key={c} className={isNumber(first?.[i]) ? "!text-right" : ""}>{c}</th>)}</tr></thead>
          <tbody>{t.rows.slice(at * size, (at + 1) * size).map((row, i) => <tr key={i}>{row.map((c, j) => <td key={j} className={cx("selectable", isNumber(first?.[j]) && "num text-right whitespace-nowrap", c.t === "date" && "num whitespace-nowrap", c.t === "money" && c.v.minor < 0 && "text-neg")}>{c.t === "text" ? pointLabel(c.v, f).title : cellText(c, f)}</td>)}</tr>)}</tbody>
        </table></div>
      )}
      <Pager page={at} pageSize={size} count={t.rows.length} onPage={setPage} />
    </Panel>
  );
}
