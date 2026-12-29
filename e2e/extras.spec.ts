import { createAccount, day, dialog, expect, test } from "./server";

test("salario en días elegidos, con otra fecha e importe, y su icono", async ({ page, core }) => {
  await createAccount(page, "Banco", "0");
  await page.keyboard.press("Alt+r");
  await dialog(page, "Nuevo recurrente").getByRole("button", { name: "Cancelar" }).click();
  await page.getByRole("button", { name: "Programar salario" }).first().click();
  const d = dialog(page, "Programar salario");
  await expect(d.getByLabel("Categoría")).toHaveValue("cat-salario");
  await d.getByLabel("Cantidad").fill("45,000");
  await d.getByRole("button", { name: "Último día del mes" }).click();
  await d.getByRole("button", { name: "Día 15", exact: true }).click();
  await d.getByRole("button", { name: "Guardar salario" }).click();
  await expect(d.getByText("Elige al menos un día del mes")).toBeVisible();
  await d.getByRole("button", { name: "Día 10", exact: true }).click();
  await d.getByRole("button", { name: "Día 25", exact: true }).click();
  await d.getByLabel("Si cae en fin de semana").selectOption("before");
  await d.getByRole("button", { name: "Guardar salario" }).click();
  await expect(d).toBeHidden();
  const row = page.getByRole("listitem").filter({ hasText: "Salario" });
  await expect(row).toContainText("Días 10 y 25 del mes");
  const [rule] = await core.call("recurring_list");
  expect([rule.pay_days, rule.weekend_rule, rule.frequency]).toEqual(["10,25", "before", "custom"]);
  expect([0, 6]).not.toContain(new Date(`${rule.next_date}T12:00`).getDay());

  await row.getByRole("button", { name: /Acciones/ }).click();
  await page.getByRole("menuitem", { name: "Registrar con otra fecha o importe" }).click();
  const p = dialog(page, "Registrar Salario");
  await p.getByLabel("Fecha real").fill(day(-1));
  await p.getByLabel("Cantidad").fill("46,500");
  await page.keyboard.press("Control+Enter");
  await expect(p).toBeHidden();
  const list = await core.call("transactions_list");
  expect([list.items[0].date, list.items[0].amount_minor]).toEqual([day(-1), 4_650_000]);
  expect((await core.call("recurring_list"))[0].next_date > rule.next_date).toBe(true);
});

test("la suscripción toma el logotipo de su nombre y admite otro a mano", async ({ page, core }) => {
  await createAccount(page, "Banco", "5000");
  await page.keyboard.press("Alt+s");
  const d = dialog(page, "Nueva suscripción");
  await d.getByLabel("Nombre", { exact: true }).fill("Netfli");
  await expect(d.locator("legend + div [data-brand]")).toHaveCount(0);
  await d.getByLabel("Nombre", { exact: true }).fill("Netflix");
  await expect(d.getByText("Reconocido como Netflix")).toBeVisible();
  await expect(d.locator("legend + div [data-brand=netflix]")).toBeVisible();
  await d.getByLabel("Precio").fill("599");
  await d.getByRole("button", { name: "Crear suscripción" }).click();
  await expect(d).toBeHidden();
  await page.goto("/#/subscriptions");
  await page.getByRole("tab", { name: /Todas|Suscripciones|Lista/ }).first().click();
  await expect(page.locator("main [data-brand=netflix]").first()).toBeVisible();
  const [s] = await core.call("subscriptions_list");
  expect(s.icon).toBe("auto");
  // Un gasto suelto también se reconoce, y el pago conserva el logotipo en el historial.
  await core.call("transaction_save", { type: "expense", description: "SPOTIFY AB P2F", amount_minor: 100, account_id: s.account_id, date: day() });
  await core.call("subscription_save", { id: s.id, name: s.name, price_minor: s.price_minor, currency: s.currency, frequency: s.frequency, start_date: s.start_date, next_due_date: s.next_due_date, account_id: s.account_id, color: s.color, icon: "brand-plex" });
  await page.goto("/#/transactions");
  await page.reload();
  await expect(page.getByRole("row", { name: /SPOTIFY/ }).locator("[data-brand=spotify]")).toBeVisible();
  await page.goto("/#/subscriptions");
  await expect(page.locator("main [data-brand=plex]").first()).toBeVisible();
});

test("atajos: navegar, crear, periodo, buscar, tema y ayuda, sin estorbar al escribir", async ({ page, core }) => {
  await createAccount(page, "Banco", "100");
  // El marcador de la opción activa ya está en su sitio al cargar, sin haber navegado.
  await page.goto("/#/settings?tab=sync");
  await page.reload();
  for (const [marker, target] of [["nav .slider", 'nav [aria-current="page"]'], ["[role=tablist] .slider", '[role=tab][aria-selected="true"]']] as const) {
    await expect(page.locator(marker)).toHaveCSS("opacity", "1");
    const [m, t] = [(await page.locator(marker).boundingBox())!, (await page.locator(target).boundingBox())!];
    for (const k of ["x", "y", "width", "height"] as const) expect(Math.abs(m[k] - t[k])).toBeLessThan(1);
  }
  for (const [k, hash] of [["1", "#/"], ["2", "#/transactions"], ["4", "#/budgets"], ["9", "#/settings"], ["6", "#/subscriptions"]] as const) {
    await page.keyboard.press(`Control+${k}`);
    await expect.poll(() => new URL(page.url()).hash).toBe(hash);
  }
  const label = page.getByRole("button", { name: "Periodo anterior" }).locator("xpath=following-sibling::button[1]");
  const now = await label.textContent();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(label).not.toHaveText(now!);
  await page.keyboard.press("Alt+h");
  await expect(label).toHaveText(now!);
  for (const [k, radio] of [["g", "Gasto"], ["i", "Ingreso"], ["t", "Transferencia"]] as const) {
    await page.keyboard.press(`Alt+${k}`);
    const d = dialog(page, "Nueva transacción");
    await expect(d.getByRole("radio", { name: radio })).toBeChecked();
    // Con una ventana abierta los atajos generales no actúan.
    await page.keyboard.press("Control+2");
    await page.keyboard.press("Escape");
    await expect(d).toBeHidden();
    expect(new URL(page.url()).hash).toBe("#/subscriptions");
  }
  await page.keyboard.press("/");
  await expect(page.getByRole("combobox", { name: "Buscar en Finance Desk" })).toBeFocused();
  await page.keyboard.type("a/b?");
  await expect(page.getByRole("combobox", { name: "Buscar en Finance Desk" })).toHaveValue("a/b?");
  await page.keyboard.press("Escape");
  await page.getByRole("heading", { level: 1 }).click();
  await page.keyboard.press("Control+Shift+L");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "charcoal");
  await page.keyboard.press("Control+b");
  await expect(page.getByRole("button", { name: "Expandir barra lateral" })).toBeVisible();
  await page.keyboard.press("F1");
  await expect(dialog(page, "Atajos de teclado").getByText("Nueva transferencia")).toBeVisible();
  await page.keyboard.press("Escape");
  expect((await core.call("settings_get")).theme).toBe("charcoal");
});

test.describe("animaciones", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });
  test("se mueven, no dejan restos, terminan en la cifra exacta y se pueden apagar", async ({ page, core }) => {
    await createAccount(page, "Banco", "12,345.67");
    const running = () => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);
    await page.keyboard.press("Control+1");
    await expect.poll(running).toBeGreaterThan(0);
    await expect(page.getByRole("region", { name: "Balance" }).getByRole("paragraph").first()).toHaveText("RD$12,345.67");
    await page.keyboard.press("Control+n");
    await expect(dialog(page, "Nueva transacción")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".ghost-layer")).toHaveCount(1);
    await expect(page.locator(".ghost-layer")).toHaveCount(0);
    await page.goto("/#/settings");
    await page.getByRole("switch", { name: /Animaciones/ }).click();
    await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
    expect((await core.call("settings_get")).is_animated).toBe(false);
    await page.keyboard.press("Control+2");
    await page.keyboard.press("Control+n");
    await expect(dialog(page, "Nueva transacción")).toBeVisible();
    expect(await running()).toBe(0);
    await page.keyboard.press("Escape");
    await expect(page.locator(".ghost-layer")).toHaveCount(0);
  });
});
