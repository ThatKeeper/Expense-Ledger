# Finance Desk

Aplicación de escritorio para Windows que une dos módulos sobre una misma base de datos local:

- **Expense Ledger**: cuentas, movimientos, categorías, presupuestos y objetivos de ahorro.
- **Subscriptio**: suscripciones, vencimientos, pagos y su coste real.

Registrar el pago de una suscripción crea su gasto en el libro, avanza el próximo vencimiento y actualiza calendario, presupuestos e informes en una sola operación. Funciona sin conexión y sin cuentas. De forma opcional puede sincronizar dos o más equipos a través de un repositorio **privado** de GitHub del propio usuario.

## Documentación

- [Instalación en Windows](docs/INSTALACION.md)
- [Manual de usuario](docs/MANUAL.md)
- [Documentación técnica](docs/TECNICA.md)
- [Licencias de iconos y marcas](docs/LICENCIAS.md)

## Desarrollo

Requisitos: Node 22 o posterior, Rust estable y los [requisitos de Tauri 2](https://v2.tauri.app/start/prerequisites/) (en Windows: Visual Studio Build Tools con «Desarrollo para el escritorio con C++»).

```bash
npm ci
npm run tauri dev
```

Generar el instalador (queda en `target/release/bundle/nsis/`):

```bash
npm run tauri build
```

Comprobaciones:

| Comando | Qué comprueba |
|---|---|
| `npm run typecheck` | Tipos de la interfaz |
| `npm test` | Lectura de importes, fechas y validaciones |
| `npm run test:core` | Reglas financieras, integración, copias y persistencia |
| `npm run test:e2e` | Flujos completos: interfaz real sobre el núcleo real (antes: `npx playwright install chromium`; necesita git) |

GitHub Actions ejecuta todo esto en cada subida; además construye el instalador en Windows, lo instala, abre la aplicación dos veces y publica el resultado como artefacto `finance-desk-windows`.
