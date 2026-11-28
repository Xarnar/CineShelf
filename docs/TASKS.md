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

## Mejoras Futuras / Post-MVP (Ideas del usuario)
- [ ] **UX de `🎲 ¿Qué veo hoy?`:** Mejorar la visualización del sorteo para que las películas no aparezcan simplemente una tras otra en el mismo espacio (ej. carrusel/ruleta horizontal, tarjetas deslizantes o revelación más cinematográfica).
- [ ] **Recomendaciones IA en App Móvil:** Exponer la lógica de recomendaciones con Gemini vía Supabase Edge Function (o consumiendo el endpoint desplegado de `apps/web`) para no exponer `GEMINI_API_KEY` en el cliente móvil.
- [ ] **Sincronización en vivo (Supabase Realtime):** Suscripción `postgres_changes` sobre `user_movies` y `lists` para que los cambios hechos en un dispositivo se reflejen automáticamente en el otro sin recargar.
