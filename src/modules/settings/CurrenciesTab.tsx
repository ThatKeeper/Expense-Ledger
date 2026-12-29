import { Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { z } from "zod";
import { Badge, Button, IconButton, Panel, Query } from "@/components/ui/basics";
import { FormError, SelectField, TextField, Toggle } from "@/components/ui/fields";
import { Modal, useConfirm } from "@/components/ui/Modal";
import { useForm } from "@/hooks/useForm";
import { useFormat } from "@/hooks/useFormat";
import { useAct, useCmd, useCurrencies, useRun } from "@/services/queries";
import type { Currency, Rate, Settings } from "@/types/models";
import { today } from "@/utils/dates";
import { isoDate, requiredText } from "@/utils/schemas";

export function CurrenciesTab({ s }: { s: Settings }) {
  const list = useCurrencies();
  const rates = useCmd<Rate[]>("rates_list");
  const f = useFormat();
  const act = useAct();
  const run = useRun();
  const confirm = useConfirm();
  const [form, setForm] = useState<{ kind: "currency"; value?: Currency } | { kind: "rate"; value?: Rate } | null>(null);
  return (
    <div className="space-y-5">
      <Panel title="Moneda principal y secundaria">
        <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
        <SelectField label="Totales y equivalencias en" value={s.primary_currency} onValue={(v) => void act("settings_update", { primary_currency: v }, "Moneda principal actualizada")} options={list.filter((c) => c.is_active).map((c) => ({ value: c.code, label: `${c.code}, ${c.name}` }))} hint="Cambiarla no modifica ningún importe registrado" />
        <SelectField label="Mostrar también el balance en" value={s.secondary_currency ?? ""} onValue={(v) => void act("settings_update", { secondary_currency: v || null }, "Moneda secundaria actualizada")} empty="Ninguna" options={list.filter((c) => c.is_active && c.code !== s.primary_currency).map((c) => ({ value: c.code, label: `${c.code}, ${c.name}` }))} />
        </div>
      </Panel>
      <Panel title="Monedas" action={<Button small icon={Plus} onClick={() => setForm({ kind: "currency" })}>Añadir moneda</Button>} flush>
        <table className="data-table"><thead><tr><th>Código</th><th>Nombre</th><th>Símbolo</th><th>Estado</th><th><span className="sr-only">Acciones</span></th></tr></thead><tbody>
          {list.map((c) => (
            <tr key={c.code}><td className="font-medium">{c.code}</td><td>{c.name}</td><td>{c.symbol}</td><td>{c.code === s.primary_currency ? <Badge tone="info">Principal</Badge> : c.code === s.secondary_currency ? <Badge tone="info">Secundaria</Badge> : c.is_active ? <Badge tone="pos">Activa</Badge> : <Badge>Inactiva</Badge>}</td>
              <td className="text-right whitespace-nowrap"><IconButton icon={Pencil} size={15} label={`Editar ${c.code}`} onClick={() => setForm({ kind: "currency", value: c })} />
                <IconButton icon={Trash2} size={15} label={`Eliminar ${c.code}`} disabled={c.is_used || c.code === s.primary_currency || c.code === s.secondary_currency} title={c.is_used ? "En uso" : undefined} onClick={() => confirm({ title: "Eliminar moneda", body: `Se eliminarán ${c.name} y sus tasas de cambio.`, confirm: "Eliminar", danger: true, action: () => run("currency_delete", { id: c.code }, "Moneda eliminada") })} /></td></tr>
          ))}
        </tbody></table>
      </Panel>
      <Panel title="Tasas de cambio" action={<Button small icon={Plus} onClick={() => setForm({ kind: "rate" })}>Añadir tasa</Button>} flush>
        <p className="px-4 pb-3 text-soft">Cada tasa vale desde su fecha hasta la siguiente. Añadir una nueva no altera los importes originales ni las equivalencias anteriores.</p>
        <Query q={rates}>{(l) => l.length === 0 ? <p className="px-4 pb-6 text-soft">Sin tasas registradas. Los totales mostrarán solo la moneda principal.</p> : (
          <table className="data-table"><thead><tr><th>Vigente desde</th><th>Conversión</th><th><span className="sr-only">Acciones</span></th></tr></thead><tbody>
            {l.map((r) => (
              <tr key={r.id}><td className="num">{f.date(r.effective_date)}</td><td className="num">1 {r.base_currency} = <strong className="font-medium">{s.number_format === "point" ? r.rate.replace(".", ",") : r.rate}</strong> {r.quote_currency}</td>
                <td className="text-right whitespace-nowrap"><IconButton icon={Pencil} size={15} label="Corregir tasa" onClick={() => setForm({ kind: "rate", value: r })} />
                  <IconButton icon={Trash2} size={15} label="Eliminar tasa" onClick={() => confirm({ title: "Eliminar tasa", body: "Las equivalencias de esas fechas usarán la tasa anterior. Los importes originales no cambian.", confirm: "Eliminar", danger: true, action: () => run("rate_delete", { id: r.id }, "Tasa eliminada") })} /></td></tr>
            ))}
          </tbody></table>
        )}</Query>
      </Panel>
      {form?.kind === "currency" && <CurrencyForm c={form.value} onClose={() => setForm(null)} />}
      {form?.kind === "rate" && <RateForm r={form.value} s={s} list={list} onClose={() => setForm(null)} />}
    </div>
  );
}

const currencySchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Tres letras, por ejemplo EUR"), name: requiredText("Nombre", 60), symbol: requiredText("Símbolo", 6),
  decimals: z.string().regex(/^[0-4]$/, "Entre 0 y 4").transform(Number), is_active: z.boolean(),
});
function CurrencyForm({ c, onClose }: { c?: Currency; onClose: () => void }) {
  const run = useRun();
  const list = useCurrencies();
  const form = useForm({ code: c?.code ?? "", name: c?.name ?? "", symbol: c?.symbol ?? "", decimals: String(c?.decimals ?? 2), is_active: c?.is_active ?? true }, currencySchema, async (out) => {
    if (!c && list.some((x) => x.code === out.code)) throw { code: "validation", message: "Esa moneda ya existe", field: "code" };
    await run("currency_save", out, c ? "Cambios guardados" : "Moneda añadida");
    onClose();
  });
  const v = form.values;
  const e = form.errors;
  return (
    <Modal size="sm" title={c ? `Editar ${c.code}` : "Añadir moneda"} onClose={onClose} onSubmit={form.submit} footer={<><Button onClick={onClose}>Cancelar</Button><Button type="submit" variant="primary" busy={form.busy}>{c ? "Guardar cambios" : "Añadir moneda"}</Button></>}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
        <TextField label="Código ISO" value={v.code} onValue={(x) => form.set("code", x)} error={e.code} disabled={!!c} maxLength={3} placeholder="EUR" autoFocus={!c} />
        <TextField label="Símbolo" value={v.symbol} onValue={(x) => form.set("symbol", x)} error={e.symbol} placeholder="€" />
        <TextField className="col-span-full" label="Nombre" value={v.name} onValue={(x) => form.set("name", x)} error={e.name} placeholder="Euro" />
        <TextField label="Decimales" type="number" min={0} max={4} value={v.decimals} onValue={(x) => form.set("decimals", x)} error={e.decimals} disabled={c?.is_used} />
        <div className="col-span-full"><Toggle label="Disponible en los formularios" checked={v.is_active} onChange={(x) => form.set("is_active", x)} /></div>
      </div>
      <FormError>{e.form}</FormError>
    </Modal>
  );
}

function RateForm({ r, s, list, onClose }: { r?: Rate; s: Settings; list: Currency[]; onClose: () => void }) {
  const run = useRun();
  const comma = s.number_format === "point";
  const schema = useMemo(() => z.object({ base_currency: z.string().min(1, "Selecciona una moneda"), quote_currency: z.string().min(1, "Selecciona una moneda"), effective_date: isoDate,
    rate: z.string().trim().transform((t) => (comma ? t.replace(",", ".") : t)).refine((t) => /^\d+(\.\d{1,10})?$/.test(t) && Number(t) > 0, `Escribe un número mayor que cero, por ejemplo ${comma ? "59,25" : "59.25"}`) }), [comma]);
  const other = list.find((c) => c.is_active && c.code !== s.primary_currency)?.code ?? "";
  const form = useForm({ base_currency: r?.base_currency ?? other, quote_currency: r?.quote_currency ?? s.primary_currency, effective_date: r?.effective_date ?? today(), rate: r ? (comma ? r.rate.replace(".", ",") : r.rate) : "" }, schema, async (out) => { await run("rate_save", out, "Tasa guardada"); onClose(); });
  const v = form.values;
  const e = form.errors;
  const opts = list.map((c) => ({ value: c.code, label: `${c.code}, ${c.name}` }));
  return (
    <Modal size="sm" title={r ? "Corregir tasa" : "Añadir tasa"} onClose={onClose} onSubmit={form.submit} footer={<><Button onClick={onClose}>Cancelar</Button><Button type="submit" variant="primary" busy={form.busy}>Guardar tasa</Button></>}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
        <SelectField label="1 unidad de" value={v.base_currency} onValue={(x) => form.set("base_currency", x)} error={e.base_currency} options={opts} disabled={!!r} />
        <SelectField label="Equivale en" value={v.quote_currency} onValue={(x) => form.set("quote_currency", x)} error={e.quote_currency} options={opts} disabled={!!r} />
        <TextField label={`Tasa (${v.quote_currency} por ${v.base_currency})`} inputMode="decimal" value={v.rate} onValue={(x) => form.set("rate", x)} error={e.rate} autoFocus />
        <TextField label="Vigente desde" type="date" value={v.effective_date} onValue={(x) => form.set("effective_date", x)} error={e.effective_date} disabled={!!r} />
      </div>
      <FormError>{e.form}</FormError>
    </Modal>
  );
}
