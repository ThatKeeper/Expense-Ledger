import { useMemo } from "react";
import { useCurrencies, useSettings } from "@/services/queries";
import { formatDate } from "@/utils/dates";
import { compact, formatMinor, parseMinor } from "@/utils/money";

/** Formato de dinero y fechas según la configuración. */
export function useFormat() {
  const settings = useSettings().data;
  const currencies = useCurrencies();
  return useMemo(() => {
    const nf = settings?.number_format ?? "comma";
    const df = settings?.date_format ?? "dd/mm/yyyy";
    const primary = settings?.primary_currency ?? "DOP";
    const find = (code: string) => currencies.find((c) => c.code === code);
    const decimals = (code: string) => find(code)?.decimals ?? 2;
    return {
      primary,
      decimals,
      symbol: (code: string) => find(code)?.symbol ?? code,
      money(minor: number, code = primary, opts: { sign?: boolean } = {}) {
        const body = (find(code)?.symbol ?? code) + formatMinor(Math.abs(minor), decimals(code), nf);
        return (minor < 0 ? "-" : opts.sign && minor > 0 ? "+" : "") + body;
      },
      axis: (minor: number, code = primary) => compact(minor, decimals(code), nf),
      /** Valor inicial de un campo de importe. */
      input: (minor: number | null | undefined, code: string) => (minor == null ? "" : formatMinor(minor, decimals(code), nf, false)),
      parse: (text: string, code: string) => parseMinor(text, decimals(code), nf),
      date: (iso: string | null | undefined) => (iso ? formatDate(iso, df) : "–"),
      percent(v: number) {
        const s = (Math.round(v * 10) / 10).toString();
        return `${nf === "point" ? s.replace(".", ",") : s} %`;
      },
    };
  }, [settings, currencies]);
}
export type Format = ReturnType<typeof useFormat>;
