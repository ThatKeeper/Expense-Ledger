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

## Subscriptions

Añade el servicio con su precio, frecuencia y cuenta de pago. La aplicación **no cobra nada ni se conecta a bancos**: cuando hayas pagado, pulsa **Pagar** y confirma.

Al confirmar se crea el gasto y el vencimiento avanza. Un mismo vencimiento no puede pagarse dos veces.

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

## Atajos

| Tecla | Acción |
|---|---|
| Ctrl+K | Buscar en movimientos, suscripciones, cuentas y metas |
| Ctrl+N | Nueva transacción |
| Esc | Cerrar la ventana actual |

El calendario de los campos de fecha sigue el formato de Windows; el resto de la aplicación, el que elijas en Settings.
