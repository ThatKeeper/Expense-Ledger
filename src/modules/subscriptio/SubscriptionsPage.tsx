import { Check, Plus, ReceiptText, Repeat, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Count } from "@/components/ui/motion";
import { useDialogs } from "@/app/DialogsContext";
import { usePeriod } from "@/app/PeriodContext";
import { sectionName } from "@/app/sections";
import { Bars, Ranking } from "@/components/charts/charts";
import { Button, Empty, Glyph, PageHeader, Panel, Query, Tabs } from "@/components/ui/basics";
import { FilterSelect } from "@/components/ui/fields";
import { MissingRates } from "@/components/ui/Money";
import { SortHead, useSorted } from "@/components/ui/Table";
import { useFormat } from "@/hooks/useFormat";
import { usePeriodLabel } from "@/layouts/PeriodPicker";
import { useCategories, useCmd, useSettings } from "@/services/queries";
import type { Payment, Subscription, SubscriptionsDashboard } from "@/types/models";
import { monthName, relativeDay, shortMonth } from "@/utils/dates";
import { frequencyLabel, options, plural } from "@/utils/labels";
import { useSubscriptionActions } from "./actions";
import { PaymentsTable } from "./PaymentsTable";
import { STATUS_LABEL, StatusBadge } from "./status";

type Tab = "summary" | "list" | "history";

export default function SubscriptionsPage() {
  const [params, setParams] = useSearchParams();
  const { open } = useDialogs();
  const lang = useSettings().data?.section_names;
  const subs = useCmd<Subscription[]>("subscriptions_list");
  const tab = (params.get("tab") as Tab | null) ?? "summary";
  const id = params.get("id");
  useEffect(() => {
    if (!id) return;
    open({ kind: "subscription-detail", id });
    setParams({}, { replace: true });
  }, [id, open, setParams]);
  const add = <Button variant="primary" icon={Plus} onClick={() => open({ kind: "subscription" })}>Nueva suscripción</Button>;
  return (
    <>
      <PageHeader title={sectionName("/subscriptions", lang)}>{!!subs.data?.length && add}</PageHeader>
      <Query q={subs}>{(list) => list.length === 0 ? (
        <Panel><Empty icon={Repeat} title="Añade tu primera suscripción" action={add}>Controla cuánto pagas cada mes, cuándo se renueva cada servicio y registra sus pagos como gastos.</Empty></Panel>
      ) : (
        <>
          <Tabs label="Vista de suscripciones" value={tab} onChange={(t) => setParams(t === "summary" ? {} : { tab: t })} items={[{ value: "summary", label: "Resumen" }, { value: "list", label: "Todas", count: list.length }, { value: "history", label: "Pagos" }]} />
          {tab === "summary" ? <Summary /> : tab === "list" ? <List list={list} /> : <History />}
        </>
      )}</Query>
    </>
  );
}

function DueRow({ s }: { s: Subscription }) {
  const f = useFormat();
  const a = useSubscriptionActions();
  const { open } = useDialogs();
  return (
    <li className="flex items-center gap-3 py-2">
      <Glyph icon={s.icon} name={s.name} fallback="repeat" color={s.color} />
      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => open({ kind: "subscription-detail", id: s.id })}>
        <span className="block truncate font-medium">{s.name}</span>
        <span className="block text-[13px] text-soft">{f.date(s.next_due_date)}, {relativeDay(s.next_due_date)}{s.pending_cycles > 1 && `, ${s.pending_cycles} pendientes`}</span>
      </button>
      <span className="num font-medium whitespace-nowrap">{f.money(s.price_minor, s.currency)}</span>
      <Button small icon={Check} aria-label={`Pagar ${s.name}`} onClick={() => a.pay(s)}>Pagar</Button>
    </li>
  );
}

function Summary() {
  const { period } = usePeriod();
  const label = usePeriodLabel()(period);
  const f = useFormat();
  const q = useCmd<SubscriptionsDashboard>("subscriptions_dashboard", { from: period.from, to: period.to });
  return (
    <Query q={q}>{(d) => {
      const diff = d.paid.minor - d.paid_previous.minor;
      return (
        <div className="space-y-5">
          <section className="panel p-5">
            <dl className="grid grid-cols-[1.3fr_1fr_1fr_1fr] gap-6 max-[1000px]:grid-cols-2">
              <div><dt className="text-soft">Coste mensual estimado</dt><dd className="num text-[28px] leading-tight font-semibold tracking-[-0.02em]"><Count value={d.monthly.minor} format={(n) => f.money(n)} /></dd><dd className="num mt-1 text-soft">{f.money(d.annual.minor)} al año</dd></div>
              <div><dt className="text-soft">Activas</dt><dd className="num text-xl font-semibold">{d.active_count}</dd>{d.paused_count > 0 && <dd className="text-[13px] text-soft">{plural(d.paused_count, "en pausa", "en pausa")}</dd>}</div>
              <div><dt className="text-soft">Pagos pendientes</dt><dd className={`num text-xl font-semibold ${d.pending_count ? "text-neg" : ""}`}>{d.pending_count}</dd><dd className="text-[13px] text-soft">{d.expired.length ? plural(d.expired.length, "suscripción vencida", "suscripciones vencidas") : "Al día"}</dd></div>
              <div><dt className="text-soft">Pagado en {label.toLowerCase()}</dt><dd className="num text-xl font-semibold"><Count value={d.paid.minor} format={(n) => f.money(n)} /></dd><dd className="num text-[13px] text-soft">{diff === 0 ? "Igual que en el periodo anterior" : `${f.money(Math.abs(diff))} ${diff > 0 ? "más" : "menos"} que en el periodo anterior`}</dd></div>
            </dl>
            <MissingRates total={d.monthly} />
          </section>
          <div className="grid grid-cols-2 gap-5 max-[1000px]:grid-cols-1">
            <Panel title="Próximos vencimientos">
              {d.expired.length + d.upcoming.length === 0 ? <p className="py-6 text-center text-soft">Sin vencimientos en los próximos 30 días</p> : (
                <>
                  {d.expired.length > 0 && <><h3 className="text-[13px] font-medium text-neg">Vencidas</h3><ul className="mb-3">{d.expired.map((s) => <DueRow key={s.id} s={s} />)}</ul></>}
                  {d.upcoming.length > 0 && <><h3 className="text-[13px] font-medium text-soft">Próximos 30 días</h3><ul>{d.upcoming.map((s) => <DueRow key={s.id} s={s} />)}</ul></>}
                </>
              )}
            </Panel>
            <Panel title="Pagos de los últimos 12 meses">
              {d.history.some((h) => h.minor) ? <Bars label="Pagos de suscripciones por mes" currency={d.currency} height={240} keys={[{ key: "paid", label: "Pagado", tone: "info" }]} rows={d.history.map((h) => ({ label: shortMonth(`${h.month}-01`), title: monthName(`${h.month}-01`), paid: h.minor }))} /> : <p className="py-6 text-center text-soft">Aún no hay pagos registrados</p>}
            </Panel>
            <Panel title="Coste mensual por categoría">{d.by_category.length ? <Ranking items={d.by_category} currency={d.currency} /> : <p className="py-6 text-center text-soft">Sin suscripciones activas</p>}</Panel>
            <Panel title="Más costosas al mes">{d.top.length ? <Ranking items={d.top} currency={d.currency} /> : <p className="py-6 text-center text-soft">Sin suscripciones activas</p>}</Panel>
          </div>
          <Panel title="Historial reciente" flush>{d.recent.length ? <PaymentsTable items={d.recent} withName /> : <Empty icon={ReceiptText} title="Todavía no hay pagos registrados" />}</Panel>
        </div>
      );
    }}</Query>
  );
}

function List({ list }: { list: Subscription[] }) {
  const f = useFormat();
  const { open } = useDialogs();
  const categories = useCategories("expense");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [text, setText] = useState("");
  const q = text.trim().toLocaleLowerCase("es");
  const shown = list.filter((s) => (!status || s.effective_status === status) && (!category || s.category_id === category) && (!q || `${s.name} ${s.provider ?? ""}`.toLocaleLowerCase("es").includes(q)));
  const { sorted, sort, setSort } = useSorted(shown, { key: "next", desc: false }, { name: (s) => s.name, next: (s) => (s.status === "cancelled" ? `9${s.next_due_date}` : s.next_due_date), price: (s) => s.monthly_converted_minor ?? s.monthly_minor, status: (s) => STATUS_LABEL[s.effective_status] });
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative"><Search size={15} className="pointer-events-none absolute top-2.5 left-2.5 text-faint" aria-hidden /><input type="search" aria-label="Buscar suscripciones" placeholder="Nombre o proveedor" className="control !w-56 !pl-8" value={text} onChange={(e) => setText(e.target.value)} /></div>
        <FilterSelect label="Estado" value={status} onValue={setStatus} empty="Todos los estados" options={options(STATUS_LABEL)} />
        <FilterSelect label="Categoría" value={category} onValue={setCategory} empty="Todas las categorías" options={categories.map((c) => ({ value: c.id, label: c.name }))} />
      </div>
      <section className="panel overflow-x-auto">
        {sorted.length === 0 ? <Empty icon={Repeat} title="Ninguna suscripción coincide" /> : (
          <table className="data-table min-w-[720px]">
            <thead><tr><SortHead k="name" sort={sort} onSort={setSort}>Suscripción</SortHead><SortHead k="status" sort={sort} onSort={setSort}>Estado</SortHead><SortHead k="next" sort={sort} onSort={setSort}>Próximo cobro</SortHead><th>Cuenta</th><th className="!text-right">Precio</th><SortHead k="price" sort={sort} onSort={setSort} right>Al mes</SortHead></tr></thead>
            <tbody>
              {sorted.map((s) => (
                <tr key={s.id} className="row-hover cursor-pointer" onClick={() => open({ kind: "subscription-detail", id: s.id })}>
                  <td><span className="flex items-center gap-3"><Glyph icon={s.icon} name={s.name} fallback="repeat" color={s.color} /><span className="min-w-0"><button type="button" className="block font-medium">{s.name}</button><span className="block text-[13px] text-soft">{s.category_name ?? "Sin categoría"}</span></span></span></td>
                  <td><StatusBadge status={s.effective_status} /></td>
                  <td className="num whitespace-nowrap">{s.status === "cancelled" ? "–" : f.date(s.next_due_date)}</td>
                  <td className="text-soft">{s.account_name}</td>
                  <td className="num text-right whitespace-nowrap">{f.money(s.price_minor, s.currency)}<span className="block text-xs text-soft">{frequencyLabel(s)}</span></td>
                  <td className="num text-right whitespace-nowrap">{f.money(s.monthly_minor, s.currency)}{s.currency !== f.primary && s.monthly_converted_minor != null && <span className="block text-xs text-faint">≈ {f.money(s.monthly_converted_minor)}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}

function History() {
  const { period } = usePeriod();
  const label = usePeriodLabel()(period);
  const q = useCmd<Payment[]>("payments_list", { from: period.from, to: period.to });
  const [status, setStatus] = useState("");
  return (
    <>
      <div className="mb-3 flex items-center gap-3"><FilterSelect label="Estado del pago" value={status} onValue={setStatus} empty="Todos los estados" options={[{ value: "completed", label: "Completado" }, { value: "skipped", label: "Omitido" }, { value: "voided", label: "Anulado" }]} /><p className="text-soft">Pagos de {label}</p></div>
      <Query q={q}>{(all) => {
        const items = all.filter((p) => !status || p.status === status);
        return <section className="panel">{items.length ? <PaymentsTable items={items} withName /> : <Empty icon={ReceiptText} title="Sin pagos en este periodo">Cambia el periodo en la barra superior para consultar otras fechas.</Empty>}</section>;
      }}</Query>
    </>
  );
}
