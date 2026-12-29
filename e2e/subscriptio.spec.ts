import { createAccount, day, dialog, expect, test } from "./server";

test("suscripción: pagar crea el gasto, avanza el ciclo y no se duplica; anular lo revierte", async ({ page, core }) => {
  await createAccount(page, "Tarjeta", "5000");
  await page.goto("/#/subscriptions");
  await page.getByRole("button", { name: /suscripción/i }).first().click();
  const d = dialog(page, "Nueva suscripción");
  await d.getByLabel("Nombre", { exact: true }).fill("Música");
  await d.getByLabel("Precio").fill("300");
  await d.getByLabel("Frecuencia").selectOption({ label: "Semanal" });
  await d.getByLabel("Fecha de contratación").fill(day());
  await d.getByLabel("Próximo cobro").fill(day());
  await d.getByLabel("Categoría").selectOption({ label: "Entretenimiento" });
  await d.getByRole("button", { name: "Crear suscripción" }).click();
  await expect(d).toBeHidden();

  await page.getByRole("button", { name: "Pagar Música" }).click();
  const p = dialog(page, "Registrar pago");
  await p.getByRole("button", { name: "Registrar pago" }).dblclick();
  await expect(p).toBeHidden();

  const sub = (await core.call("subscriptions_list"))[0];
  expect(sub.next_due_date).toBe(day(7));
  expect((await core.call("accounts_list"))[0].balance_minor).toBe(470000);
  const list = await core.call("transactions_list", {});
  expect(list.items).toHaveLength(1);
  expect(list.items[0].subscription_id).toBe(sub.id);
  await expect(core.call("subscription_pay", { subscription_id: sub.id, due_date: day(), paid_date: day() })).rejects.toThrow(/ya/i);

  await page.goto("/#/transactions");
  const row = page.getByRole("row", { name: /Música/ });
  await expect(row).toContainText("Suscripción");
  await row.getByRole("button", { name: /Acciones/ }).click();
  await page.getByRole("menuitem", { name: /Eliminar|Anular/ }).click();
  await dialog(page, "Anular pago de suscripción").getByRole("button", { name: "Anular pago" }).click();
  await expect(row).toHaveCount(0);
  expect((await core.call("subscriptions_list"))[0].next_due_date).toBe(day());
  expect((await core.call("accounts_list"))[0].balance_minor).toBe(500000);
});

test("pausar, reactivar y cancelar conservan el historial", async ({ page, core }) => {
  await core.call("demo_load");
  const paid = (await core.call("transactions_list", { search: "Gimnasio" })).items.length;
  expect(paid).toBeGreaterThan(0);
  await page.goto("/#/subscriptions");
  await page.getByRole("tab", { name: /Todas/ }).click();
  await page.getByRole("row", { name: /Gimnasio.*Activa/ }).click();
  const d = dialog(page, "Gimnasio");
  await d.getByRole("button", { name: "Pausar" }).click();
  await expect(d.getByText("Pausada", { exact: true })).toBeVisible();
  await d.getByRole("button", { name: "Reactivar" }).click();
  await expect(d.getByText("Activa", { exact: true })).toBeVisible();
  await d.getByRole("button", { name: "Cancelar suscripción" }).click();
  await dialog(page, "Cancelar suscripción").getByRole("button", { name: "Cancelar suscripción" }).click();
  await expect(d.getByText("Cancelada", { exact: true })).toBeVisible();
  expect((await core.call("transactions_list", { search: "Gimnasio" })).items).toHaveLength(paid);
});
