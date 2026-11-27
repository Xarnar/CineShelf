# AGENTS.md — Contexto para Agentes de CineShelf

Este repositorio contiene **CineShelf**, una herramienta cinematográfica personal (Web + Móvil + Supabase) para gestionar tu biblioteca, seguimiento, listas, historial, descargas, selector aleatorio y recomendaciones personalizadas.

> **Filosofía del producto:** CineShelf NO busca ser IMDb, Letterboxd ni Stremio. Es una herramienta personal, rápida y conectada entre sí:
> `Buscar (TMDB) → Guardar → Organizar → Ver → Puntuar → Registrar → Recomendar → Decidir qué ver → Gestionar descarga`.

---

## 1. Arquitectura del Monorepo

- `apps/web` — Aplicación Web en **Next.js (App Router, TypeScript, Tailwind CSS)**.
- `apps/mobile` — Aplicación Móvil en **Expo / React Native (Expo Router, TypeScript)**.
- `packages/shared` — Código compartido: tipos TypeScript, esquemas de validación, cliente TMDB, lógica de filtros/selector aleatorio y motor heurístico de recomendaciones.
- `supabase/` — Migraciones SQL, políticas RLS, tipos de base de datos y Edge Functions.
- `docs/` — Arquitectura (`ARCHITECTURE.md`) y backlog de tareas (`TASKS.md`).

Gestor de paquetes: **npm workspaces** (Node 24+).

---

## 2. Reglas para cualquier Agente

1. **Lee antes de tocar:** Antes de implementar una tarea, lee `docs/ARCHITECTURE.md` y la tarea correspondiente en `docs/TASKS.md`.
2. **Scope estricto:** Limítate a los archivos y criterios de aceptación de la tarea asignada. No hagas refactors no solicitados fuera de tu alcance.
3. **Código compartido primero:** Toda lógica de dominio (tipos de película, estados, cálculos de estadísticas, cliente TMDB, filtros de "¿Qué veo hoy?") va en `packages/shared`, nunca duplicada entre `apps/web` y `apps/mobile`.
4. **Seguridad y secretos:**
   - Nunca expongas `TMDB_API_KEY` (v3/v4) ni `GEMINI_API_KEY` ni `SUPABASE_SERVICE_ROLE_KEY` en el cliente si puede evitarse; usa Route Handlers de Next.js o Supabase Edge Functions para llamadas con secretos (especialmente Gemini y TMDB).
   - Todas las tablas de usuario en Supabase deben tener **Row Level Security (RLS)** habilitado con políticas `auth.uid() = user_id`.
5. **Idioma:**
   - Código, nombres de símbolos, tablas, columnas y commits: **inglés** (ej. `user_movies`, `download_status`).
   - UI, textos visibles al usuario y documentación del proyecto: **español**.
6. **Git y Versionado:**
   - Usa Conventional Commits: `feat:`, `fix:`, `docs:`, `chore:`, `refactor:`.
   - Al terminar una tarea de `docs/TASKS.md`, actualiza su estado (`[x]`) y verifica que el proyecto compile/pase typecheck (`npm run typecheck` o el script correspondiente del workspace).
7. **MVP vs Extras:** No implementes integraciones de qBittorrent, sagas, calendario o importación/exportación salvo que la tarea lo pida explícitamente (solo deja el campo `download_status` preparado).
