# Documentación técnica

## Arquitectura

```
src/                    Interfaz: React, TypeScript, Tailwind
  app/ layouts/         Rutas, periodo global, ventanas, barra lateral y superior
  components/           Controles y gráficas compartidas
  modules/              expense-ledger, subscriptio, accounts, budgets, savings, calendar, reports, settings, overview
  services/             api.ts (transporte) y queries.ts (caché e invalidación)
  utils/                Importes, fechas y validaciones
src-tauri/              Ventana nativa: diálogos, avisos, abrir enlaces, credenciales
crates/finance-core/    Todas las reglas financieras y SQLite
  migrations/           Esquema versionado
  tests/                Pruebas de integración
crates/dev-server/      Puente HTTP local para desarrollo y E2E; no se distribuye
e2e/                    Pruebas de extremo a extremo
```

La interfaz llama a `App::call(comando, argumentos)`, una lista cerrada. Cada escritura se ejecuta en **una sola transacción SQL**: o se aplica entera o no se aplica. Por eso pagar una suscripción (pago, gasto y nuevo vencimiento) no puede quedar a medias.

El núcleo no depende de Tauri, así que se prueba sin ventana. La interfaz no contiene reglas financieras.

## Decisiones

| Decisión | Motivo |
|---|---|
| Importes como enteros en unidades menores (centavos) | Sin errores de coma flotante |
| Tasas como texto decimal y cálculo con `rust_decimal` | Exactitud; se redondea una sola vez, al final de cada total |
| `amount_minor` siempre en la moneda de la cuenta; el cargo original se guarda aparte | El saldo es exacto y una tasa nueva no reescribe el pasado |
| Tasa de una fecha = última vigente hasta ese día (o la más antigua si no hay anterior) | Los informes históricos son estables |
| Los totales informan de las monedas sin tasa (`missing`) | Nunca se suma un valor inventado |
| «Vencida» se deriva de la fecha, no se guarda | No puede quedar desactualizada |
| `anchor_day` en las frecuencias | Un cobro del día 31 vuelve al 31 tras pasar por febrero |
| Borrado lógico de movimientos y anulación de pagos | Recuperación y trazabilidad |
| Saldos calculados, no almacenados | No pueden divergir de los movimientos |

**Pagos duplicados.** Un índice único parcial sobre `(subscription_id, due_date)`, que excluye los anulados, lo impide en la propia base de datos, aunque la interfaz fallase.

## Base de datos

SQLite en modo WAL con claves foráneas activas. Tablas: `currencies`, `exchange_rates`, `accounts`, `categories`, `transactions`, `recurring_rules`, `subscriptions`, `subscription_payments`, `budgets`, `savings_goals`, `savings_contributions`, `financial_events`, `app_settings`, `notification_states` y `demo_records`.

**Añadir una migración:** crea `migrations/0002_….sql` y añádela a `MIGRATIONS` en `db.rs`. No edites una ya publicada. La versión se guarda en `PRAGMA user_version`; antes de migrar se hace una copia automática, y una base de datos de una versión posterior se rechaza sin tocarla.

**Copias.** Se crean con la API de SQLite y se verifican (integridad, identificador de aplicación y versión). La restauración valida el archivo antes de sustituir nada.

## Sincronización

`crates/finance-core/src/sync/`. Usa git de verdad (libgit2 incluido en el programa; no hace falta instalar git) con un repositorio local en `sync/repo.git`.

1. Descarga la rama `main` del repositorio privado.
2. Combina a tres bandas, registro a registro: último estado común, este equipo y el remoto. Los campos que dependen entre sí viajan juntos. Una edición gana a un borrado, y entre dos ediciones gana la más reciente.
3. Resuelve duplicados que la base de datos prohíbe (mismo vencimiento, categoría, tasa o presupuesto) y repone lo que otro registro todavía necesita.
4. Guarda una copia, aplica todo en una transacción y comprueba la integridad. Si algo no cuadra, no cambia nada.
5. Crea el commit y lo sube. Si otro equipo se adelantó, repite desde el paso 1; nunca fuerza la subida.

Los datos se guardan como JSON ordenado por tabla en `data/`. Antes de cada uso se comprueba que el repositorio no se pueda leer sin identificarse. No se comparten la carpeta de copias, el estado de la barra lateral, las tablas compactas ni los avisos leídos.

Las pruebas usan un servidor git local con token (`git http-backend`); `FINANCE_DESK_GIT` lo indica al puente de desarrollo.

## Seguridad

- La interfaz no puede usar la red: la CSP solo permite recursos propios y la comunicación interna. La única conexión es la sincronización opcional, que abre el núcleo contra `github.com` y solo si el usuario la configura.
- El token de GitHub se guarda en el Administrador de credenciales de Windows; no entra en la base de datos, las copias, los registros ni el repositorio.
- Permisos de Tauri limitados a `core:default` y a comandos propios. La interfaz no puede leer archivos ni ejecutar programas.
- Las rutas proceden siempre de un diálogo del sistema abierto por Rust. Para abrir la web de una suscripción se envía su identificador; solo se admiten `http` y `https`.
- Consultas con parámetros; las columnas de ordenación salen de una lista fija.
- Validación en la interfaz (Zod) y de nuevo en el núcleo, que es la que decide.
- Los CSV exportados neutralizan las celdas que una hoja de cálculo ejecutaría como fórmula.
- La base de datos **no está cifrada**: la protege tu usuario de Windows.

## Desarrollo en navegador

```bash
npm run dev:browser
```

```bash
npm run dev
```

Abre `http://localhost:5173`. Usa el núcleo real con datos en `.dev-data/`; los diálogos nativos se sustituyen por rutas fijas.

Compilación cruzada desde Linux (requiere `nsis`, `mingw-w64` y el destino de Rust):

```bash
npx tauri build --target x86_64-pc-windows-gnu --bundles nsis
```

## Limitaciones conocidas y extensiones previstas

- **Avisos con la aplicación cerrada**: no existen. Extensión: icono en la bandeja e inicio con Windows (`tauri-plugin-autostart`).
- **Presupuestos sin historial de importes**: cambiar la cantidad la aplica también a periodos pasados. Extensión: tabla de versiones por fecha de vigencia.
- **Instalador sin firma**: requiere un certificado de firma de código; se configura en `bundle.windows`.
- **Sin cifrado** de base de datos ni copias. Extensión: SQLCipher.
- **Textos de la interfaz en español** en el propio código; otro idioma exigiría extraerlos.
- **Tasas manuales**, por diseño: la aplicación no consulta servicios externos.
- **La sincronización depende del reloj** de cada equipo para decidir qué edición es más reciente. Windows lo ajusta solo; un reloj muy desviado podría hacer ganar a la edición anterior.
- **Los equipos deben usar la misma versión**: si el repositorio tiene un formato más nuevo, la aplicación pide actualizar y no lo toca.
- **El historial de git conserva lo borrado**: vaciar la papelera no elimina versiones anteriores del repositorio.
