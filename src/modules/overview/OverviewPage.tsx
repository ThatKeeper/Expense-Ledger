import { ArrowDownRight, ArrowRight, ArrowUpRight, FlaskConical, Plus, ReceiptText, Wallet } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDialogs } from "@/app/DialogsContext";
import { usePeriod } from "@/app/PeriodContext";
import { sectionName } from "@/app/sections";
import { Bars, Legend, Line, Ranking, type ChartKey, type ChartRow } from "@/components/charts/charts";
import { Button, Empty, Glyph, Meter, PageHeader, Panel, Query, Segmented, cx } from "@/components/ui/basics";
import { MissingRates } from "@/components/ui/Money";
import { Count } from "@/components/ui/motion";
import { useFormat } from "@/hooks/useFormat";
import { usePeriodLabel } from "@/layouts/PeriodPicker";
import { TransactionsTable } from "@/modules/expense-ledger/TransactionsTable";
import { useAccounts, useAct, useCmd, useSettings } from "@/services/queries";
import type { DemoStatus, Overview, SeriesPoint, Total } from "@/types/models";
import { monthName, shortMonth } from "@/utils/dates";
import { DueStrip } from "./DueStrip";

const FLOW: ChartKey[] = [{ key: "income", label: "Ingresos", tone: "income" }, { key: "expense", label: "Gastos", tone: "expense" }];
const BALANCE: ChartKey[] = [{ key: "balance", label: "Balance", tone: "info" }];

const More = ({ to, children }: { to: string; children: string }) => <Link to={to} className="inline-flex items-center gap-1 text-[13px] text-soft hover:text-ink">{children}<ArrowRight size={14} aria-hidden /></Link>;

export default function OverviewPage() {
  const { period } = usePeriod();
  const lang = useSettings().data?.section_names;
  const q = useCmd<Overview>("overview", { from: period.from, to: period.to });
  const demo = useCmd<DemoStatus>("demo_status").data;
  const act = useAct();
  const navigate = useNavigate();
  return (
    <>
      <PageHeader title={sectionName("/", lang)} />
      {demo?.is_loaded && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-lg bg-warn/12 px-4 py-2.5">
          <FlaskConical size={17} className="text-warn" aria-hidden />
          <p className="flex-1">Estás viendo datos de demostración. No son tus finanzas.</p>
          <Button small onClick={() => navigate("/settings?tab=data")}>Eliminar demostración</Button>
        </div>
      )}
      {demo?.can_load ? (
        <Panel>
          <Empty icon={Wallet} title="Empieza por tu primera cuenta" action={<>
            <Button variant="primary" icon={Plus} onClick={() => navigate("/accounts?new=1")}>Crear cuenta</Button>
            <Button icon={FlaskConical} onClick={() => void act("demo_load", {}, "Datos de demostración cargados")}>Explorar con datos de demostración</Button>
          </>}>Añade el efectivo, el banco o la tarjeta que usas a diario con su saldo actual. Después, cada movimiento actualizará estos números.</Empty>
        </Panel>
      ) : <Query q={q}>{(d) => <Dashboard d={d} />}</Query>}
    </>
  );
}

function useRows(d: Overview): ChartRow[] {
  const f = useFormat();
  const text = (p: SeriesPoint) => {
    if (d.series.unit === "day") return { label: `${Number(p.from.slice(8))} ${shortMonth(p.from)}`, title: f.date(p.from) };
    if (d.series.unit === "month") return { label: shortMonth(p.from), title: monthName(p.from) };
    return { label: p.from.slice(0, 4), title: p.from.slice(0, 4) };
  };
  return d.series.points.map((p) => ({ ...text(p), income: p.income, expense: p.expense, balance: p.balance }));
}

function Delta({ now, before, goodUp }: { now: Total; before: Total; goodUp: boolean }) {
  const f = useFormat();
  const diff = now.minor - before.minor;
  if (!diff) return <span className="text-[13px] text-soft">Igual que en el periodo anterior</span>;
  const Arrow = diff > 0 ? ArrowUpRight : ArrowDownRight;
  const pct = before.minor ? f.percent(Math.abs(diff / before.minor) * 100) : null;
  return (
    <span className="num flex items-center gap-1 text-[13px] text-soft" title={`Periodo anterior: ${f.money(before.minor)}`}>
      <Arrow size={14} className={(diff > 0) === goodUp ? "text-pos" : "text-neg"} aria-hidden />
      {pct ?? f.money(Math.abs(diff))} {diff > 0 ? "más" : "menos"} que antes
    </span>
  );
}

function Dashboard({ d }: { d: Overview }) {
  const f = useFormat();
  const { period } = usePeriod();
  const label = usePeriodLabel()(period);
  const { open } = useDialogs();
  const navigate = useNavigate();
  const rows = useRows(d);
  const accounts = useAccounts().filter((a) => a.is_active);
  const [view, setView] = useState<"balance" | "flow">("balance");
  const { current: c, previous: p } = d;
  return (
    <div className="space-y-5">
      <section className="panel grid grid-cols-[minmax(260px,1fr)_2.2fr] max-[1000px]:grid-cols-1" aria-label="Balance">
        <div className="flex flex-col p-5">
          <h2 className="text-soft">Balance total</h2>
          <p className={cx("num text-[34px] leading-tight font-semibold tracking-[-0.025em]", d.balance.total.minor < 0 ? "text-neg" : "text-ink")}><Count value={d.balance.total.minor} format={(n) => f.money(n)} /></p>
          {d.balance.secondary && d.balance.secondary.total.missing.length === 0 && <p className="num text-soft">≈ {f.money(d.balance.secondary.total.minor, d.balance.secondary.currency)}</p>}
          <MissingRates total={d.balance.total} />
          {d.balance.by_currency.length > 1 && <p className="num mt-1 text-[13px] text-soft">{d.balance.by_currency.map((b) => f.money(b.minor, b.currency)).join(" + ")}</p>}
          <ul className="mt-4 space-y-0.5 border-t border-line pt-3">
            {accounts.slice(0, 5).map((a) => (
              <li key={a.id}>
                <Link to={`/transactions?account=${a.id}`} className="row-hover -mx-2 flex items-center gap-2.5 rounded-md px-2 py-1">
                  <Glyph icon={a.icon} color={a.color} size={24} /><span className="min-w-0 flex-1 truncate">{a.name}</span>
                  <span className={cx("num", a.balance_minor < 0 && "text-neg")}>{f.money(a.balance_minor, a.currency)}</span>
                </Link>
              </li>
            ))}
          </ul>
          {accounts.length > 5 && <div className="mt-2"><More to="/accounts">Ver todas las cuentas</More></div>}
        </div>
        <div className="min-w-0 border-l border-line p-5 max-[1000px]:border-t max-[1000px]:border-l-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <Segmented label="Gráfica" value={view} onChange={setView} items={[{ value: "balance", label: "Balance" }, { value: "flow", label: "Ingresos y gastos" }]} />
            {view === "flow" && <Legend keys={FLOW} />}
          </div>
          {view === "balance"
            ? rows.some((r) => r.balance != null) ? <Line label={`Evolución del balance, ${label}`} rows={rows} keys={BALANCE} currency={d.currency} height={250} /> : <p className="py-24 text-center text-soft">Este periodo todavía no ha comenzado</p>
            : <Bars label={`Ingresos y gastos, ${label}`} rows={rows} keys={FLOW} currency={d.currency} height={250} />}
        </div>
        <dl className="col-span-full grid grid-cols-3 divide-x divide-line border-t border-line max-[640px]:grid-cols-1 max-[640px]:divide-x-0 max-[640px]:divide-y">
          {([["Ingresos", c.income, p.income, true, "text-pos"], ["Gastos", c.expense, p.expense, false, "text-neg"], ["Diferencia", c.net, p.net, true, c.net.minor < 0 ? "text-neg" : "text-ink"]] as const).map(([name, now, before, up, tone]) => (
            <div key={name} className="px-5 py-3.5">
              <dt className="text-soft">{name} <span className="text-faint">en {label.toLowerCase()}</span></dt>
              <dd className={cx("num text-xl font-semibold", tone)}><Count value={now.minor} format={(n) => f.money(n)} /></dd>
              <dd><Delta now={now} before={before} goodUp={up} /></dd>
              <MissingRates total={now} />
            </div>
          ))}
        </dl>
      </section>

      <Panel title="Próximos pagos" action={<More to="/calendar">Abrir calendario</More>}>
        {d.upcoming.length ? <DueStrip items={d.upcoming} /> : (
          <p className="flex flex-wrap items-center justify-center gap-3 py-5 text-soft">Sin pagos previstos en 30 días <Button small icon={Plus} onClick={() => open({ kind: "subscription" })}>Añadir suscripción</Button></p>
        )}
      </Panel>

      <div className="grid grid-cols-2 gap-5 max-[1000px]:grid-cols-1">
        <Panel title="Gastos por categoría" action={<span className="text-[13px] text-soft">{label}</span>}>
          {d.by_category.length ? <Ranking items={d.by_category} currency={d.currency} onSelect={(id) => navigate(`/transactions?category=${id}`)} /> : <p className="py-8 text-center text-soft">Sin gastos en este periodo</p>}
        </Panel>
        <Panel title="Presupuestos" action={<More to="/budgets">Administrar</More>}>
          {d.budgets.length ? (
            <ul className="space-y-4">
              {d.budgets.slice(0, 6).map((b) => (
                <li key={b.id}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-3">
                    <span className="truncate">{b.category_name}</span>
                    <span className="num text-soft"><span className="font-medium text-ink">{f.money(b.spent_minor, b.currency)}</span> de {f.money(b.amount_minor, b.currency)}</span>
                  </div>
                  <Meter label={`Presupuesto de ${b.category_name}`} percent={b.percent} tone={b.state === "over" ? "neg" : b.state === "warning" ? "warn" : "info"} />
                  <p className={cx("num mt-1 text-[13px]", b.state === "over" ? "text-neg" : b.state === "warning" ? "text-warn" : "text-soft")}>
                    {b.remaining_minor < 0 ? `Superado por ${f.money(-b.remaining_minor, b.currency)}` : `Quedan ${f.money(b.remaining_minor, b.currency)}`}
                  </p>
                </li>
              ))}
            </ul>
          ) : <p className="flex flex-col items-center gap-3 py-6 text-soft">Pon un límite a las categorías donde más gastas <Button small icon={Plus} onClick={() => navigate("/budgets?new=1")}>Crear presupuesto</Button></p>}
        </Panel>
      </div>

      <Panel title="Últimas transacciones" action={<More to="/transactions">Ver historial</More>} flush>
        {d.recent.length ? <TransactionsTable items={d.recent} /> : <Empty icon={ReceiptText} title="Aún no hay movimientos" action={<Button variant="primary" icon={Plus} onClick={() => open({ kind: "transaction" })}>Registrar el primero</Button>} />}
      </Panel>
    </div>
  );
}
