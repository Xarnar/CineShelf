# CineShelf — qBittorrent Sync (`tools/qbittorrent-sync`)

Agente local en Node.js (Node 24+) que consulta la **WebUI API** de qBittorrent en tu PC y actualiza automáticamente `download_status` (`downloading` / `downloaded`) de tus películas en **CineShelf (Supabase)**.

---

## 1. Activar la WebUI en qBittorrent

1. Abre **qBittorrent** en tu PC.
2. Ve a **Herramientas → Opciones → Web UI**.
3. Marca la casilla **Interfaz Web (Control remoto)**.
4. Verifica el puerto (por defecto `8080`, es decir `http://127.0.0.1:8080`).
5. Configura un usuario y contraseña en la sección **Autenticación** (o marca *Omitir autenticación para clientes en localhost* si solo lo usarás localmente).
6. Haz clic en **Aplicar** y **Aceptar**.

---

## 2. Configurar variables de entorno

Copia `.env.example` a `.env` dentro de `tools/qbittorrent-sync/`:

```bash
cp tools/qbittorrent-sync/.env.example tools/qbittorrent-sync/.env
```

Edita `tools/qbittorrent-sync/.env` con tus datos:

```env
QBITTORRENT_URL=http://127.0.0.1:8080
QBITTORRENT_USERNAME=admin
QBITTORRENT_PASSWORD=tu-password-qbittorrent
SUPABASE_URL=https://tu-proyecto.supabase.co
SUPABASE_ANON_KEY=tu-anon-key
CINESHELF_EMAIL=tu-correo@ejemplo.com
CINESHELF_PASSWORD=tu-password-cineshelf
SYNC_INTERVAL_SECONDS=30
```

---

## 3. Ejecución

### Modo prueba (una sola pasada sin escribir en Supabase)

Desde la raíz del monorepo:

```bash
npm run once --workspace=@cineshelf/qbittorrent-sync -- --dry-run
```

### Una sola pasada real

```bash
npm run once --workspace=@cineshelf/qbittorrent-sync
```

### Modo continuo (cada `SYNC_INTERVAL_SECONDS` segundos)

```bash
npm start --workspace=@cineshelf/qbittorrent-sync
```

---

## 4. Cómo empareja las películas

- Limpia del nombre del torrent etiquetas comunes (`1080p`, `2160p`, `4K`, `BluRay`, `WEB-DL`, `x264`, `x265`, `HEVC`, `DTS`, `AAC`, corchetes, puntos, etc.) y extrae el año si está presente.
- Compara de forma normalizada (sin acentos ni puntuación) contra `title` y `original_title` de tu biblioteca en CineShelf.
- Si el torrent incluye año, valida que coincida con `release_year` (±1 año de tolerancia) para distinguir remakes.
- Nunca degrada una película que ya está marcada como `downloaded` a `downloading`.

---

## 5. Inicio fácil en Windows (sin abrir terminal)

- **Opción A — Doble clic:** Crea un acceso directo en tu Escritorio de `tools/qbittorrent-sync/iniciar-sync.bat`. Con doble clic se inicia al instante.
- **Opción B — Segundo plano al encender Windows (invisible):**
  1. Presiona `Win + R`, escribe `shell:startup` y pulsa Enter.
  2. Crea ahí un acceso directo de `tools/qbittorrent-sync/iniciar-oculto.vbs`.
  3. Así arrancará automáticamente en segundo plano cada vez que enciendas tu PC, sin mostrar ninguna ventana.
