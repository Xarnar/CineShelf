# Backlog y Roadmap de Tareas — CineShelf

Este archivo es la fuente de verdad para coordinar agentes (tanto subagentes desde el chat central como chats independientes).
Cuando completes una tarea, márcala con `[x]` y registra cualquier nota relevante.

---

## Fase 0: Base del Monorepo y Base de Datos

- [x] **T-01: Inicializar `packages/shared`**
  - **Objetivo:** Crear tipos TypeScript (`Movie`, `UserMovie`, `WatchHistoryEntry`, `MovieList`, `ListItem`, estados de seguimiento y descarga), constantes en español (etiquetas de estados) y utilidades de validación.
  - **Archivos:** `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/src/types/*`, `packages/shared/src/constants/*`.
  - **DoD:** `npm run typecheck` pasa en `packages/shared`.
- [x] **T-02: Migraciones SQL y RLS en Supabase**
  - **Objetivo:** Escribir el esquema SQL inicial (`movies`, `user_movies`, `watch_history`, `lists`, `list_items`), índices, triggers de `updated_at` y políticas RLS.
  - **Archivos:** `supabase/migrations/0001_initial_schema.sql`, `supabase/README.md`.
  - **DoD:** SQL válido listo para aplicar en el proyecto de Supabase del usuario (`supabase db push` o SQL Editor).

## Fase 1: Cliente TMDB, Autenticación y App Web Base

- [x] **T-03: Cliente TMDB en `packages/shared`**
  - **Objetivo:** Implementar funciones tipadas para buscar películas (`/search/movie`), obtener detalle completo con créditos/keywords (`/movie/{id}?append_to_response=credits,keywords`) y discover (`/discover/movie`).
  - **Archivos:** `packages/shared/src/tmdb/*`.
  - **DoD:** Funciones exportadas y test unitario básico con mocks.
- [x] **T-04: Scaffold de `apps/web` (Next.js + Tailwind + Supabase Auth)**
  - **Objetivo:** Inicializar Next.js App Router con Tailwind CSS, diseño oscuro cinematográfico, cliente Supabase SSR/Browser, login/registro y layout principal con navegación.
  - **Archivos:** `apps/web/*`.
  - **DoD:** `npm run build` / `typecheck` verde y login funcional con Supabase.

## Fase 2: Biblioteca Personal y Seguimiento (Web)

- [x] **T-05: Búsqueda TMDB y Añadir a Biblioteca**
  - **Objetivo:** Buscador en vivo de TMDB (vía API Route de Next.js para proteger la key), guardar caché en `movies` y crear entrada en `user_movies`.
  - **Archivos:** `apps/web/src/app/api/tmdb/*`, `apps/web/src/app/search/*`.
  - **DoD:** Se puede buscar una película, ver resultados y añadirla a la biblioteca en Supabase.
- [x] **T-06: Biblioteca, Ficha de Película y Edición Personal**
  - **Objetivo:** Grid de biblioteca con filtros (estado, género, descarga), ficha detallada (póster, año, géneros, duración, sinopsis) y formulario para editar estado (`pendiente`/`vista`/`abandonada`), calificación (`0.5–5` estrellas), `¿La volvería a ver?`, estado de descarga, notas y fecha vista, además de eliminar.
  - **Archivos:** `apps/web/src/app/library/*`, `apps/web/src/app/movies/[id]/*`.
  - **DoD:** CRUD completo sincronizado con Supabase y registro automático en `watch_history` cuando cambia a vista/revisionado/abandonada.

## Fase 3: Listas, Historial, Descargas y Selector Aleatorio

- [x] **T-07: Listas Personalizadas**
  - **Objetivo:** Crear/editar/eliminar listas, añadir/quitar películas y reordenarlas (drag & drop o botones subir/bajar persistiendo `position`).
  - **Archivos:** `apps/web/src/app/lists/*`.
  - **DoD:** Listas persistidas en `lists` y `list_items` con orden guardado.
- [x] **T-08: Historial y Gestión Rápida de Descargas**
  - **Objetivo:** Vista cronológica de `watch_history` (vistas, abandonadas, puntuaciones, revisionados) y vista/filtro dedicado para gestionar descargas (`No solicitada → Por descargar → Descargando → Descargada`).
  - **Archivos:** `apps/web/src/app/history/*`, `apps/web/src/app/downloads/*`.
  - **DoD:** Historial muestra eventos reales y se puede avanzar el estado de descarga en 1 clic.
- [x] **T-09: Selector Aleatorio (`🎲 ¿Qué veo hoy?`)**
  - **Objetivo:** Lógica pura en `packages/shared` + modal/página interactiva en Web con filtros (solo pendientes, género, solo descargadas, duración máxima) y ruleta/selección animada.
  - **Archivos:** `packages/shared/src/picker/*`, `apps/web/src/components/RandomPicker*`.
  - **DoD:** Devuelve una película aleatoria que cumple los filtros y permite abrir su ficha o volver a sortear.

## Fase 4: Dashboard y Recomendaciones Híbridas (IA + Heurística)

- [x] **T-10: Dashboard Personal**
  - **Objetivo:** Pantalla principal con contadores (pendientes, vistas, por descargar), últimas vistas, género más visto, género mejor puntuado, recomendación destacada y botón rápido `🎲 ¿Qué veo hoy?`.
  - **Archivos:** `packages/shared/src/stats/*`, `apps/web/src/app/page.tsx`.
  - **DoD:** Métricas calculadas desde datos reales de Supabase.
- [x] **T-11: Motor de Recomendaciones (Heurístico + Gemini)**
  - **Objetivo:** Calcular perfil de gustos en `packages/shared`, consultar candidatos en TMDB excluyendo vistas/abandonadas/no-rewatch, y generar explicaciones naturales con Gemini (con fallback determinista).
  - **Archivos:** `packages/shared/src/recommendations/*`, `supabase/functions/recommend/*` o `apps/web/src/app/api/recommendations/*`, `apps/web/src/app/recommendations/*`.
  - **DoD:** Muestra recomendaciones con explicación legible y botón directo para añadir a biblioteca / por descargar.

## Fase 5: App Móvil (Expo / React Native)

- [x] **T-12: Scaffold de `apps/mobile` (Expo Router + Supabase Auth)**
  - **Objetivo:** Configurar Expo Router, NativeWind o StyleSheet con tema oscuro, Supabase Auth con AsyncStorage/SecureStore y tabs principales (Dashboard, Biblioteca, Buscar, Listas, Perfil/Historial).
  - **Archivos:** `apps/mobile/*`.
  - **DoD:** App arranca en Expo Go / emulador y autentica contra el mismo proyecto Supabase.
- [x] **T-13: Pantallas Core Móviles**
  - **Objetivo:** Dashboard, Biblioteca con filtros rápidos, Ficha con edición de estado/estrellas/descarga, Búsqueda TMDB, Listas y `🎲 ¿Qué veo hoy?` reutilizando `packages/shared`.
  - **Archivos:** `apps/mobile/src/app/*`.
  - **DoD:** Cambios hechos en móvil se reflejan al instante en Web y viceversa.

---

## Fase 6: Quick Wins de UX (Web + Móvil)

- [x] **T-14: Ficha Completa Previa (sin añadir aún a biblioteca)**
  - **Objetivo:** Permitir abrir `/movies/[id]` (Web) y `/movie/[id]` (Móvil) para cualquier película de TMDB sin que esté en `user_movies`, mostrando su ficha completa y el botón "Añadir a mi biblioteca".
  - **Archivos:** `apps/web/src/app/api/tmdb/movie/[id]/route.ts`, `apps/web/src/app/movies/[id]/*`, `apps/mobile/src/app/movie/[id].tsx`, `apps/web/src/components/SearchMoviesClient.tsx`, `apps/mobile/src/app/(tabs)/search.tsx`.
- [x] **T-15: Paginación en Mi Biblioteca (Web) + Filtros por Puntaje y Género (Biblioteca y Búsqueda)**
  - **Objetivo:** Paginación en `LibraryClient.tsx` (ej. 24 películas por página), filtro por rango de calificación personal y TMDB en Biblioteca, y modo Explorar (`/discover/movie`) en `/search` con filtro por género y rango de puntaje TMDB.
  - **Archivos:** `apps/web/src/components/LibraryClient.tsx`, `apps/web/src/app/api/tmdb/discover/route.ts`, `apps/web/src/components/SearchMoviesClient.tsx`, `apps/mobile/src/app/(tabs)/library.tsx`.
- [x] **T-16: Modales Oscuros Personalizados en Android + Logo de CineShelf**
  - **Objetivo:** Reemplazar `Alert.alert` en `apps/mobile` por un `<ConfirmModal>` oscuro estilo CineShelf; adaptar `logo.png` a negro `#09090b` y ámbar `#f59e0b` e integrarlo en `apps/mobile` (`icon.png`, `adaptive-icon.png`) y `apps/web` (`icon.png`, `Navbar`).
  - **Archivos:** `apps/mobile/src/components/ConfirmModal.tsx`, `apps/mobile/assets/*`, `apps/mobile/app.json`, `apps/web/src/app/icon.png`, `apps/web/src/components/Navbar.tsx`.

## Fase 7: Sagas, Cast y Backfill Seguro (Sin perder datos)

- [x] **T-17: Migración Aditiva SQL (`0002_sagas_and_cast.sql`) y Backfill**
  - **Objetivo:** Añadir columnas opcionales a `movies` (`cast_members`, `collection_id`, `collection_name`, `release_date`) y crear endpoint/botón para rellenar metadatos faltantes de las películas ya guardadas sin tocar `user_movies`.
- [x] **T-18: Orden de Sagas en `¿Qué veo hoy?` y Sugerencia de Precuelas/Secuelas**
  - **Objetivo:** Excluir secuelas pendientes cuando una entrega anterior de la misma saga sigue pendiente; mostrar bloque de saga al ver ficha/añadir película.
- [x] **T-19: Cast Principal y Búsqueda por Actores**
  - **Objetivo:** Mostrar cast principal en ficha y permitir buscar películas por actor/persona (`/search/person`) en Web y Móvil, además de filtrar por actor en Biblioteca.

## Fase 8: IA en Móvil y Listas Inteligentes

- [x] **T-20: Recomendaciones IA Seguras en Android**
  - **Objetivo:** Aceptar `Authorization: Bearer <supabase_access_token>` en `/api/recommendations` y crear pantalla de Recomendaciones en `apps/mobile` conectada a Vercel.
- [x] **T-21: Listas Sugeridas y Autogeneradas**
  - **Objetivo:** Añadir sugerencias inteligentes de listas en `/lists` (por duración, puntaje, género o Gemini) creables en 1 clic.

## Fase 9: Integración Local con qBittorrent

- [x] **T-22: Agente Local `tools/qbittorrent-sync`**
  - **Objetivo:** Script en Node.js para PC que consulta la WebUI API de qBittorrent y actualiza automáticamente `download_status` (`downloading` / `downloaded`) en Supabase.

## Fase 10: Control Remoto VLC en PC (`tools/vlc-remote` + `apps/mobile`)

- [x] **T-23: Contratos Compartidos y Matcher Reutilizable en `packages/shared`**
  - **Objetivo:** Definir los tipos TypeScript del control remoto VLC (estado de reproducción, pistas de audio/subtítulos, archivos locales, coincidencias con biblioteca, comandos VLC y controles Windows de pantalla/energía) y mover la lógica pura de normalización y emparejamiento (`normalizeText`, `parseTorrentTitleAndYear`, `findMatchingMovie`) desde `tools/qbittorrent-sync/src/matcher.ts` a `packages/shared` (dejando re-exportación compatible en `qbittorrent-sync`).
  - **Archivos:** `packages/shared/src/types/vlc.ts`, `packages/shared/src/media/matcher.ts`, `packages/shared/src/index.ts`, `tools/qbittorrent-sync/src/matcher.ts`.
  - **DoD:** `npm run typecheck` y `npm run test` en verde en todo el monorepo.
- [x] **T-24: Agente Local `tools/vlc-remote` (Windows PC + VLC HTTP API)**
  - **Objetivo:** Crear el workspace `@cineshelf/vlc-remote` en `tools/vlc-remote/` (con `.env.example`, `iniciar-remote.bat`, `iniciar-oculto.vbs` y `README.md`) que escanee `MEDIA_DIRS`, empareje archivos con la biblioteca de CineShelf en Supabase, lance `vlc.exe` en pantalla completa con interfaz HTTP (puerto `8081` por defecto) y exponga una API LAN protegida con token (`X-Remote-Token`) para reproducción, volumen/mute, pistas de audio/subtítulos (`.srt`/`.ass` y delay), cambio de pantalla HDMI (`displayswitch.exe`) y suspensión/apagado de PC.
  - **Archivos:** `tools/vlc-remote/*`, `package-lock.json`.
  - **DoD:** API LAN funcional controlando VLC en Windows, `npm run typecheck` y tests del workspace en verde.
- [x] **T-25: Pantalla de Control Remoto en `apps/mobile`**
  - **Objetivo:** Habilitar tráfico HTTP local en Android (`usesCleartextTraffic` en `apps/mobile/app.json`) y crear la tab/pantalla **Remoto** con configuración de conexión PC (`AsyncStorage`), selector de películas emparejadas y explorador de carpetas, mando en vivo (progreso, play/pausa, stop, `±10s`/`±30s`, fullscreen, velocidad, volumen/mute, pistas de audio, subtítulos/externos/delay) y panel PC/TV (HDMI `Solo TV` / `Extender` / `Solo PC` y `Suspender` / `Apagar PC` con `ConfirmModal`).
  - **Archivos:** `apps/mobile/app.json`, `apps/mobile/src/app/(tabs)/_layout.tsx`, `apps/mobile/src/app/(tabs)/remote.tsx`, `apps/mobile/src/lib/vlcClient.ts`.
  - **DoD:** `npm run typecheck --workspace=@cineshelf/mobile` en verde y flujo completo operativo en LAN.
- [x] **T-26: Integración "▶ Ver en VLC" en Ficha + Auto-sugerencia de Vista (`apps/mobile`)**
  - **Objetivo:** Mostrar botón **"▶ Ver en VLC"** en `apps/mobile/src/app/movie/[id].tsx` cuando la película coincida con un archivo local en el agente PC, y ofrecer marcarla como `vista` y puntuarla cuando alcance ≥ 90% de reproducción o se detenga cerca del final.
  - **Archivos:** `apps/mobile/src/app/movie/[id].tsx`, `apps/mobile/src/app/(tabs)/remote.tsx`.
  - **DoD:** `npm run typecheck --workspace=@cineshelf/mobile` en verde y flujo directo ficha → VLC → registro en biblioteca/historial.

## Fase 11: Sincronización en Vivo y Pulido Pre-Despliegue

- [x] **T-27: Sincronización en Vivo con Supabase Realtime (`apps/web` + `apps/mobile`)**
  - **Objetivo:** Crear migración aditiva `supabase/migrations/0003_realtime_publication.sql` para asegurar que `user_movies` y `lists` estén en `supabase_realtime`, e implementar hooks de suscripción `postgres_changes` (filtrados por `user_id` y con debounce ~300ms) en `apps/web` y `apps/mobile` para refrescar Dashboard, Biblioteca, Listas e Historial/Descargas automáticamente sin recargar.
  - **Archivos:** `supabase/migrations/0003_realtime_publication.sql`, `apps/web/src/hooks/useRealtimeSync.ts`, `apps/mobile/src/hooks/useRealtimeSync.ts`, pantallas principales de ambas apps.
  - **DoD:** `npm run typecheck` y `npm run test` en verde, con limpieza de canales al desmontar.
- [x] **T-28: Progreso de Descargas de qBittorrent en Móvil (`packages/shared` + `tools/vlc-remote` + `apps/mobile`)**
  - **Objetivo:** Definir `TorrentProgressItem` en `packages/shared/src/types/vlc.ts`, exponer `GET /torrents` en `tools/vlc-remote` (leyendo qBittorrent WebUI API v2 si `QBITTORRENT_URL` está configurado en `.env`, o devolviendo `{ enabled: false, torrents: [] }` si no) y mostrar en la pantalla **Remoto** de `apps/mobile` el listado de descargas activas/recientes con progreso `%` y velocidad.
  - **Archivos:** `packages/shared/src/types/vlc.ts`, `packages/shared/src/index.ts`, `tools/vlc-remote/.env.example`, `tools/vlc-remote/src/qbittorrent.ts`, `tools/vlc-remote/src/server.ts`, `apps/mobile/src/lib/vlcClient.ts`, `apps/mobile/src/app/(tabs)/remote.tsx`.
  - **DoD:** `npm run typecheck` y `npm run test` en verde.
- [x] **T-29: Auto-cambio a Solo TV al Reproducir + Badge "En PC" en Biblioteca (`apps/mobile`)**
  - **Objetivo:** Añadir toggle persistente en `AsyncStorage` (*"Cambiar a Solo TV al reproducir"*) para que `playFile` / `playTmdbMovie` ejecute `setDisplayMode(config, 'external')` antes de abrir VLC cuando esté activo; y en `apps/mobile/src/app/(tabs)/library.tsx` consultar `getLibrary(config)` en segundo plano (si hay configuración LAN) para mostrar un badge discreto **"En PC"** en las películas disponibles localmente.
  - **Archivos:** `apps/mobile/src/lib/vlcClient.ts`, `apps/mobile/src/app/(tabs)/remote.tsx`, `apps/mobile/src/app/movie/[id].tsx`, `apps/mobile/src/app/(tabs)/library.tsx`.
  - **DoD:** `npm run typecheck --workspace=@cineshelf/mobile` en verde.
- [x] **T-30: Actualización de Documentación Pre-Despliegue (`AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/DEPLOY.md`)**
  - **Objetivo:** Documentar `tools/vlc-remote`, el control remoto LAN, Realtime (`0003_realtime_publication.sql`) y el estado completo de Fases 0–11 en `AGENTS.md`, `docs/ARCHITECTURE.md` y `docs/DEPLOY.md`.
  - **Archivos:** `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/DEPLOY.md`, `docs/TASKS.md`.
  - **DoD:** Documentación alineada con el proyecto y `npm run typecheck` + `npm run test` en verde.

---

## Fase 12: Estabilidad Móvil/VLC, Pantalla de Bloqueo y Recomendaciones v2

- [x] **T-31: Fix de Sincronización, Timeout y Subtítulos en Remoto y Ficha Móvil (`tools/vlc-remote` + `apps/mobile`)**
  - **Objetivo:** Resolver tres problemas detectados en uso real:
    1. **Bucle infinito en `Remoto > Biblioteca` y `Archivos`:** En `apps/mobile/src/app/(tabs)/remote.tsx`, el `useEffect` de carga perezosa incluye `isLoadingLibrary`/`libraryItems.length` (y `isLoadingFiles`/`directoryListing`) en sus dependencias, lo que provoca recargas infinitas y parpadeo del banner rojo cuando la petición falla o devuelve `[]`. Usar un flag/ref de "intento realizado" por sección o disparar la carga solo al cambiar `activeSection` / `showSettings`, dejando la recarga manual explícita con botón/pull-to-refresh.
    2. **Botón `"▶ Ver en VLC"` faltante en Ficha (`movie/[id].tsx`) y badge `"En PC"` lento (`library.tsx`):** Subir el timeout de `getLibrary` desde `3000` ms a `10000` ms (o usar un endpoint rápido `GET /library/match?tmdbId=...` con caché en memoria / refresco en segundo plano en `tools/vlc-remote/src/server.ts` y `media.ts`) y volver a comprobar al enfocar la ficha (`useFocusEffect`).
    3. **Subtítulos en Remoto:** En `tools/vlc-remote/src/vlc.ts`, ampliar la detección de pistas de subtítulos en `parseVlcStatus` (soportando variantes localizadas como `subtit*`, `spu`, `texto`/`text`, `subpicture`). En `apps/mobile/src/app/(tabs)/remote.tsx`, incluir dentro del modal de subtítulos una opción **"Desactivar subtítulos"** (`trackId: -1`) y listar también los subtítulos externos detectados del archivo en reproducción (`subtitleFiles` de `MatchedMovieMedia`, cargables en 1 toque con `add_subtitle`).
  - **Archivos:** `tools/vlc-remote/src/vlc.ts`, `tools/vlc-remote/src/vlc.test.ts`, `tools/vlc-remote/src/media.ts`, `tools/vlc-remote/src/server.ts`, `apps/mobile/src/lib/vlcClient.ts`, `apps/mobile/src/app/(tabs)/remote.tsx`, `apps/mobile/src/app/(tabs)/library.tsx`, `apps/mobile/src/app/movie/[id].tsx`.
  - **DoD:** `npm run typecheck` y `npm run test` en verde; sin bucles de recarga en `Biblioteca`/`Archivos` ante error o lista vacía; subtítulos embebidos y `.srt`/`.ass` externos accesibles desde el modal de subtítulos; `"▶ Ver en VLC"` visible de forma fiable en `movie/[id].tsx`.

- [x] **T-32: Cerrar VLC desde el Móvil y Reinicio Limpio al Cambiar Pantalla HDMI (`packages/shared` + `tools/vlc-remote` + `apps/mobile`)**
  - **Objetivo:** Permitir cerrar el proceso `vlc.exe` desde la app móvil y evitar el desbordamiento de ventana cuando se conecta el HDMI después de haber abierto VLC en el monitor del PC:
    1. Añadir la acción `'close_vlc'` a `VlcCommandRequest` en `packages/shared/src/types/vlc.ts`.
    2. En `tools/vlc-remote/src/vlc.ts` y `server.ts`, implementar `closeVlc()` (intentando comando HTTP `quit` o `taskkill /IM vlc.exe /F` en Windows y limpiando estado de pistas seleccionadas).
    3. Al cambiar modo de pantalla en `POST /system/display` (o antes de `switchWindowsDisplay('external')` en `POST /play` cuando `autoDisplaySwitch` está activo), si VLC está abierto en estado `'stopped'` (o antes de lanzar una nueva reproducción tras cambiar pantalla), cerrar la instancia previa de VLC y esperar ~800–1000 ms tras `displayswitch.exe` para que la nueva ventana de VLC nazca con la resolución y DPI de la TV.
    4. Añadir botón **"Cerrar VLC"** en la sección de controles de `apps/mobile/src/app/(tabs)/remote.tsx` (visible cuando `status.vlcRunning` es `true`) y actualizar `playWithDisplayPreference` en `vlcClient.ts` si aplica.
  - **Archivos:** `packages/shared/src/types/vlc.ts`, `tools/vlc-remote/src/vlc.ts`, `tools/vlc-remote/src/vlc.test.ts`, `tools/vlc-remote/src/server.ts`, `apps/mobile/src/lib/vlcClient.ts`, `apps/mobile/src/app/(tabs)/remote.tsx`.
  - **DoD:** `npm run typecheck` y `npm run test` en verde; pulsar "Cerrar VLC" termina `vlc.exe` en Windows y actualiza el estado a `vlcRunning: false`; cambiar a HDMI y reproducir no desborda la ventana de VLC.

- [x] **T-33: Motor de Recomendaciones v2 — Actores, Señales Negativas y Diversidad (`packages/shared` + `apps/web`)**
  - **Objetivo:** Enriquecer la personalización y evitar recomendaciones repetitivas:
    1. En `packages/shared/src/recommendations/tasteProfile.ts`, ampliar `TasteProfile` para incluir `topActors` (usando `cast_members` ya almacenado en `movies`), `preferredYearRange` (opcional, según favoritas) y `dislikedGenres` / `excludedKeywords` a partir de señales negativas (`rating <= 2.0`, `status === 'abandoned'` o `rewatch_intent === 'no'`).
    2. En `apps/web/src/app/api/recommendations/route.ts`, diversificar la búsqueda de candidatos en TMDB: rotar entre las top favoritas (no siempre `favoriteMovies[0]`), combinar `/discover/movie` (con géneros favoritos, exclusión de géneros rechazados y variación de página) y `/movie/{id}/similar` o `/movie/{id}/recommendations`, y filtrar secuelas si el usuario tiene una entrega anterior de la misma `collection_id` pendiente (si se dispone de ese dato) o ajustar el prompt de Gemini con `topActors` y gustos negativos (`evitar`).
    3. Actualizar/ampliar tests unitarios en `packages/shared/src/recommendations/tasteProfile.test.ts`.
  - **Archivos:** `packages/shared/src/recommendations/tasteProfile.ts`, `packages/shared/src/recommendations/tasteProfile.test.ts`, `apps/web/src/app/api/recommendations/route.ts`.
  - **DoD:** `npm run typecheck` y `npm run test` en verde; `TasteProfile` incluye actores y señales negativas manteniendo compatibilidad con la UI web y móvil.

- [x] **T-34: Controles de Remoto en Pantalla de Bloqueo Android (`apps/mobile`)**
  - **Objetivo:** Mostrar una notificación multimedia persistente y controles en la pantalla de bloqueo de Android mientras VLC esté reproduciendo/pausado en el PC:
    1. Integrar una sesión multimedia nativa Android compatible con Expo SDK 58 / EAS Build (ej. `react-native-track-player` con pista silenciosa en loop o módulo nativo `MediaSession`, configurando los permisos/servicios necesarios en `apps/mobile/app.json`).
    2. Sincronizar título de la película, estado (`playing` / `paused`) y progreso con `vlc-remote`, exponiendo acciones rápidas desde la pantalla de bloqueo / notificación: **Play / Pausa**, **Retroceder 10s (`-10s`)**, **Adelantar 10s (`+10s`)** y **Stop** (que detiene VLC y limpia la notificación).
    3. Añadir toggle opcional en ajustes de `Remoto` (*"Controles en pantalla de bloqueo"*) para activarlo/desactivarlo cuando el usuario quiera.
  - **Archivos:** `apps/mobile/modules/vlc-media-session/*`, `apps/mobile/plugins/withVlcMediaSession.js`, `apps/mobile/package.json`, `apps/mobile/app.json`, `apps/mobile/src/lib/vlcClient.ts`, `apps/mobile/src/lib/lockScreenRemote.ts`, `apps/mobile/src/app/(tabs)/remote.tsx`, `package-lock.json`.
  - **DoD:** `npm run typecheck --workspace=@cineshelf/mobile` en verde, `package-lock.json` sincronizado (`npm install` en raíz), y controles operativos desde notificación/pantalla de bloqueo en build Android (EAS).

---

## Mejoras Futuras / Post-MVP (Ideas del usuario)

- [x] **UX de `🎲 ¿Qué veo hoy?`:** Mejorar la visualización del sorteo para que las películas no aparezcan simplemente una tras otra en el mismo espacio (ej. carrusel/ruleta horizontal, tarjetas deslizantes o revelación más cinematográfica).
- [x] **Sincronización en vivo (Supabase Realtime):** Suscripción `postgres_changes` sobre `user_movies` y `lists` para que los cambios hechos en un dispositivo se reflejen automáticamente en el otro sin recargar.
