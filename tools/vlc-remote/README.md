# CineShelf — VLC Remote (`tools/vlc-remote`)

Agente local en Node.js (Node 24+) para Windows que permite controlar **VLC Media Player** y opciones básicas de tu PC (cambio de pantalla HDMI y suspensión/apagado) desde la app móvil de **CineShelf** a través de tu red Wi-Fi / LAN local.

---

## 1. Requisitos previos

1. **Node.js 24+** instalado en tu PC con Windows.
2. **VLC Media Player** instalado (ruta por defecto: `C:\Program Files\VideoLAN\VLC\vlc.exe`).
   - No necesitas dejar VLC abierto: si no está en ejecución al pedir reproducir una película, el agente lo lanza automáticamente en segundo plano con la interfaz HTTP habilitada (`--extraintf http`).
   - Si prefieres abrir VLC manualmente, actívale la interfaz web en **Herramientas → Preferencias → Mostrar ajustes: Todo → Interfaz → Interfaces principales → Web** y configura la contraseña en **Lua → Lua HTTP** en el mismo puerto (`8081`).

---

## 2. Configurar variables de entorno

Copia `.env.example` a `.env` dentro de `tools/vlc-remote/`:

```bash
cp tools/vlc-remote/.env.example tools/vlc-remote/.env
```

Edita `tools/vlc-remote/.env` con tus datos:

```env
REMOTE_PORT=8765
REMOTE_TOKEN=un-token-largo-y-secreto
MEDIA_DIRS=D:\Peliculas;C:\Descargas

VLC_PATH=C:\Program Files\VideoLAN\VLC\vlc.exe
VLC_HTTP_PORT=8081
VLC_HTTP_PASSWORD=una-password-segura-para-vlc

SUPABASE_URL=https://tu-proyecto.supabase.co
SUPABASE_ANON_KEY=tu-anon-key
CINESHELF_EMAIL=tu-correo@ejemplo.com
CINESHELF_PASSWORD=tu-password

ENABLE_POWER_CONTROLS=true
AUTO_DISPLAY_SWITCH=false

# Opcional: integración con qBittorrent WebUI API v2
QBITTORRENT_URL=http://127.0.0.1:8080
QBITTORRENT_USERNAME=admin
QBITTORRENT_PASSWORD=
```

### Variables importantes

- **`REMOTE_PORT`** (por defecto `8765`): Puerto TCP en el que escucha el servidor LAN (`0.0.0.0:8765`).
- **`REMOTE_TOKEN`** *(obligatoria)*: Token secreto que protege todos los endpoints excepto `GET /health`. La app móvil debe enviarlo en el header `X-Remote-Token`.
- **`MEDIA_DIRS`**: Lista de carpetas permitidas separadas por `;`. El agente bloquea estrictamente cualquier intento de acceder a archivos fuera de estas carpetas (protección contra *path traversal*).
- **`VLC_HTTP_PORT`** (por defecto `8081`): Puerto local (`127.0.0.1`) que usa VLC para su API HTTP interna. Se recomienda `8081` para no chocar con qBittorrent (`8080`).
- **`ENABLE_POWER_CONTROLS`**: Ponlo en `false` si quieres deshabilitar los endpoints de suspensión y apagado del PC.
- **`AUTO_DISPLAY_SWITCH`**: Si está en `true`, al iniciar reproducción vía `POST /play` cambiará automáticamente la pantalla a modo `external` (`displayswitch.exe /external`).
- **`QBITTORRENT_URL`**, **`QBITTORRENT_USERNAME`**, **`QBITTORRENT_PASSWORD`** *(opcionales)*: Si configuras `QBITTORRENT_URL` (ej. `http://127.0.0.1:8080`), el endpoint `GET /torrents` consultará la WebUI API v2 de qBittorrent (compatible con v5.2+) para mostrar el progreso de descargas en tiempo real desde la app móvil. Si `QBITTORRENT_URL` se deja vacío, la función queda desactivada sin errores.

---

## 3. Puertos y Firewall de Windows

Para que tu teléfono en la misma red Wi-Fi pueda conectarse al PC en el puerto `8765`, debes permitir el tráfico entrante en el **Firewall de Windows** (solo en red privada/local):

Abre **PowerShell como Administrador** y ejecuta:

```powershell
New-NetFirewallRule -DisplayName "CineShelf VLC Remote (TCP 8765)" -Direction Inbound -Protocol TCP -LocalPort 8765 -Action Allow -Profile Private
```

- El puerto **`8081`** de VLC solo se usa en `127.0.0.1` (localhost); **no** necesita abrirse en el firewall.
- Al iniciar el agente, imprimirá en consola las direcciones IP LAN disponibles (por ejemplo `http://192.168.1.42:8765`) para copiarlas en la app móvil de CineShelf.

---

## 4. Ejecución

Desde la raíz del monorepo:

```bash
npm start --workspace=@cineshelf/vlc-remote
```

---

## 5. Inicio fácil en Windows (sin abrir terminal)

- **Opción A — Doble clic:** Crea un acceso directo en tu Escritorio de `tools/vlc-remote/iniciar-remote.bat`. Con doble clic se inicia al instante mostrando la consola y las IPs LAN.
- **Opción B — Segundo plano al encender Windows (invisible):**
  1. Presiona `Win + R`, escribe `shell:startup` y pulsa Enter.
  2. Crea ahí un acceso directo de `tools/vlc-remote/iniciar-oculto.vbs`.
  3. Así el agente arrancará automáticamente en segundo plano cada vez que enciendas tu PC, sin mostrar ninguna ventana.

---

## 6. Endpoints de la API LAN

Todos los endpoints excepto `GET /health` requieren el header `X-Remote-Token: <REMOTE_TOKEN>`.

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/health` | Comprobación mínima (`{ "ok": true }`, público) |
| `GET` | `/status` | Estado en vivo de VLC (`VlcPlaybackStatus` + `matchedTmdbId`) |
| `GET` | `/library` | Películas locales emparejadas con Supabase (`?refresh=1` para refrescar caché) |
| `GET` | `/files?dir=...` | Explorador seguro de carpetas y subtítulos dentro de `MEDIA_DIRS` |
| `GET` | `/torrents` | Progreso en vivo de descargas de qBittorrent (`TorrentsStatusResponse`, opcional) |
| `POST` | `/play` | Reproduce por `{ "path", "fullscreen?" }` o `{ "tmdbId", "fullscreen?" }` |
| `POST` | `/command` | Envía cualquier `VlcCommandRequest` (play, pause, seek, volumen, pistas, subtítulos, delays) |
| `POST` | `/system/display` | Cambia modo de pantalla (`external`, `extend`, `internal`, `clone`) |
| `POST` | `/system/power` | Acciones de energía (`suspend`, `shutdown` con `delaySeconds`, `abort_shutdown`) |
