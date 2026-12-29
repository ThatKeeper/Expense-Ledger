import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { IconButton, cx } from "./basics";

export interface Sort<K extends string> {
  key: K;
  desc: boolean;
}
export function SortHead<K extends string>({ k, sort, onSort, children, right }: { k: K; sort: Sort<K>; onSort: (s: Sort<K>) => void; children: ReactNode; right?: boolean }) {
  const on = sort.key === k;
  const Arrow = sort.desc ? ArrowDown : ArrowUp;
  return (
    <th aria-sort={on ? (sort.desc ? "descending" : "ascending") : "none"} className={cx(right && "!text-right")}>
      <button type="button" onClick={() => onSort({ key: k, desc: on ? !sort.desc : right ?? false })} className={cx("inline-flex items-center gap-1 hover:text-ink", on && "text-ink")}>
        {children}
        <Arrow size={13} aria-hidden className={cx(!on && "invisible")} />
      </button>
    </th>
  );
}

/** Ordena una lista en memoria por la clave elegida. */
export function useSorted<T, K extends string>(rows: T[], initial: Sort<NoInfer<K>>, by: Record<K, (r: T) => string | number>) {
  const [sort, setSort] = useState<Sort<K>>(initial);
  const sorted = useMemo(() => {
    const f = by[sort.key];
    return [...rows].sort((a, b) => {
      const [x, y] = [f(a), f(b)];
      const c = typeof x === "string" ? x.localeCompare(String(y), "es") : x - Number(y);
      return sort.desc ? -c : c;
    });
    // `by` se define en línea; solo importan los datos y la clave.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort]);
  return { sorted, sort, setSort };
}

export function Pager({ page, pageSize, count, onPage }: { page: number; pageSize: number; count: number; onPage: (p: number) => void }) {
  if (count <= pageSize) return null;
  const last = Math.ceil(count / pageSize) - 1;
  return (
    <nav aria-label="Paginación" className="flex items-center justify-end gap-2 border-t border-line px-4 py-2 text-soft">
      <span className="num">{page * pageSize + 1}–{Math.min(count, (page + 1) * pageSize)} de {count}</span>
      <IconButton icon={ChevronLeft} label="Página anterior" disabled={page === 0} onClick={() => onPage(page - 1)} />
      <IconButton icon={ChevronRight} label="Página siguiente" disabled={page >= last} onClick={() => onPage(page + 1)} />
    </nav>
  );
}
