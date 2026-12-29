import { TriangleAlert } from "lucide-react";
import { Link } from "react-router-dom";
import { useFormat } from "@/hooks/useFormat";
import type { FlowType, Total } from "@/types/models";
import { cx } from "./basics";

/** Importe de un movimiento con signo y color según su efecto, más su equivalencia. */
export function FlowAmount({ type, minor, currency, converted, className }: { type: FlowType; minor: number; currency: string; converted?: number | null; className?: string }) {
  const f = useFormat();
  return (
    <span className={cx("num inline-block text-right whitespace-nowrap", className)}>
      <span className={cx("font-medium", type === "income" && "text-pos", type === "expense" && "text-neg")}>
        {type === "income" ? "+" : type === "expense" ? "-" : ""}{f.money(minor, currency)}
      </span>
      {converted != null && <span className="block text-xs text-faint">≈ {f.money(converted)}</span>}
    </span>
  );
}

/** Aviso de monedas que un total no incluye por falta de tasa. */
export function MissingRates({ total }: { total: Pick<Total, "missing"> }) {
  if (!total.missing.length) return null;
  return (
    <p className="mt-1 flex items-start gap-1.5 text-[13px] text-warn">
      <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden />
      <span>No incluye {total.missing.join(", ")}: falta una tasa de cambio. <Link to="/settings?tab=currencies" className="underline underline-offset-2">Registrar tasa</Link></span>
    </p>
  );
}
