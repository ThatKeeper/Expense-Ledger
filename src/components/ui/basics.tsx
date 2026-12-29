import { CircleAlert, LoaderCircle, type LucideIcon } from "lucide-react";
import { type ButtonHTMLAttributes, type ReactNode } from "react";
import type { ApiError } from "@/services/api";
import { inkOn, lookOf } from "./autoIcon";
import { iconFor } from "./icons";
import { Slider } from "./motion";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

const VARIANTS = {
  primary: "bg-accent text-on-accent hover:brightness-110",
  secondary: "bg-raised text-ink hover:brightness-110 light:hover:brightness-95",
  ghost: "text-soft hover:bg-raised hover:text-ink",
  danger: "bg-[#c23b40] text-white hover:brightness-110",
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANTS;
  icon?: LucideIcon;
  busy?: boolean;
  small?: boolean;
}
export function Button({ variant = "secondary", icon: Icon, busy, small, className, children, disabled, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || busy}
      className={cx("inline-flex shrink-0 items-center justify-center gap-2 rounded-[7px] font-medium whitespace-nowrap transition-[filter,scale,background-color,color] active:not-disabled:scale-[0.97] disabled:opacity-50", small ? "h-8 px-2.5 text-[13px]" : "h-9 px-3.5", VARIANTS[variant], className)}
      {...rest}
    >
      {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : Icon && <Icon size={16} aria-hidden />}
      {children}
    </button>
  );
}

export function IconButton({ icon: Icon, label, className, size = 17, ...rest }: { icon: LucideIcon; label: string; size?: number } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-label={label} title={label} className={cx("inline-grid size-8 shrink-0 place-items-center rounded-[7px] text-soft transition-[scale,background-color,color] hover:bg-raised hover:text-ink active:not-disabled:scale-90 disabled:opacity-40", className)} {...rest}>
      <Icon size={size} aria-hidden />
    </button>
  );
}

/**
 * Icono sobre un fondo tenue del color elegido. Con `icon="auto"` lo decide el nombre: el
 * logotipo del servicio si es conocido, un icono por palabra clave o, si no, `fallback`.
 */
export function Glyph({ icon, color, size = 32, name, fallback }: { icon?: string | null; color?: string | null; size?: number; name?: string | null; fallback?: string | null }) {
  const look = lookOf({ name, icon, fallback });
  const radius = Math.round(size * 0.25);
  if (look.brand) {
    const { brand: b } = look;
    return (
      <span key={b.key} data-brand={b.key} className="glyph-in grid shrink-0 place-items-center ring-1 ring-ink/12 ring-inset" style={{ width: size, height: size, borderRadius: radius, color: inkOn(b.color), background: b.color }} aria-hidden>
        {b.path ? <svg viewBox="0 0 24 24" width={Math.round(size * 0.58)} height={Math.round(size * 0.58)} fill="currentColor" fillRule={b.evenodd ? "evenodd" : undefined}><path d={b.path} /></svg>
          : <span className="font-bold tracking-tight" style={{ fontSize: Math.round(size * 0.44) }}>{b.name.replace(/[^A-Z0-9+]/g, "").slice(0, 2)}</span>}
      </span>
    );
  }
  const Icon = iconFor(look.icon);
  const c = color ?? "#7c8aa0";
  return (
    <span key={look.icon} className="glyph-in grid shrink-0 place-items-center" style={{ width: size, height: size, borderRadius: radius, color: c, background: `color-mix(in srgb, ${c} 17%, transparent)` }} aria-hidden>
      <Icon size={Math.round(size * 0.52)} />
    </span>
  );
}

const TONES = {
  neutral: "text-soft bg-raised",
  pos: "text-pos bg-pos/12",
  neg: "text-neg bg-neg/12",
  info: "text-info bg-info/12",
  warn: "text-warn bg-warn/12",
};
export type Tone = keyof typeof TONES;
export function Badge({ tone = "neutral", icon: Icon, children }: { tone?: Tone; icon?: LucideIcon; children: ReactNode }) {
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap", TONES[tone])}>
      {Icon && <Icon size={12} aria-hidden />}
      {children}
    </span>
  );
}

export function Panel({ title, action, children, className, flush }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={cx("panel flex min-w-0 flex-col", className)}>
      {title && (
        <header className="flex min-h-12 items-center justify-between gap-3 px-4 pt-2">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          {action}
        </header>
      )}
      <div className={cx("min-w-0 flex-1", !flush && "p-4", !flush && !!title && "pt-2")}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, description, children }: { title: string; description?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.01em]">{title}</h1>
        {description && <p className="mt-1 max-w-[70ch] text-soft">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function Empty({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <Icon size={26} className="mb-3 text-faint" aria-hidden />
      <p className="font-medium">{title}</p>
      {children && <p className="mt-1 max-w-[46ch] text-soft">{children}</p>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function Loading({ label = "Cargando" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-12 text-soft">
      <LoaderCircle size={18} className="animate-spin" aria-hidden /> {label}
    </div>
  );
}

export function Failure({ error }: { error: ApiError | null }) {
  return (
    <div role="alert" className="panel flex items-start gap-3 p-4">
      <CircleAlert size={18} className="mt-0.5 shrink-0 text-neg" aria-hidden />
      <div>
        <p className="font-medium">No se pudieron cargar los datos</p>
        <p className="selectable text-soft">{error?.message}</p>
      </div>
    </div>
  );
}

/** Resuelve carga y error de una consulta antes de pintar su contenido. */
export function Query<T>({ q, children }: { q: { data?: T; error: ApiError | null }; children: (data: T) => ReactNode }) {
  if (q.data !== undefined) return <>{children(q.data)}</>;
  return q.error ? <Failure error={q.error} /> : <Loading />;
}

export function Meter({ percent, tone = "info", color, label }: { percent: number; tone?: "info" | "pos" | "warn" | "neg"; color?: string; label: string }) {
  const p = Math.max(0, Math.min(100, percent));
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={Math.round(percent)} aria-valuemin={0} aria-valuemax={100} className="h-2 w-full overflow-hidden rounded-full bg-raised">
      <div className="grow-x h-full rounded-full transition-[width,background-color] duration-500" style={{ width: `${p}%`, background: color ?? `var(--${tone})` }} />
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { value: T; label: string; count?: number }[]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="relative mb-4 flex gap-1 overflow-x-auto border-b border-line">
      <Slider active={value} className="border-b-2 border-info" />
      {items.map((i) => (
        <button key={i.value} role="tab" type="button" aria-selected={value === i.value} onClick={() => onChange(i.value)}
          className={cx("shrink-0 px-3 py-2 font-medium whitespace-nowrap transition-colors", value === i.value ? "text-ink" : "text-soft hover:text-ink")}>
          {i.label}
          {!!i.count && <span className="num ml-1.5 rounded bg-raised px-1.5 text-xs text-soft">{i.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Grupo de opciones excluyentes en una sola línea. */
export function Segmented<T extends string>({ value, onChange, items, label, className }: { value: T; onChange: (v: T) => void; items: { value: T; label: string }[]; label: string; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cx("relative inline-flex rounded-lg bg-bg p-0.5 ring-1 ring-line", className)}>
      <Slider active={value} className="rounded-md bg-raised" />
      {items.map((i) => (
        <button key={i.value} type="button" role="radio" aria-checked={value === i.value} onClick={() => onChange(i.value)}
          className={cx("relative h-8 flex-1 rounded-md px-3 text-[13px] font-medium whitespace-nowrap transition-colors", value === i.value ? "text-ink" : "text-soft hover:text-ink")}>
          {i.label}
        </button>
      ))}
    </div>
  );
}
