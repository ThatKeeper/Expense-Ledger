import { Archive, Download, FlaskConical, FolderOpen, FolderPen, RotateCcw, Trash2, Undo2, Upload } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Panel, Query } from "@/components/ui/basics";
import { useConfirm } from "@/components/ui/Modal";
import { FlowAmount } from "@/components/ui/Money";
import { useToast } from "@/components/ui/Toast";
import { useExport } from "@/hooks/useExport";
import { useFormat } from "@/hooks/useFormat";
import { useAct, useCmd, useRun } from "@/services/queries";
import type { AppInfo, Backup, DemoStatus, Settings, Transaction } from "@/types/models";
import { plural } from "@/utils/labels";

const size = (n: number) => (n > 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

export function DataTab({ s }: { s: Settings }) {
  return <div className="space-y-5"><Backups s={s} /><Transfer /><Trash /><Demo /></div>;
}

function Backups({ s }: { s: Settings }) {
  const q = useCmd<Backup[]>("backups_list");
  const info = useCmd<AppInfo>("app_info").data;
  const f = useFormat();
  const act = useAct();
  const run = useRun();
  const toast = useToast();
  const confirm = useConfirm();
  const [all, setAll] = useState(false);
  const restore = (cmd: string, args: object, what: string) => confirm({
    title: "Restaurar copia", danger: true, confirm: "Restaurar",
    body: `Los datos actuales se sustituirán por ${what}. Antes se guardará una copia automática del estado actual, por si quieres volver.`,
    action: async () => { if ((await run(cmd, args)) !== null) toast.show("Copia restaurada"); },
  });
  return (
    <Panel title="Copias de seguridad" action={<Button small variant="primary" icon={Archive} onClick={() => void act("backup_create", {}, "Copia creada y verificada")}>Crear copia</Button>} flush>
      <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
        <p className="selectable min-w-0 flex-1 basis-60 text-[13px] break-all text-soft">Carpeta: {info?.backup_dir}</p>
        <Button small icon={FolderOpen} onClick={() => void act("open_backup_dir")}>Abrir</Button>
        <Button small icon={FolderPen} onClick={() => void act("backup_choose_dir")}>Cambiar carpeta</Button>
        {s.backup_dir && <Button small variant="ghost" onClick={() => void act("backup_reset_dir", {}, "Carpeta predeterminada restablecida")}>Usar la predeterminada</Button>}
        <Button small icon={RotateCcw} onClick={() => restore("backup_restore_file", {}, "los del archivo que elijas a continuación")}>Restaurar desde archivo</Button>
      </div>
      <Query q={q}>{(l) => l.length === 0 ? <p className="border-t border-line px-4 py-5 text-soft">Todavía no hay copias en esta carpeta.</p> : (
        <>
          <table className="data-table border-t border-line"><tbody>
            {l.slice(0, all ? undefined : 5).map((b) => (
              <tr key={b.name}><td className="num">{f.date(b.created_at)} {new Date(b.created_at).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}</td><td>{b.is_auto ? <Badge>Automática</Badge> : <Badge tone="info">Manual</Badge>}</td><td className="num text-soft">{size(b.size)}</td>
                <td className="text-right"><Button small variant="ghost" icon={RotateCcw} onClick={() => restore("backup_restore", { name: b.name }, `los de la copia del ${f.date(b.created_at)}`)}>Restaurar</Button></td></tr>
            ))}
          </tbody></table>
          {l.length > 5 && <div className="p-2"><Button small variant="ghost" onClick={() => setAll(!all)}>{all ? "Mostrar menos" : `Mostrar las ${l.length}`}</Button></div>}
        </>
      )}</Query>
    </Panel>
  );
}

function Transfer() {
  const exporter = useExport();
  const run = useRun();
  const toast = useToast();
  const confirm = useConfirm();
  return (
    <Panel title="Exportar e importar">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3"><div className="min-w-0 flex-1 basis-64"><p className="font-medium">Todos los datos (JSON)</p><p className="text-[13px] text-soft">Un archivo legible con todas tus cuentas, movimientos, suscripciones y ajustes.</p></div>
          <Button icon={Download} busy={exporter.busy} onClick={() => void exporter.save({ what: "full" })}>Exportar todo</Button>
          <Button icon={Upload} onClick={() => confirm({ title: "Importar todos los datos", danger: true, confirm: "Elegir archivo", body: "El contenido del archivo sustituirá todos tus datos actuales. Antes se guardará una copia automática.",
            action: async () => { const r = await run<{ count: number } | null>("import_file", { kind: "json" }); if (r) toast.show(`Importación completa: ${plural(r.count, "registro", "registros")}`); } })}>Importar todo</Button></div>
        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4"><div className="min-w-0 flex-1 basis-64"><p className="font-medium">Movimientos (CSV)</p><p className="text-[13px] text-soft">Añade movimientos a los que ya tienes. Columnas necesarias: fecha (AAAA-MM-DD), tipo, cantidad y cuenta. Los repetidos se omiten.</p></div>
          <Button icon={Upload} onClick={() => confirm({ title: "Importar movimientos", confirm: "Elegir archivo", body: "Las cuentas y categorías del archivo deben existir con el mismo nombre. Si alguna fila tiene un error no se importará ninguna.",
            action: async () => { const r = await run<{ added: number; skipped: number } | null>("import_file", { kind: "csv" }); if (r) toast.show(`${plural(r.added, "movimiento importado", "movimientos importados")}, ${plural(r.skipped, "repetido omitido", "repetidos omitidos")}`); } })}>Importar CSV</Button></div>
      </div>
    </Panel>
  );
}

function Trash() {
  const q = useCmd<Transaction[]>("trash_list");
  const f = useFormat();
  const act = useAct();
  const run = useRun();
  const confirm = useConfirm();
  const list = q.data ?? [];
  const removable = list.filter((t) => t.source !== "subscription").length;
  return (
    <Panel title="Papelera" flush action={removable > 0 && <Button small icon={Trash2} onClick={() => confirm({ title: "Vaciar papelera", danger: true, confirm: "Vaciar papelera", body: `Se ${removable === 1 ? "eliminará" : "eliminarán"} para siempre ${plural(removable, "movimiento", "movimientos")}. Los gastos de pagos anulados se conservan como historial.`, action: () => run("trash_empty", {}, "Papelera vaciada") })}>Vaciar</Button>}>
      {list.length === 0 ? <p className="px-4 pb-5 text-soft">Los movimientos que elimines aparecerán aquí y podrás recuperarlos.</p> : (
        <div className="max-h-80 overflow-y-auto"><table className="data-table"><thead><tr><th>Fecha</th><th>Descripción</th><th>Cuenta</th><th className="!text-right">Importe</th><th><span className="sr-only">Acciones</span></th></tr></thead><tbody>
          {list.map((t) => <tr key={t.id}><td className="num">{f.date(t.date)}</td><td>{t.description}</td><td className="text-soft">{t.account_name}</td><td className="text-right"><FlowAmount type={t.type} minor={t.amount_minor} currency={t.currency} /></td>
            <td className="text-right">{t.source === "subscription" ? <Badge>Pago anulado</Badge> : <Button small variant="ghost" icon={Undo2} onClick={() => void act("transaction_restore", { id: t.id }, "Movimiento recuperado")}>Recuperar</Button>}</td></tr>)}
        </tbody></table></div>
      )}
    </Panel>
  );
}

function Demo() {
  const d = useCmd<DemoStatus>("demo_status").data;
  const act = useAct();
  const run = useRun();
  const confirm = useConfirm();
  if (!d) return null;
  return (
    <Panel title="Datos de demostración">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 basis-64 text-soft">{d.is_loaded ? "Hay datos ficticios cargados. Elimínalos antes de registrar tus finanzas." : d.can_load ? "Carga un conjunto ficticio, marcado como demostración, para probar la aplicación." : "Solo pueden cargarse cuando todavía no hay cuentas."}</p>
        {d.is_loaded ? <Button variant="danger" icon={Trash2} onClick={() => confirm({ title: "Eliminar datos de demostración", danger: true, confirm: "Eliminar demostración",
          body: d.added_transactions ? `También ${d.added_transactions === 1 ? "se eliminará 1 movimiento que registraste" : `se eliminarán ${d.added_transactions} movimientos que registraste`} en las cuentas de demostración. Antes se guardará una copia automática.` : "Se eliminarán las cuentas ficticias y todo su contenido. Antes se guardará una copia automática.",
          action: () => run("demo_clear", {}, "Datos de demostración eliminados") })}>Eliminar demostración</Button>
          : <Button icon={FlaskConical} disabled={!d.can_load} onClick={() => void act("demo_load", {}, "Datos de demostración cargados")}>Cargar demostración</Button>}
      </div>
    </Panel>
  );
}
