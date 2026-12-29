import { createAccount, day, dialog, expect, test } from "./server";

test("cuentas, movimientos, transferencia, edición, papelera y persistencia tras reiniciar", async ({ page, core }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  const acc = dialog(page, "Nueva cuenta");
  await acc.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(acc.getByText("este campo es obligatorio")).toBeVisible();
  await acc.getByLabel("Nombre", { exact: true }).fill("Banco");
  await acc.getByLabel("Saldo inicial").fill("10,000.00");
  await acc.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(acc).toBeHidden();
  await createAccount(page, "Efectivo", "500");

  const add = page.getByRole("button", { name: "Nueva transacción", exact: true });
  const form = dialog(page, "Nueva transacción");
  await add.click();
  await form.getByLabel("Cantidad").fill("12,34");
  await form.getByRole("button", { name: "Registrar gasto" }).click();
  await expect(form.getByText(/Escribe una cantidad como/)).toBeVisible();
  await form.getByLabel("Cantidad").fill("1,250.75");
  await form.getByLabel("Cuenta").selectOption({ label: "Banco (DOP)" });
  await form.getByLabel("Categoría").selectOption({ label: "Alimentación" });
  await form.getByLabel("Descripción (opcional)").fill("Compra semanal");
  await form.getByRole("button", { name: "Registrar gasto" }).click();
  await expect(form).toBeHidden();

  await add.click();
  await form.getByRole("radio", { name: "Transferencia" }).or(form.getByRole("button", { name: "Transferencia", exact: true })).click();
  await form.getByLabel("Cantidad").fill("2000");
  await form.getByLabel("Desde la cuenta").selectOption({ label: "Banco (DOP)" });
  await form.getByLabel("Hacia la cuenta").selectOption({ label: "Efectivo (DOP)" });
  await form.getByRole("button", { name: "Registrar transferencia" }).click();
  await expect(form).toBeHidden();

  await expect(page.getByText("RD$6,749.25").first()).toBeVisible();
  await expect(page.getByText("RD$2,500.00").first()).toBeVisible();

  await page.goto("/#/transactions");
  const row = page.getByRole("row", { name: /Compra semanal/ });
  await row.getByRole("button", { name: /Acciones/ }).click();
  await page.getByRole("menuitem", { name: "Editar" }).click();
  const edit = dialog(page, "Editar movimiento");
  await edit.getByLabel("Cantidad").fill("1000");
  await edit.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(row).toContainText("RD$1,000.00");

  await row.getByRole("button", { name: /Acciones/ }).click();
  await page.getByRole("menuitem", { name: "Duplicar" }).click();
  await expect(row).toHaveCount(2);
  await row.first().getByRole("button", { name: /Acciones/ }).click();
  await page.getByRole("menuitem", { name: "Eliminar" }).click();
  await dialog(page, "Eliminar movimiento").getByRole("button", { name: "Eliminar" }).click();
  await expect(row).toHaveCount(1);

  await core.restart();
  await page.goto("/#/settings?tab=data");
  await page.reload();
  await page.getByRole("button", { name: "Recuperar" }).click();
  await expect(page.getByText("aparecerán aquí")).toBeVisible();
  await page.goto("/#/");
  await expect(page.getByText("RD$8,500.00").first()).toBeVisible();
});

test("filtros combinados, búsqueda global y exportación", async ({ page, core }) => {
  await core.call("demo_load");
  await page.goto("/#/transactions");
  await page.getByLabel("Categoría", { exact: true }).selectOption({ label: "Alimentación" });
  await page.getByLabel("Tipo", { exact: true }).selectOption({ label: "Gasto" });
  await expect(page.getByRole("row", { name: /Transporte/ })).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Alimentación/ }).first()).toBeVisible();
  await page.getByRole("button", { name: "Exportar" }).click();
  await page.getByRole("menuitem", { name: /CSV/ }).click();
  await expect(page.getByRole("status").filter({ hasText: /guardado|exportad/i })).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("gimnasio");
  await page.getByRole("option", { name: /Gimnasio/ }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("moneda extranjera: conserva el importe original aunque cambie la tasa", async ({ page, core }) => {
  await createAccount(page, "Dólares", "100", "USD");
  await page.goto("/#/settings?tab=currencies");
  const rate = async (v: string, date: string) => {
    await page.getByRole("button", { name: "Añadir tasa" }).click();
    const d = dialog(page, "Añadir tasa");
    await d.getByLabel("1 unidad de").selectOption("USD");
    await d.getByLabel(/^Tasa/).fill(v);
    await d.getByLabel("Vigente desde").fill(date);
    await d.getByRole("button", { name: "Guardar tasa" }).click();
    await expect(d).toBeHidden();
  };
  await rate("60", day(-30));
  await page.goto("/#/accounts");
  await expect(page.getByText("≈ RD$6,000.00")).toBeVisible();
  await page.goto("/#/settings?tab=currencies");
  await rate("61.5", day());
  await page.goto("/#/accounts");
  await expect(page.getByText("≈ RD$6,150.00")).toBeVisible();
  await expect(page.getByText("US$100.00").first()).toBeVisible();
  expect((await core.call("accounts_list"))[0].balance_minor).toBe(10000);
});

test("presupuesto, objetivo, evento y recurrente", async ({ page, core }) => {
  await createAccount(page, "Banco", "50000");
  await page.goto("/#/budgets?new=1");
  const b = dialog(page, "Nuevo presupuesto");
  await b.getByLabel("Categoría").selectOption({ label: "Transporte" });
  await b.getByLabel("Cantidad asignada").fill("1000");
  await b.getByRole("button", { name: "Crear presupuesto" }).click();
  await expect(b).toBeHidden();
  const [acc] = await core.call("accounts_list");
  const cats = await core.call("categories_list");
  await core.call("transaction_save", { type: "expense", amount_minor: 120000, account_id: acc.id, date: day(), category_id: cats.find((c: any) => c.name === "Transporte").id });
  await page.reload();
  await expect(page.getByText("Superado", { exact: true })).toBeVisible();
  await expect(page.getByText("120 %")).toBeVisible();
  await page.getByRole("button", { name: /^Notificaciones/ }).click();
  await expect(page.getByText(/Transporte/).last()).toBeVisible();

  await page.goto("/#/savings");
  await page.getByRole("button", { name: "Nuevo objetivo" }).click();
  const g = dialog(page, "Nuevo objetivo");
  await g.getByLabel("Nombre", { exact: true }).fill("Laptop");
  await g.getByLabel("Cantidad objetivo").fill("200");
  await g.getByRole("button", { name: "Crear objetivo" }).click();
  await expect(g).toBeHidden();
  const move = async (op: string, amount: string) => {
    await page.getByRole("button", { name: "Laptop Sin fecha límite" }).click();
    await dialog(page, "Laptop").getByRole("button", { name: op, exact: true }).click();
    const d = dialog(page, "Laptop");
    await d.getByLabel("Cantidad").fill(amount);
    await d.getByRole("button", { name: /^Registrar/ }).click();
  };
  await move("Aportar", "200");
  await expect(dialog(page, "Laptop").getByText("Aportación", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Alcanzada")).toBeVisible();
  await move("Retirar", "50");
  await page.keyboard.press("Escape");
  await expect(page.getByText("Faltan RD$50.00")).toBeVisible();

  await page.goto("/#/calendar");
  await page.getByRole("button", { name: "Nuevo evento", exact: true }).click();
  const e = dialog(page, "Nuevo evento");
  await e.getByLabel("Título").fill("Renovar póliza");
  await e.getByRole("button", { name: "Crear evento" }).click();
  await page.getByRole("button", { name: "Completar" }).click();
  await expect(page.getByRole("button", { name: "Reabrir" })).toBeVisible();
});
