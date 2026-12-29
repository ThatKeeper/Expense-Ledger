import { useId, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { lookOf } from "./autoIcon";
import { Glyph, cx } from "./basics";
import { BRANDS } from "./brands";
import { COLORS, ICONS } from "./icons";

interface Base {
  label: ReactNode;
  error?: string;
  hint?: ReactNode;
  className?: string;
}
function Wrap({ id, label, error, hint, className, children }: Base & { id: string; children: ReactNode }) {
  return (
    <div className={cx("min-w-0", className)}>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-soft">{label}</label>
      {children}
      {error ? <p id={`${id}-msg`} role="alert" className="mt-1 text-[13px] text-neg">{error}</p> : hint && <p id={`${id}-msg`} className="mt-1 text-[13px] text-faint">{hint}</p>}
    </div>
  );
}
const aria = (id: string, p: Base) => ({ id, "aria-invalid": !!p.error, "aria-describedby": p.error || p.hint ? `${id}-msg` : undefined });

type TextProps = Base & Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & { value: string; onValue: (v: string) => void };
export function TextField({ label, error, hint, className, onValue, ...rest }: TextProps) {
  const id = useId();
  const base = { label, error, hint, className };
  return <Wrap id={id} {...base}><input {...aria(id, base)} autoComplete="off" className="control" onChange={(e) => onValue(e.target.value)} {...rest} /></Wrap>;
}

export function AmountField({ symbol, ...rest }: TextProps & { symbol: string }) {
  const id = useId();
  const { label, error, hint, className, onValue, ...input } = rest;
  const base = { label, error, hint, className };
  return (
    <Wrap id={id} {...base}>
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-faint">{symbol}</span>
        <input {...aria(id, base)} inputMode="decimal" autoComplete="off" className="control num text-right" style={{ paddingLeft: 14 + symbol.length * 9 }} placeholder="0.00" onChange={(e) => onValue(e.target.value)} {...input} />
      </div>
    </Wrap>
  );
}

export function TextArea({ label, error, hint, className, value, onValue, rows = 2 }: Base & { value: string; onValue: (v: string) => void; rows?: number }) {
  const id = useId();
  const base = { label, error, hint, className };
  return <Wrap id={id} {...base}><textarea {...aria(id, base)} rows={rows} className="control" value={value} onChange={(e) => onValue(e.target.value)} /></Wrap>;
}

export interface Option {
  value: string;
  label: string;
}
type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "value"> & { value: string; onValue: (v: string) => void; options: Option[]; empty?: string };
function RawSelect({ value, onValue, options, empty, className, ...rest }: SelectProps) {
  return (
    <select className={cx("control", className)} value={value} onChange={(e) => onValue(e.target.value)} {...rest}>
      {empty !== undefined && <option value="">{empty}</option>}
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
export function SelectField({ label, error, hint, className, ...rest }: Base & SelectProps) {
  const id = useId();
  const base = { label, error, hint, className };
  return <Wrap id={id} {...base}><RawSelect {...aria(id, base)} {...rest} /></Wrap>;
}
/** Selector compacto para barras de filtros. */
export function FilterSelect({ label, ...rest }: SelectProps & { label: string }) {
  return <RawSelect aria-label={label} title={label} {...rest} className={cx("!w-auto max-w-52", rest.value && "!border-info", rest.className)} />;
}

export function Toggle({ label, hint, checked, onChange, disabled }: { label: ReactNode; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 py-1.5">
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <span className="block">{label}</span>
        {hint && <span className="block text-[13px] text-faint">{hint}</span>}
      </label>
      <button id={id} type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cx("relative h-6 w-10 shrink-0 rounded-full transition-colors disabled:opacity-50", checked ? "bg-accent" : "bg-line")}>
        <span className={cx("absolute top-0.5 left-0.5 size-5 rounded-full bg-white transition-transform", checked && "translate-x-4")} />
      </button>
    </div>
  );
}

/** Con `auto` ofrece el icono según el nombre y los logotipos de servicios conocidos. */
export function LookPicker({ color, icon, onColor, onIcon, auto }: { color: string; icon: string; onColor: (c: string) => void; onIcon: (i: string) => void; auto?: { name: string; fallback: string } }) {
  const [find, setFind] = useState("");
  const suggested = auto && lookOf({ name: auto.name, icon: "auto", fallback: auto.fallback });
  const brands = BRANDS.filter((b) => b.name.toLowerCase().includes(find.trim().toLowerCase()));
  return (
    <fieldset className="col-span-full">
      <legend className="mb-1.5 text-[13px] font-medium text-soft">Color e icono</legend>
      {auto && (
        <div className="mb-3 flex items-center gap-3">
          <Glyph icon={icon} color={color} name={auto.name} fallback={auto.fallback} size={40} />
          <button type="button" aria-pressed={icon === "auto"} onClick={() => onIcon("auto")} className={cx("rounded-md px-2.5 py-1.5 text-left transition-colors", icon === "auto" ? "bg-raised ring-1 ring-info" : "text-soft hover:bg-raised")}>
            <span className="block font-medium">Automático según el nombre</span>
            <span className="block text-[13px] text-soft">{suggested?.brand ? `Reconocido como ${suggested.brand.name}` : "Escribe el nombre del servicio, por ejemplo Netflix"}</span>
          </button>
        </div>
      )}
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        {COLORS.map((c, i) => (
          <button key={c} type="button" aria-label={`Color ${i + 1}`} aria-pressed={c === color} onClick={() => onColor(c)}
            className={cx("size-7 rounded-md ring-offset-2 ring-offset-surface", c === color && "ring-2 ring-ink")} style={{ background: c }} />
        ))}
        <input type="color" aria-label="Color personalizado" title="Color personalizado" value={color} onChange={(e) => onColor(e.target.value)} className="h-7 w-9 rounded-md bg-transparent" />
      </div>
      <div className="flex flex-wrap gap-1">
        {Object.entries(ICONS).map(([k, Icon]) => (
          <button key={k} type="button" aria-label={`Icono ${k}`} aria-pressed={k === icon} onClick={() => onIcon(k)}
            className={cx("grid size-8 place-items-center rounded-md", k === icon ? "bg-raised text-ink ring-1 ring-info" : "text-faint hover:bg-raised hover:text-ink")}>
            <Icon size={16} aria-hidden />
          </button>
        ))}
      </div>
      {auto && (
        <details className="mt-2" open={icon.startsWith("brand-")}>
          <summary className="text-[13px] text-soft hover:text-ink">Elegir un logotipo</summary>
          <input className="control mt-2 max-w-60" aria-label="Buscar logotipo" placeholder="Buscar logotipo" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
          <div className="mt-2 flex max-h-36 flex-wrap gap-1.5 overflow-y-auto p-0.5">
            {brands.map((b) => (
              <button key={b.key} type="button" title={b.name} aria-label={b.name} aria-pressed={icon === `brand-${b.key}`} onClick={() => onIcon(`brand-${b.key}`)}
                className={cx("rounded-[9px] transition-transform hover:scale-110", icon === `brand-${b.key}` && "ring-2 ring-info ring-offset-1 ring-offset-surface")}><Glyph icon={`brand-${b.key}`} size={30} /></button>
            ))}
            {brands.length === 0 && <p className="text-[13px] text-soft">Ningún logotipo coincide</p>}
          </div>
        </details>
      )}
    </fieldset>
  );
}

export function FormError({ children }: { children?: string }) {
  return children ? <p role="alert" className="mt-4 rounded-lg bg-neg/12 px-3 py-2 text-neg">{children}</p> : null;
}
