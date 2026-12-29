import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Core, createAccount, day, dialog, expect, test } from "./server";

/** Dos equipos con datos propios y un servidor git que pide token, como GitHub. */
test("dos equipos se sincronizan por un repositorio privado", async ({ page, core, browser }, info) => {
  const port = 4300 + info.parallelIndex;
  const root = mkdtempSync(join(tmpdir(), "finance-desk-git-"));
  const git = spawn(join("target", "debug", process.platform === "win32" ? "dev-server.exe" : "dev-server"), ["git", root, String(port)], { stdio: ["ignore", "ignore", "inherit"] });
  const other = new Core(4400 + info.parallelIndex);
  const env = { FINANCE_DESK_GIT: `http://127.0.0.1:${port}` };
  try {
    await expect.poll(() => fetch(`${env.FINANCE_DESK_GIT}/privado.git/info/refs`).then((r) => r.status, () => 0)).toBe(401);
    await core.stop();
    await core.start(env);
    await other.start(env);
    await createAccount(page, "Banco", "1,000");
    await expect(page.getByRole("button", { name: /Sincronizar/ })).toHaveCount(0);

    const connect = async (p: typeof page, repo: string, token: string) => {
      await p.goto("/#/settings?tab=sync");
      await p.getByLabel("Repositorio").fill(repo);
      await p.getByLabel("Token de acceso").fill(token);
      await p.getByRole("button", { name: "Conectar y sincronizar" }).click();
    };
    await connect(page, "yo/publico", "token-de-prueba");
    await expect(page.getByText(/repositorio es público/)).toBeVisible();
    await connect(page, "yo/privado", "token-equivocado");
    await expect(page.getByText(/rechazó el token/)).toBeVisible();
    await connect(page, "https://github.com/yo/privado", "token-de-prueba");
    await expect(page.getByRole("status").filter({ hasText: "Sincronizado" })).toBeVisible();

    // El segundo equipo está vacío: recibe todo sin preguntar.
    const page2 = await (await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1366, height: 820 } })).newPage();
    await page2.route("**/api/*", (r) => r.continue({ url: `http://127.0.0.1:${other.port}/api/${r.request().url().split("/api/")[1]}` }));
    await connect(page2, "yo/privado", "token-de-prueba");
    await expect(page2.getByRole("status").filter({ hasText: /recibido/ })).toBeVisible();
    await page2.goto("/#/accounts");
    await expect(page2.getByText("RD$1,000.00").first()).toBeVisible();

    // Un gasto en cada equipo; el segundo sincroniza solo, sin pulsar nada.
    const [acc] = await core.call("accounts_list");
    await core.call("transaction_save", { type: "expense", description: "Cena", amount_minor: 10_000, account_id: acc.id, date: day() });
    await page.goto("/#/accounts");
    await page.keyboard.press("Control+Shift+S");
    await expect.poll(async () => (await core.call("sync_status")).last_error).toBeNull();
    await page2.keyboard.press("Alt+g");
    const d = dialog(page2, "Nueva transacción");
    await d.getByLabel("Cantidad").fill("50");
    await d.getByRole("button", { name: "Registrar gasto" }).click();
    await expect(d).toBeHidden();
    await expect(page2.getByText("RD$850.00").first()).toBeVisible({ timeout: 20_000 });
    await page.keyboard.press("Control+Shift+S");
    await expect(page.getByText("RD$850.00").first()).toBeVisible();

    await page.goto("/#/settings?tab=sync");
    await page.getByRole("button", { name: "Desconectar" }).click();
    await dialog(page, "Desconectar repositorio").getByRole("button", { name: "Desconectar" }).click();
    await expect(page.getByRole("button", { name: "Conectar y sincronizar" })).toBeVisible();
    expect(await core.call("accounts_list")).toHaveLength(1);
  } finally {
    git.kill();
    await other.stop();
    other.clean();
    rmSync(root, { recursive: true, force: true });
  }
});
