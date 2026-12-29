import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, expect, type Page } from "@playwright/test";

/** Un núcleo con carpeta de datos propia por prueba. `restart` equivale a cerrar y abrir la aplicación. */
export class Core {
  readonly dir = mkdtempSync(join(tmpdir(), "finance-desk-e2e-"));
  private proc?: ChildProcess;
  constructor(readonly port: number) {}
  private env: Record<string, string> = {};
  async start(env = this.env) {
    this.env = env;
    const exe = process.platform === "win32" ? "dev-server.exe" : "dev-server";
    this.proc = spawn(join("target", "debug", exe), { env: { ...process.env, ...env, FINANCE_DESK_DATA: this.dir, FINANCE_DESK_PORT: String(this.port) }, stdio: ["ignore", "ignore", "inherit"] });
    await expect.poll(() => this.call("app_info").then(() => true, () => false), { timeout: 10_000 }).toBe(true);
  }
  async stop() {
    const p = this.proc;
    if (!p || p.exitCode !== null) return;
    const done = new Promise((r) => p.once("exit", r));
    p.kill();
    await done;
  }
  async restart() {
    await this.stop();
    await this.start();
  }
  async call<T = any>(cmd: string, args: object = {}): Promise<T> {
    const r = await fetch(`http://127.0.0.1:${this.port}/api/${cmd}`, { method: "POST", body: JSON.stringify(args) });
    const body = await r.json();
    if (!r.ok) throw new Error(`${cmd}: ${JSON.stringify(body)}`);
    return body;
  }
  clean() {
    rmSync(this.dir, { recursive: true, force: true });
  }
}

export const test = base.extend<{ core: Core; errors: string[] }>({
  // Puerto y carpeta propios por trabajador: las pruebas se ejecutan en paralelo sin compartir datos.
  core: async ({ page }, use, info) => {
    const core = new Core(4200 + info.parallelIndex);
    try {
      await core.start();
      await page.route("**/api/*", (r) => r.continue({ url: `http://127.0.0.1:${core.port}/api/${r.request().url().split("/api/")[1]}` }));
      await use(core);
    } finally {
      await core.stop();
      core.clean();
    }
  },
  // Ninguna prueba pasa si la consola registró un error de la interfaz.
  errors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("422")) errors.push(m.text()); });
    await use(errors);
    expect(errors).toEqual([]);
  }, { auto: true }],
});
export { expect };

export const day = (n = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const dialog = (page: Page, name: string) => page.getByRole("dialog", { name });
export async function createAccount(page: Page, name: string, initial: string, currency = "DOP") {
  await page.goto("/#/accounts");
  await page.getByRole("button", { name: "Nueva cuenta" }).click();
  const d = dialog(page, "Nueva cuenta");
  await d.getByLabel("Nombre", { exact: true }).fill(name);
  await d.getByLabel("Moneda").selectOption(currency);
  await d.getByLabel("Saldo inicial").fill(initial);
  await d.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(d).toBeHidden();
}
