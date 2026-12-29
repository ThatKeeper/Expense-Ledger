import { CalendarDays, PiggyBank, ReceiptText, Repeat, Search, Tag, Wallet, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useDialogs } from "@/app/DialogsContext";
import { cx } from "@/components/ui/basics";
import { usePopover } from "@/components/ui/Menu";
import { useFormat } from "@/hooks/useFormat";
import { useCmd } from "@/services/queries";
import type { SearchHit } from "@/types/models";

const KIND: Record<SearchHit["kind"], { label: string; icon: LucideIcon }> = {
  transaction: { label: "Movimiento", icon: ReceiptText }, subscription: { label: "Suscripción", icon: Repeat }, account: { label: "Cuenta", icon: Wallet },
  category: { label: "Categoría", icon: Tag }, goal: { label: "Objetivo", icon: PiggyBank }, event: { label: "Evento", icon: CalendarDays },
};

export function GlobalSearch() {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const { open, setOpen, ref } = usePopover();
  const input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const dialogs = useDialogs();
  const f = useFormat();
  const hits = useCmd<SearchHit[]>("search", { query }, query.trim().length > 1).data ?? [];

  useEffect(() => {
    const t = setTimeout(() => { setQuery(text); setIndex(0); }, 150);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  function go(h: SearchHit) {
    setOpen(false);
    setText("");
    input.current?.blur();
    if (h.kind === "transaction") dialogs.open({ kind: "transaction-detail", id: h.id });
    else if (h.kind === "subscription") dialogs.open({ kind: "subscription-detail", id: h.id });
    else if (h.kind === "account") navigate(`/transactions?account=${h.id}`);
    else if (h.kind === "category") navigate(`/transactions?category=${h.id}`);
    else if (h.kind === "goal") navigate(`/savings?id=${h.id}`);
    else navigate(`/calendar?date=${h.date}`);
  }
  function key(e: KeyboardEvent) {
    if (e.key === "ArrowDown") setIndex((i) => Math.min(i + 1, hits.length - 1));
    else if (e.key === "ArrowUp") setIndex((i) => Math.max(i - 1, 0));
    else if (e.key === "Enter" && hits[index]) go(hits[index]);
    else return;
    e.preventDefault();
  }
  const show = open && query.trim().length > 1;
  return (
    <div ref={ref} className="relative min-w-0 flex-1 basis-40">
      <Search size={16} className="pointer-events-none absolute top-2.5 left-2.5 text-faint" aria-hidden />
      <input ref={input} type="search" role="combobox" aria-expanded={show} aria-controls="resultados" aria-label="Buscar en Finance Desk" placeholder="Buscar (Ctrl+K)" className="control max-w-sm !pl-8"
        value={text} onChange={(e) => { setText(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={key} />
      {show && (
        <div id="resultados" role="listbox" className="absolute top-full left-0 z-40 mt-1 max-h-[60vh] w-[min(460px,80vw)] overflow-y-auto rounded-lg border border-line bg-raised p-1 shadow-xl">
          {hits.length === 0 && <p className="px-3 py-3 text-soft">Sin resultados para «{query.trim()}»</p>}
          {hits.map((h, i) => {
            const k = KIND[h.kind];
            return (
              <button key={`${h.kind}${h.id}`} type="button" role="option" aria-selected={i === index} onMouseEnter={() => setIndex(i)} onClick={() => go(h)}
                className={cx("flex w-full items-center gap-3 rounded-md px-3 py-2 text-left", i === index && "bg-surface")}>
                <k.icon size={16} className="shrink-0 text-faint" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{h.title}</span>
                  <span className="block truncate text-xs text-soft">{k.label}{h.date && `, ${f.date(h.date)}`}{h.kind === "transaction" && h.subtitle && `, ${h.subtitle}`}</span>
                </span>
                {h.amount_minor != null && h.currency && <span className="num shrink-0 text-soft">{f.money(h.amount_minor, h.currency)}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
