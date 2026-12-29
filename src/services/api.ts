import { invoke, isTauri } from "@tauri-apps/api/core";

export interface ApiError {
  code: string;
  message: string;
  field?: string;
}

/** Comandos de la capa nativa; el resto pasa por `call`, la lista cerrada del núcleo. */
const NATIVE = new Set([
  "export_file", "import_file", "backup_restore_file", "backup_choose_dir", "backup_reset_dir",
  "open_github", "open_backup_dir", "open_subscription_url", "deliver_notifications",
]);
/** Comandos nativos que reciben sus datos agrupados en `args`. */
const WRAPPED = new Set(["export_file"]);

async function overHttp(cmd: string, args: object): Promise<unknown> {
  const r = await fetch(`/api/${cmd}`, { method: "POST", body: JSON.stringify(args) });
  const body: unknown = await r.json().catch(() => null);
  if (r.ok) return body;
  throw body ?? { code: "bridge", message: "El puente de desarrollo no responde. Inicia «npm run dev:browser»" };
}

export async function api<T = unknown>(cmd: string, args: object = {}): Promise<T> {
  try {
    if (!isTauri()) {
      if (import.meta.env.DEV) return (await overHttp(cmd, args)) as T;
      throw { code: "host", message: "Finance Desk debe abrirse como aplicación de escritorio" };
    }
    if (NATIVE.has(cmd)) return await invoke<T>(cmd, WRAPPED.has(cmd) ? { args } : { ...args });
    return await invoke<T>(cmd.startsWith("sync_") ? "sync_call" : "call", { cmd, args });
  } catch (e) {
    throw toApiError(e);
  }
}

export function toApiError(e: unknown): ApiError {
  if (e && typeof e === "object" && "message" in e) {
    const x = e as Partial<ApiError>;
    return { code: x.code ?? "unknown", message: String(x.message), field: x.field };
  }
  return { code: "unknown", message: typeof e === "string" ? e : "Ocurrió un error inesperado" };
}
