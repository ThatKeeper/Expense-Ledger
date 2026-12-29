# Manual de usuario

Las secciones aparecen en inglés; puedes verlas en español en **Settings → General → Nombres de las secciones**.

## Primeros pasos

1. **Crea tus cuentas** (Accounts → Nueva cuenta): una por cada lugar donde tienes dinero. El saldo inicial es el que tienen hoy; en una tarjeta con deuda, escríbelo negativo.
2. **Añade la tasa de cambio** si usas dólares u otra moneda (Settings → Monedas → Añadir tasa).
3. **Registra movimientos** con el botón «Nueva transacción», siempre visible. Su flecha ofrece ingreso, transferencia y suscripción.

Si prefieres probar antes, carga los **datos de demostración** desde Overview. Son ficticios, se anuncian con una franja y se eliminan por completo desde Settings → Datos y copias.

## Overview

El selector de la barra superior cambia el periodo (día, semana, mes, año o fechas concretas) y las flechas lo recorren. Verás el balance, ingresos, gastos y diferencia comparados con el periodo anterior, los pagos de los próximos 30 días, los gastos por categoría, los presupuestos y los últimos movimientos.

El **balance total** es de hoy y suma las cuentas activas convertidas a tu moneda principal. Si falta una tasa, la aplicación dice qué moneda quedó fuera en vez de inventar un valor.

## Transactions

- **Editar, duplicar, eliminar**: menú de los tres puntos de cada fila. Lo eliminado va a la papelera (Settings → Datos y copias).
- **Filtros**: se combinan entre sí. «Periodo elegido» puede cambiarse para buscar en todo el historial.
- **Ordenar**: pulsa el título de una columna.
- **Moneda extranjera**: en «Más detalles» elige la moneda del cargo. Se guardan el importe original y el que llegó a tu cuenta; cambiar una tasa después no altera ninguno.
- **Fecha futura**: el movimiento se muestra como programado y no afecta al saldo hasta ese día.
- **Transferencias**: mueven dinero entre cuentas y no cuentan como ingreso ni gasto.
- **Recurrentes**: salario, alquiler y similares. Puedes confirmarlos uno a uno o pedir que se registren solos al abrir la aplicación.
- **Programar salario** (en Recurrentes): marca los días del mes en que cobras, por ejemplo 15 y último, y qué ocurre si caen en fin de semana. Si un pago llega otro día o por otra cantidad, usa **Registrar con otra fecha o importe** en su menú; las próximas fechas no cambian.
- **Iconos**: se eligen solos según la descripción. Se reconocen 123 servicios (Netflix, Spotify, ChatGPT, Claude…) y palabras corrientes como salario, gasolina o alquiler; en otro caso se usa el icono de la categoría.

## Subscriptions

Añade el servicio con su precio, frecuencia y cuenta de pago. La aplicación **no cobra nada ni se conecta a bancos**: cuando hayas pagado, pulsa **Pagar** y confirma.

Al confirmar se crea el gasto y el vencimiento avanza. Un mismo vencimiento no puede pagarse dos veces.

- **Icono**: con «Automático según el nombre» aparece el logotipo del servicio al escribirlo. También puedes elegir otro logotipo o un icono.
- **Omitir**: avanza al siguiente vencimiento sin crear un gasto.
- **Anular un pago**: retira el gasto y deja el vencimiento pendiente. El registro anulado permanece visible.
- **Pausar**: deja de generar avisos y de contar en el coste hasta que la reactives.
- **Cancelar suscripción**: conserva todo el historial. No cancela el servicio con el proveedor.
- **Cambiar el precio** solo afecta a los pagos siguientes.
- «Quincenal» significa dos cobros al mes (24 al año).

El gasto creado por un pago se corrige desde el pago, para que ambos registros coincidan siempre.

## Budgets

Un presupuesto por categoría y periodo (semanal, mensual, anual o entre fechas). Avisa al llegar al porcentaje que elijas y al superar el límite.

## Savings Goals

Una aportación aparta dinero para una meta, pero **no cambia el saldo de tus cuentas**. Si además mueves el dinero, registra una transferencia. Con fecha límite, verás cuánto aportar al mes.

## Calendar

Reúne renovaciones, pagos, movimientos recurrentes, metas y tus propios eventos. Pulsa un día para ver el detalle y registrar pagos desde ahí.

## Reports

Ocho informes con periodo y filtros, exportables a PDF, CSV y JSON.

## Notificaciones

La campana reúne vencimientos, presupuestos, metas y eventos. En Settings eliges cuáles, con cuántos días de antelación y si aparecen en el escritorio. Se comprueban **mientras Finance Desk está abierto**.

## Copias de seguridad

En **Settings → Datos y copias**:

- **Crear copia** guarda y verifica un archivo `.fdbackup`. Elige una carpeta en otro disco o sincronizada para protegerte de un fallo del equipo.
- **Restaurar** sustituye los datos actuales; antes guarda una copia automática del estado actual. Se conservan las 10 automáticas más recientes y todas las manuales.
- **Exportar todo** genera un JSON legible con todos tus datos.
- **Importar CSV** añade movimientos. Ejemplo:

```csv
fecha,tipo,cantidad,cuenta,categoria,descripcion
2026-03-01,gasto,1250.75,Banco,Alimentación,Compra semanal
2026-03-02,ingreso,15000,Banco,Salario,Quincena
```

Las cuentas y categorías deben existir. Si una fila tiene un error no se importa ninguna y se indica cuál es.

Las copias y exportaciones **no están cifradas**: trátalas como un extracto bancario.

## Sincronizar con otro PC

Es opcional y está apagado. Usa un repositorio **privado** de GitHub que solo sirva para esto.

1. En **Settings → Sincronización**, pulsa **Crear en GitHub** y crea un repositorio privado y vacío.
2. Pulsa **Crear token**. En «Repository access» elige solo ese repositorio; en «Permissions», da a **Contents** el nivel **Read and write**. Copia el token: GitHub lo muestra una sola vez.
3. Escribe `usuario/repositorio`, pega el token y pulsa **Conectar y sincronizar**.
4. En el otro PC instala la misma versión de Finance Desk y repite el paso 3 con el mismo repositorio.

Con la sincronización automática se envían y reciben cambios al abrir, unos segundos después de cada edición y cada 5 minutos. **Ctrl+Mayús+S** o la nube de la barra superior lo hacen al momento. Sin internet la aplicación funciona igual y sincroniza cuando vuelve la conexión.

- Si ambos equipos ya tenían datos, la primera vez eliges entre combinarlos o quedarte con los de un lado.
- Si editas lo mismo en los dos, se conserva la edición más reciente y se avisa. Un mismo vencimiento pagado en ambos se registra una sola vez.
- Antes de aplicar cambios recibidos se guarda una copia automática.
- Los datos quedan **sin cifrar** dentro del repositorio: quien tenga acceso a él o a tu cuenta de GitHub puede leerlos. La aplicación no acepta repositorios públicos.
- El token tiene la fecha de caducidad que elijas en GitHub. Cuando caduque verás un aviso; desconecta y conecta de nuevo con otro.

## Atajos

**F1** muestra la lista completa. Los atajos generales no actúan con una ventana abierta, y los de una sola tecla o con Alt tampoco mientras escribes.

| Tecla | Acción |
|---|---|
| Ctrl+N | Nueva transacción |
| Alt+G, Alt+I, Alt+T | Nuevo gasto, ingreso, transferencia |
| Alt+S, Alt+R | Nueva suscripción, nuevo recurrente |
| Ctrl+1 … Ctrl+9 | Ir a cada sección, en el orden de la barra lateral |
| Alt+←, Alt+→, Alt+H | Periodo anterior, siguiente, volver a hoy |
| Ctrl+K o / | Buscar |
| Ctrl+B | Contraer o expandir la barra lateral |
| Ctrl+Mayús+L | Cambiar de tema |
| Ctrl+Mayús+S | Sincronizar ahora |
| Ctrl+Intro, Esc | Guardar o cerrar la ventana abierta |

Las animaciones se apagan en **Settings → General**.

El calendario de los campos de fecha sigue el formato de Windows; el resto de la aplicación, el que elijas en Settings.
