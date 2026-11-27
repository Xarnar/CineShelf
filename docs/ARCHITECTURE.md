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
3. **Capa 3 — Explicación con IA (Gemini vía Supabase Edge Function / API Route):**
   - Envía el perfil resumido del usuario (top películas favoritas + géneros/keywords) y los 5-10 candidatos seleccionados a Gemini para que elija los mejores y redacte la explicación personalizada en español.
   - Si no hay `GEMINI_API_KEY` o falla la red, hace fallback automático a una explicación basada en plantillas ("Porque puntuaste alto películas de Terror y Thriller...").

---

## 4. Selector Aleatorio (`🎲 ¿Qué veo hoy?`)

Ejecución 100% local/instantánea sobre los datos cacheados de `user_movies` + `movies`:
- Filtros soportados:
  - `status` (ej. solo `'pending'`)
  - `genres` (uno o varios, o cualquiera)
  - `downloadStatus` (ej. solo `'downloaded'`)
  - `maxRuntime` (minutos máximos)
  - `minRating` (para modo "rewatch de favoritas")

---

## 5. Gestión de Descargas (MVP → Futuro qBittorrent)

- **MVP:** Cambio manual de estado en la ficha y vista rápida (`not_requested` → `to_download` → `downloading` → `downloaded`).
- **Post-MVP:** Un servicio local o webhook podrá actualizar `user_movies.download_status` consultando la API de qBittorrent sin cambiar el esquema de la app.
