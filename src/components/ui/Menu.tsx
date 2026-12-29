import type { LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { cx } from "./basics";
import { Exit } from "./motion";

/** Cierra al pulsar fuera o con Escape. */
export function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return { open, setOpen, ref };
}

export interface MenuItem {
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  danger?: boolean;
  /** Atajo que hace lo mismo, p. ej. «Alt+G». */
  hint?: string;
}
/** Se coloca con posición fija para no quedar recortado por tablas con desplazamiento. */
export function Menu({ trigger, items }: { trigger: (p: { onClick: () => void; "aria-expanded": boolean; "aria-haspopup": "menu" }) => ReactNode; items: MenuItem[] }) {
  const { open, setOpen, ref } = usePopover();
  const [pos, setPos] = useState<CSSProperties>({});
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("resize", close);
    document.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("resize", close);
      document.removeEventListener("scroll", close, true);
    };
  }, [open, setOpen]);
  /** Flechas, Inicio y Fin recorren las opciones. */
  function move(e: ReactKeyboardEvent) {
    const all = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    if (!all.length) return;
    const i = all.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: (i + 1) % all.length, ArrowUp: i <= 0 ? all.length - 1 : i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    all[to]!.focus();
  }
  function toggle() {
    const r = ref.current?.getBoundingClientRect();
    if (r) {
      const up = r.bottom + items.length * 34 + 16 > window.innerHeight;
      setPos({ right: window.innerWidth - r.right, ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) });
    }
    setOpen(!open);
  }
  return (
    <div ref={ref} className="relative inline-block" onClick={(e) => e.stopPropagation()} onKeyDown={move}>
      {trigger({ onClick: toggle, "aria-expanded": open, "aria-haspopup": "menu" })}
      {open && (
        <div role="menu" style={pos} className={cx("pop fixed z-40 min-w-48 rounded-lg border border-line bg-raised p-1 shadow-xl", pos.bottom !== undefined && "pop-up")}>
          <Exit />
          {items.map((i) => (
            <button key={i.label} type="button" role="menuitem" onClick={() => { setOpen(false); i.onSelect(); }}
              className={cx("flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left font-normal hover:bg-surface", i.danger && "text-neg")}>
              <i.icon size={16} aria-hidden /> {i.label}
              {i.hint && <span className="ml-auto pl-4 text-xs text-faint" aria-hidden>{i.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
