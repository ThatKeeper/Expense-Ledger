import { CloudOff, ExternalLink, RefreshCw } from "lucide-react";
import { useMemo } from "react";
import { z } from "zod";
import { useSync } from "@/app/SyncContext";
import { Button, Loading, Panel } from "@/components/ui/basics";
import { FormError, TextField, Toggle } from "@/components/ui/fields";
import { useConfirm } from "@/components/ui/Modal";
import { useForm } from "@/hooks/useForm";
import { useFormat } from "@/hooks/useFormat";
import { useAct, useRun } from "@/services/queries";
import type { SyncStatus } from "@/types/models";
import { requiredText } from "@/utils/schemas";

export function SyncTab() {
  const { status } = useSync();
  if (!status) return <Loading />;
  return status.is_connected ? <Connected s={status} /> : <Connect s={status} />;
}

function Connect({ s }: { s: SyncStatus }) {
  const act = useAct();
  const run = useRun();
  const { sync } = useSync();
  const schema = useMemo(() => z.object({ repo: requiredText("Repositorio", 200), token: requiredText("Token", 500), device: requiredText("Nombre", 60) }), []);
  const form = useForm({ repo: "", token: "", device: s.device }, schema, async (out) => {
    await run("sync_connect", out, "Repositorio conectado");
    await sync();
  });
  const { values: v, errors: e } = form;
  return (
    <Panel title="Sincronizar con otro equipo">
      <p className="max-w-[70ch] text-soft">Finance Desk puede guardar tus datos en un repositorio privado de GitHub y combinarlos con los de otro PC. Está apagado: hasta que lo conectes, la aplicación no usa internet.</p>
      <ol className="mt-4 space-y-4">
        <Step n={1} title="Crea un repositorio privado y vacío" text="Úsalo solo para esto. En el segundo equipo conecta el mismo repositorio.">
          <Button small icon={ExternalLink} onClick={() => void act("open_github", { page: "new_repo" })}>Crear en GitHub</Button>
        </Step>
        <Step n={2} title="Crea un token de acceso" text="En «Repository access» elige solo ese repositorio y en «Permissions» da a Contents el nivel «Read and write». No hace falta ningún otro permiso.">
          <Button small icon={ExternalLink} onClick={() => void act("open_github", { page: "token" })}>Crear token</Button>
        </Step>
        <Step n={3} title="Conecta este equipo">
          <form noValidate onSubmit={form.submit} className="mt-2 grid w-full grid-cols-2 gap-x-4 gap-y-3.5 max-[560px]:grid-cols-1">
            <TextField label="Repositorio" value={v.repo} onValue={(x) => form.set("repo", x)} error={e.repo} placeholder="usuario/mis-finanzas" autoComplete="off" spellCheck={false} />
            <TextField label="Nombre de este equipo" value={v.device} onValue={(x) => form.set("device", x)} error={e.device} hint="Aparece en el historial del repositorio" />
            <TextField className="col-span-full" label="Token de acceso" type="password" value={v.token} onValue={(x) => form.set("token", x)} error={e.token} placeholder="github_pat_…" autoComplete="off" hint="Se guarda en el Administrador de credenciales de Windows, nunca con tus datos" />
            <div className="col-span-full"><FormError>{e.form}</FormError><div className="mt-3 flex justify-end"><Button type="submit" variant="primary" busy={form.busy}>Conectar y sincronizar</Button></div></div>
          </form>
        </Step>
      </ol>
      <p className="mt-4 border-t border-line pt-3 text-[13px] text-soft">Los datos se guardan sin cifrar dentro del repositorio: quien tenga acceso a él, o a tu cuenta de GitHub, puede leerlos. Si el repositorio es público, la aplicación se niega a usarlo.</p>
    </Panel>
  );
}

/** Son pasos que hay que dar en orden, por eso van numerados. */
function Step({ n, title, text, children }: { n: number; title: string; text?: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="num grid size-6 shrink-0 place-items-center rounded-full bg-raised text-[13px] font-semibold" aria-hidden>{n}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2"><div className="min-w-0 flex-1 basis-64"><p className="font-medium">{title}</p>{text && <p className="text-[13px] text-soft">{text}</p>}</div>{children}</div>
    </li>
  );
}

function Connected({ s }: { s: SyncStatus }) {
  const { sync, busy } = useSync();
  const f = useFormat();
  const act = useAct();
  const run = useRun();
  const confirm = useConfirm();
  return (
    <Panel title="Sincronización" action={<Button small variant="primary" icon={RefreshCw} busy={busy} onClick={() => void sync()}>Sincronizar ahora</Button>}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
        <dt className="text-soft">Repositorio</dt><dd className="selectable">{s.repo}</dd>
        <dt className="text-soft">Este equipo</dt><dd>{s.device}</dd>
        <dt className="text-soft">Última vez</dt><dd className="num">{s.last_sync ? `${f.date(s.last_sync)} ${new Date(s.last_sync).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}` : "Todavía no"}</dd>
      </dl>
      {s.last_error && <p role="alert" className="mt-3 rounded-lg bg-warn/12 px-3 py-2">{s.last_error}</p>}
      <div className="mt-4 border-t border-line pt-3">
        <Toggle label="Sincronizar automáticamente" hint="Al abrir, después de cada cambio y cada 5 minutos" checked={s.auto} onChange={(auto) => void act("sync_update", { auto })} />
      </div>
      <p className="mt-3 text-[13px] text-soft">Si editas lo mismo en los dos equipos se conserva la edición más reciente. Antes de aplicar cambios del otro equipo se guarda una copia automática. La carpeta de copias, la barra lateral y las tablas compactas son propias de cada equipo.</p>
      <div className="mt-4"><Button icon={CloudOff} onClick={() => confirm({ title: "Desconectar repositorio", confirm: "Desconectar", danger: true, body: "Este equipo dejará de sincronizarse y se olvidará el token. Tus datos se conservan aquí y en el repositorio.", action: () => run("sync_disconnect", {}, "Repositorio desconectado") })}>Desconectar</Button></div>
    </Panel>
  );
}
