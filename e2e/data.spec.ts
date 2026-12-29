import { copyFileSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createAccount, dialog, expect, test } from "./server";

test("copia, restauración, exportación completa e importación", async ({ page, core }) => {
  await createAccount(page, "Original", "123.45");
  await page.goto("/#/settings?tab=data");
  await page.getByRole("button", { name: "Crear copia" }).click();
  await expect(page.getByText("Manual", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Exportar todo" }).click();
  await expect.poll(() => count(core.dir)).toBe(1);

  await createAccount(page, "Posterior", "1");
  await page.goto("/#/settings?tab=data");
  await page.getByRole("row", { name: /Manual/ }).getByRole("button", { name: "Restaurar" }).click();
  await dialog(page, "Restaurar copia").getByRole("button", { name: "Restaurar" }).click();
  await expect(page.getByText("Copia restaurada")).toBeVisible();
  await expect(page.getByText("Automática", { exact: true })).toBeVisible();
  expect((await core.call("accounts_list")).map((a: any) => a.name)).toEqual(["Original"]);

  await createAccount(page, "Otra", "1");
  const file = join(core.dir, "exports", readdirSync(join(core.dir, "exports"))[0]!);
  expect(readFileSync(file, "utf8")).toContain("Original");
  copyFileSync(file, join(core.dir, "import.json"));
  await page.goto("/#/settings?tab=data");
  await page.getByRole("button", { name: "Importar todo" }).click();
  await dialog(page, "Importar todos los datos").getByRole("button", { name: "Elegir archivo" }).click();
  await expect(page.getByText(/Importación completa/)).toBeVisible();
  expect((await core.call("accounts_list")).map((a: any) => a.name)).toEqual(["Original"]);
});

test("los datos de demostración se identifican y se eliminan por completo", async ({ page, core }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explorar con datos de demostración" }).click();
  await expect(page.getByText("No son tus finanzas")).toBeVisible();
  await page.getByRole("button", { name: "Eliminar demostración" }).click();
  await page.getByRole("main").getByRole("button", { name: "Eliminar demostración" }).click();
  await dialog(page, "Eliminar datos de demostración").getByRole("button", { name: "Eliminar demostración" }).click();
  await expect(page.getByRole("button", { name: "Cargar demostración" })).toBeEnabled();
  expect(await core.call("accounts_list")).toEqual([]);
  expect((await core.call("transactions_list", {})).items).toEqual([]);
});

test("todas las secciones, informes y temas se dibujan y exportan sin errores", async ({ page, core }) => {
  await core.call("demo_load");
  for (const s of ["/", "/transactions", "/transactions?tab=recurring", "/accounts", "/budgets", "/savings", "/subscriptions", "/calendar", "/settings", "/settings?tab=currencies", "/settings?tab=categories", "/settings?tab=notifications", "/settings?tab=data"]) {
    await page.goto(`/#${s}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("Esta pantalla no se pudo mostrar")).toHaveCount(0);
  }
  await page.goto("/#/reports");
  const nav = page.getByRole("navigation", { name: "Informes" });
  await expect(nav.getByRole("button")).toHaveCount(8);
  for (const r of await nav.getByRole("button").allTextContents()) {
    await nav.getByRole("button", { name: r }).click();
    await expect(page.getByRole("heading", { level: 2, name: r }).first()).toBeVisible();
    const before = await count(core.dir);
    await page.getByRole("button", { name: "PDF" }).click();
    await expect.poll(() => count(core.dir)).toBeGreaterThan(before);
  }
  const pdfs = readdirSync(join(core.dir, "exports"));
  expect(readFileSync(join(core.dir, "exports", pdfs[0]!)).subarray(0, 5).toString()).toBe("%PDF-");

  await page.goto("/#/settings");
  await page.getByLabel("Tema").selectOption("light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByLabel("Nombres de las secciones").selectOption("es");
  await expect(page.getByRole("heading", { level: 1, name: "Configuración" })).toBeVisible();
});
const count = async (dir: string) => {
  try { return readdirSync(join(dir, "exports")).length; } catch { return 0; }
};
