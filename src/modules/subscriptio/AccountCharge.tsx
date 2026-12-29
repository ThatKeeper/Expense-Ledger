import { AmountField } from "@/components/ui/fields";
import { useFormat } from "@/hooks/useFormat";
import { useCmd } from "@/services/queries";

/** Importe que sale de la cuenta cuando su moneda no es la de la suscripción. */
export function AccountCharge({ amount, currency, accountCurrency, date, value, onValue, error }: { amount: string; currency: string; accountCurrency: string; date: string; value: string; onValue: (v: string) => void; error?: string }) {
  const f = useFormat();
  const minor = f.parse(amount, currency) ?? 0;
  const foreign = currency !== accountCurrency;
  const quote = useCmd<{ minor: number | null }>("convert", { minor, from: currency, to: accountCurrency, date }, foreign && minor > 0 && !!date).data?.minor;
  if (!foreign) return null;
  return <AmountField className="col-span-full" label={`Importe cargado en la cuenta (${accountCurrency})`} symbol={f.symbol(accountCurrency)} value={value} onValue={onValue} error={error}
    hint={quote != null ? `Según la tasa registrada: ${f.money(quote, accountCurrency)}. Déjalo vacío para usarla.` : "Sin tasa registrada: escribe el importe que cargó tu cuenta."} />;
}
