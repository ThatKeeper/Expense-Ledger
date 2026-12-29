# Instalación en Windows

Requisitos: Windows 10 (1803 o posterior) o Windows 11, de 64 bits.

1. Abre `Finance Desk_1.1.0_x64-setup.exe`. Se instala solo para tu usuario y no pide permisos de administrador.
2. El instalador **no está firmado** con un certificado comercial, así que SmartScreen puede mostrar «Windows protegió su PC». Si obtuviste el archivo de este repositorio, elige **Más información** y **Ejecutar de todas formas**.
3. Abre Finance Desk desde el menú Inicio.

Finance Desk usa Microsoft Edge WebView2, incluido en Windows 11 y en los Windows 10 actualizados. Solo si falta, el instalador lo descarga de Microsoft; ese es el único momento en que hace falta conexión. En un equipo sin internet, instala antes el «Evergreen Standalone Installer» de WebView2.

## Dónde están tus datos

`%APPDATA%\app.financedesk.desktop\`

- `finance-desk.db`: la base de datos. No la copies mientras la aplicación esté abierta; usa **Settings → Datos y copias**.
- `backups\`: copias de seguridad, salvo que elijas otra carpeta.

## Actualizar

Crea una copia de seguridad y ejecuta el instalador nuevo encima. Si la versión cambia la estructura de la base de datos, la aplicación guarda otra copia automática antes de actualizarla.

## Desinstalar

Configuración de Windows → Aplicaciones → Finance Desk. El desinstalador pregunta si quieres borrar también los datos; por defecto se conservan.

## Cambiar de equipo

En el equipo anterior crea una copia y llévate el archivo `.fdbackup`. En el nuevo: **Settings → Datos y copias → Restaurar desde archivo**.

Para usar dos equipos a la vez, consulta [Sincronizar con otro PC](MANUAL.md#sincronizar-con-otro-pc).
