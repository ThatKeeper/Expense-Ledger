import { defineConfig } from "@playwright/test";

/** La interfaz real contra el núcleo real; `npm run test:e2e` compila antes el puente. */
export default defineConfig({
  testDir: "e2e",
  workers: 3,
  fullyParallel: true,
  timeout: 60_000,
  expect: { timeout: 7_000 },
  reporter: "list",
  use: { baseURL: "http://localhost:5173", viewport: { width: 1366, height: 820 }, locale: "es-DO", trace: "off", contextOptions: { reducedMotion: "reduce" } },
  webServer: { command: "npx vite", url: "http://localhost:5173", reuseExistingServer: !process.env.CI },
});
