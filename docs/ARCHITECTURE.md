# Arquitectura de CineShelf

## 1. Visión General

CineShelf sigue una arquitectura **monorepo** con `npm workspaces` para compartir tipos, reglas de negocio y contratos de API entre la aplicación web y la móvil, usando **Supabase** como backend único (Auth, PostgreSQL, RLS y Edge Functions).

```text
+-------------------+       +-------------------+
|   apps/web        |       |   apps/mobile     |
|   (Next.js)       |       |   (Expo RN)       |
+---------+---------+       +---------+---------+
          |                           |
          +-------------+-------------+
                        |
                        v
            +-----------------------+
            |   packages/shared     |
            | (Tipos, TMDB, Filtros)|
            +-----------+-----------+
                        |
          +-------------+-------------+
          |                           |
          v                           v
+-------------------+       +-------------------+
|     Supabase      |       |     TMDB API      |
| Auth + Postgres   |       | (Metadatos/Buscar)|
| + Edge Functions  |       +-------------------+
| (Gemini AI Recs)  |
+-------------------+
```

---

## 2. Modelo de Datos (PostgreSQL / Supabase)

### `movies` (Caché de metadatos de TMDB)
Evita depender de llamadas constantes a TMDB al filtrar biblioteca, listas o usar el selector aleatorio.
- `tmdb_id` (integer, PK)
- `title` (text, not null)
- `original_title` (text)
- `overview` (text)
- `poster_path` (text)
- `backdrop_path` (text)
- `release_year` (integer)
- `runtime` (integer, minutos)
- `genres` (jsonb — array de `{ id: number, name: string }`)
- `keywords` (jsonb — array de strings/tags clave de TMDB para mejorar recomendaciones)
- `director` (text)
- `vote_average` (numeric(3,1))
- `cast_members` (jsonb — top 10 actores principales, añadido en `0002_sagas_and_cast.sql`)
- `collection_id` (integer — ID de saga/colección en TMDB, añadido en `0002_sagas_and_cast.sql`)
- `collection_name` (text — nombre de la saga en TMDB)
- `release_date` (text — fecha `YYYY-MM-DD` o `''` tras backfill)
- `updated_at` (timestamptz)

*Nota:* Lectura pública para usuarios autenticados; inserción/actualización cuando cualquier usuario añade o refresca una película desde TMDB.

### `user_movies` (Biblioteca y seguimiento personal)
- `id` (uuid, PK, default `gen_random_uuid()`)
- `user_id` (uuid, FK → `auth.users.id`, not null)
- `tmdb_id` (integer, FK → `movies.tmdb_id`, not null)
- `status` (text: `'pending' | 'watched' | 'abandoned'`, default `'pending'`)
- `rating` (numeric(2,1), check `rating >= 0.5 AND rating <= 5.0 AND (rating * 2) = floor(rating * 2)`, nullable)
- `rewatch_intent` (text: `'yes' | 'neutral' | 'no'`, nullable)
- `download_status` (text: `'not_requested' | 'to_download' | 'downloading' | 'downloaded'`, default `'not_requested'`)
- `notes` (text)
- `watched_at` (timestamptz, nullable)
- `rewatch_count` (integer, default `0`)
- `created_at` (timestamptz, default `now()`)
- `updated_at` (timestamptz, default `now()`)
- Constraint único: `(user_id, tmdb_id)`

### `watch_history` (Historial cronológico y revisionados)
Cada vez que el usuario marca una película como vista, la vuelve a ver o la abandona, se registra un evento aquí.
- `id` (uuid, PK)
- `user_id` (uuid, FK → `auth.users.id`, not null)
- `user_movie_id` (uuid, FK → `user_movies.id` ON DELETE CASCADE)
- `tmdb_id` (integer, FK → `movies.tmdb_id`, not null)
- `event_type` (text: `'watched' | 'rewatched' | 'abandoned'`, not null)
- `rating_at_time` (numeric(2,1), nullable)
- `notes` (text)
- `watched_at` (timestamptz, default `now()`)
- `created_at` (timestamptz, default `now()`)

### `lists` & `list_items` (Listas personalizadas)
- `lists`:
  - `id` (uuid, PK)
  - `user_id` (uuid, FK → `auth.users.id`, not null)
  - `name` (text, not null)
  - `description` (text)
  - `icon` (text, opcional emoji/nombre de icono)
  - `created_at`, `updated_at`
- `list_items`:
  - `id` (uuid, PK)
  - `list_id` (uuid, FK → `lists.id` ON DELETE CASCADE)
  - `user_movie_id` (uuid, FK → `user_movies.id` ON DELETE CASCADE)
  - `position` (integer, not null, default `0`)
  - `added_at` (timestamptz, default `now()`)
  - Constraint único: `(list_id, user_movie_id)`

---

## 3. Motor de Recomendaciones Híbrido

Para cumplir con explicaciones naturales ("Te recomiendo esta porque te gustaron películas de terror psicológico con protagonistas aislados") sin depender 100% de llamadas caras o lentas:

1. **Capa 1 — Perfil de gustos (Determinista en `packages/shared`):**
   - Analiza `user_movies` con `rating >= 3.5` o `rewatch_intent = 'yes'`.
   - Extrae top géneros, directores frecuentes, rango de años y keywords de TMDB.
   - Construye la lista de exclusión: `tmdb_id` ya en `user_movies` con `status = 'watched'`, `status = 'abandoned'` o `rewatch_intent = 'no'`.
2. **Capa 2 — Candidatos TMDB:**
   - Consulta `/discover/movie` o `/movie/{id}/recommendations` en TMDB usando los géneros y keywords principales, filtrando los IDs excluidos.
3. **Capa 3 — Explicación con IA (Gemini vía API Route `/api/recommendations`):**
   - Usa `gemini-3.5-flash-lite` (configurable vía `GEMINI_MODEL`) con **regla estricta anti-spoilers** (basar explicaciones en sinopsis oficial, tono, género y dirección, sin revelar giros de trama).
   - Acepta tanto cookies web como `Authorization: Bearer <supabase_access_token>` para que `apps/mobile` consuma las recomendaciones de forma segura sin exponer `GEMINI_API_KEY`.
   - Si no hay `GEMINI_API_KEY` o falla la red, hace fallback automático a `buildFallbackExplanation` ("Porque puntuaste alto películas de...").

---

## 4. Selector Aleatorio (`🎲 ¿Qué veo hoy?`)

Ejecución 100% local/instantánea con ruleta horizontal animada sobre los datos cacheados de `user_movies` + `movies`:
- Filtros soportados:
  - `status` (ej. solo `'pending'`)
  - `genre` (cualquiera o específico)
  - `downloadStatus` (ej. solo `'downloaded'`)
  - `maxRuntime` (minutos máximos)
  - `minRating` (para modo "rewatch de favoritas")
  - `respectSagaOrder` (`true` por defecto — excluye secuelas mientras exista una entrega anterior de la misma `collection_id` en estado `'pending'`)

---

## 5. Gestión de Descargas y qBittorrent Sync

- **En Web/Móvil:** Cambio manual de estado en la ficha y vista rápida (`not_requested` → `to_download` → `downloading` → `downloaded`).
- **Sincronización automática (`tools/qbittorrent-sync`):** Agente local en Node.js que consulta la WebUI API v2 de qBittorrent (compatible con qBittorrent v5.2+ `HTTP 204` y cookie `QBT_SID_<port>`), empareja torrents contra `title` y `original_title` (con normalización de números/artículos y año ±1) y actualiza `user_movies.download_status` en Supabase.

---

## 6. Control Remoto VLC (`tools/vlc-remote` + `apps/mobile`)

Permite controlar la reproducción local en el PC Windows desde la app móvil en la misma red Wi-Fi (LAN):

- **Arquitectura y puertos:** `tools/vlc-remote` expone una API HTTP local en el puerto `8765` (por defecto) y controla `vlc.exe` mediante su interfaz HTTP local en el puerto `8081`.
- **Seguridad LAN:** Todos los endpoints (excepto `/health`) exigen la cabecera `X-Remote-Token` configurada en `REMOTE_TOKEN`.
- **Emparejamiento compartido:** Escanea `MEDIA_DIRS` y reutiliza la lógica pura de emparejamiento de `@cineshelf/shared` (`normalizeText`, `parseTorrentTitleAndYear`, `findMatchingMovie`) contra la biblioteca del usuario en Supabase para habilitar **"▶ Ver en VLC"**, el badge **"En PC"** en Biblioteca y la auto-sugerencia de marcar como vista al finalizar.
- **Controles de Windows y descargas:** Expone acciones de pantalla HDMI (`displayswitch.exe` — *Solo TV*, *Extender*, *Solo PC*, incluyendo cambio automático opcional al reproducir), energía (*Suspender* / *Apagar PC*) y el endpoint opcional `GET /torrents` para mostrar el progreso en vivo de qBittorrent en la app móvil cuando `QBITTORRENT_URL` está configurado.

---

## 7. Sincronización en Vivo (Supabase Realtime)

- La migración aditiva `supabase/migrations/0003_realtime_publication.sql` asegura que las tablas `user_movies` y `lists` estén publicadas en `supabase_realtime`.
- Tanto `apps/web` como `apps/mobile` usan un hook `useRealtimeSync` suscrito a `postgres_changes` (filtrado por `user_id` y con *debounce* de ~300 ms) para refrescar Dashboard, Biblioteca, Listas e Historial/Descargas automáticamente entre dispositivos sin recargar manualmente.
