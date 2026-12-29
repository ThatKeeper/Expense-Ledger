import { Download, FileJson, FileSpreadsheet, FilterX, Plus, ReceiptText, Search } from "lucide-react";
import { useDeferredValue, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useDialogs } from "@/app/DialogsContext";
import { usePeriod } from "@/app/PeriodContext";
import { sectionName } from "@/app/sections";
import { Button, Empty, PageHeader, Query, Tabs } from "@/components/ui/basics";
import { FilterSelect } from "@/components/ui/fields";
import { Menu } from "@/components/ui/Menu";
import { MissingRates } from "@/components/ui/Money";
import { Pager, type Sort } from "@/components/ui/Table";
import { useExport } from "@/hooks/useExport";
import { useFormat } from "@/hooks/useFormat";
import { useAccounts, useCategories, useCmd, useCurrencies, useSettings } from "@/services/queries";
import type { RecurringRule, TransactionPage } from "@/types/models";
import { FLOW_LABEL, METHOD_LABEL, SOURCE_LABEL, options, plural } from "@/utils/labels";
import { RecurringTab } from "./RecurringTab";
import { TransactionsTable, type TxSort } from "./TransactionsTable";

const NONE = { type: "", account_id: "", category_id: "", currency: "", payment_method: "", source: "", scope: "" };

export default function TransactionsPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "recurring" ? "recurring" : "list";
  const due = (useCmd<RecurringRule[]>("recurring_list").data ?? []).filter((r) => r.is_due).length;
  const lang = useSettings().data?.section_names;
  return (
    <>
      <PageHeader title={sectionName("/transactions", lang)} />
      <Tabs label="Vista" value={tab} onChange={(t) => setParams(t === "list" ? {} : { tab: t })} items={[{ value: "list", label: "Historial" }, { value: "recurring", label: "Recurrentes", count: due }]} />
      {tab === "list" ? <History key={params.toString()} account={params.get("account") ?? ""} category={params.get("category") ?? ""} /> : <RecurringTab />}
    </>
  );
}

function History({ account, category }: { account: string; category: string }) {
  const { period } = usePeriod();
  const { open } = useDialogs();
  const f = useFormat();
  const exporter = useExport();
  const accounts = useAccounts();
  const categories = useCategories();
  const currencies = useCurrencies();
  // Al llegar desde una cuenta o categoría se muestra todo su historial.
  const [filters, setFilters] = useState({ ...NONE, account_id: account, category_id: category, scope: account || category ? "all" : "" });
  const [text, setText] = useState("");
  const search = useDeferredValue(text);
  const [sort, setSort] = useState<Sort<TxSort>>({ key: "date", desc: true });
  const [page, setPage] = useState(0);
  const { scope, ...rest } = filters;
  const range = scope === "all" ? {} : { from: period.from, to: period.to };
  const filter = { ...rest, ...range, search, sort: sort.key, is_desc: sort.desc };
  const key = JSON.stringify(filter);
  useEffect(() => setPage(0), [key]);
  const q = useCmd<TransactionPage>("transactions_list", { ...filter, page, page_size: 25 });
  const active = !!text || Object.values(filters).some(Boolean);
  const set = (k: keyof typeof NONE) => (v: string) => setFilters((x) => ({ ...x, [k]: v }));
  const save = (format: "csv" | "json") => exporter.save({ what: "transactions", format, filter });

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2" role="search" aria-label="Filtros">
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute top-2.5 left-2.5 text-faint" aria-hidden />
          <input type="search" aria-label="Buscar movimientos" placeholder="Descripción, nota o cuenta" className="control !w-56 !pl-8" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <FilterSelect label="Fechas" value={filters.scope} onValue={set("scope")} empty="Periodo elegido" options={[{ value: "all", label: "Todas las fechas" }]} />
        <FilterSelect label="Tipo" value={filters.type} onValue={set("type")} empty="Todos los tipos" options={options(FLOW_LABEL)} />
        <FilterSelect label="Cuenta" value={filters.account_id} onValue={set("account_id")} empty="Todas las cuentas" options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
        <FilterSelect label="Categoría" value={filters.category_id} onValue={set("category_id")} empty="Todas las categorías"
          options={[{ value: "none", label: "Sin categoría" }, ...categories.map((c) => ({ value: c.id, label: c.name === "Otros" ? `Otros (${c.kind === "income" ? "ingresos" : "gastos"})` : c.name }))]} />
        <FilterSelect label="Método de pago" value={filters.payment_method} onValue={set("payment_method")} empty="Todos los métodos" options={options(METHOD_LABEL)} />
        <FilterSelect label="Origen" value={filters.source} onValue={set("source")} empty="Todos los orígenes" options={options(SOURCE_LABEL)} />
        <FilterSelect label="Moneda" value={filters.currency} onValue={set("currency")} empty="Todas las monedas" options={currencies.map((c) => ({ value: c.code, label: c.code }))} />
        {active && <Button variant="ghost" icon={FilterX} onClick={() => { setFilters(NONE); setText(""); }}>Quitar filtros</Button>}
        <div className="ml-auto"><Menu trigger={(p) => <Button icon={Download} busy={exporter.busy} {...p}>Exportar</Button>} items={[{ label: "CSV", icon: FileSpreadsheet, onSelect: () => void save("csv") }, { label: "JSON", icon: FileJson, onSelect: () => void save("json") }]} /></div>
      </div>
      <Query q={q}>{(d) => (
        <section className="panel">
          <div className="border-b border-line px-4 py-3">
            <p className="num flex flex-wrap gap-x-6 gap-y-1 text-soft">
              <span>{plural(d.count, "movimiento", "movimientos")}</span>
              <span>Ingresos <strong className="font-medium text-pos">{f.money(d.income.minor)}</strong></span>
              <span>Gastos <strong className="font-medium text-neg">{f.money(d.expense.minor)}</strong></span>
            </p>
            <MissingRates total={{ missing: [...new Set([...d.income.missing, ...d.expense.missing])] }} />
          </div>
          {d.items.length === 0 ? (
            <Empty icon={ReceiptText} title={active ? "Ningún movimiento coincide" : "Sin movimientos en este periodo"}
              action={active ? <Button onClick={() => { setFilters(NONE); setText(""); }}>Quitar filtros</Button> : <Button variant="primary" icon={Plus} onClick={() => open({ kind: "transaction" })}>Registrar movimiento</Button>}>
              {active ? "Prueba con menos filtros o con todas las fechas." : "Registra un ingreso, un gasto o una transferencia, o cambia de periodo."}
            </Empty>
          ) : <TransactionsTable items={d.items} sort={sort} onSort={setSort} />}
          <Pager page={page} pageSize={d.page_size} count={d.count} onPage={setPage} />
        </section>
      )}</Query>
    </>
  );
}
