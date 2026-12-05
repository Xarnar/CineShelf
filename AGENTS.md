# AGENTS.md — Contexto para Agentes de CineShelf

Este repositorio contiene **CineShelf**, una herramienta cinematográfica personal (Web + Móvil + Supabase) para gestionar tu biblioteca, seguimiento, listas, historial, descargas, selector aleatorio y recomendaciones personalizadas.

> **Filosofía del producto:** CineShelf NO busca ser IMDb, Letterboxd ni Stremio. Es una herramienta personal, rápida y conectada entre sí:
> `Buscar (TMDB) → Guardar → Organizar → Ver → Puntuar → Registrar → Recomendar → Decidir qué ver → Gestionar descarga`.

---

## 1. Arquitectura del Monorepo

- `apps/web` — Aplicación Web / PWA en **Next.js 15 (App Router, TypeScript, Tailwind CSS v4)**.
- `apps/mobile` — Aplicación Móvil en **Expo SDK 58 / React Native (Expo Router, TypeScript)**.
- `packages/shared` — Código compartido: tipos TypeScript, validaciones, cliente TMDB, estadísticas, filtros/ruleta (`¿Qué veo hoy?`), listas sugeridas y perfil de gustos.
- `tools/qbittorrent-sync` — Agente local en Node.js para sincronizar el estado de descargas con qBittorrent WebUI API v2 (incluyendo qBittorrent v5.2+).
- `tools/vlc-remote` — Agente local en Node.js para Windows que controla VLC vía interfaz HTTP (puerto `8081`), expone una API LAN autenticada (`8765`), cambia pantalla HDMI (`displayswitch.exe`), gestiona suspensión/apagado del PC y reporta progreso de qBittorrent.
- `supabase/` — Migraciones SQL (`0001_initial_schema.sql`, `0002_sagas_and_cast.sql`, `0003_realtime_publication.sql`) y políticas RLS.
- `docs/` — Arquitectura (`ARCHITECTURE.md`), backlog de tareas (`TASKS.md`), guía de despliegue (`DEPLOY.md`) y flujo de agentes (`AGENT_WORKFLOW.md`).

Gestor de paquetes: **npm workspaces** (Node 24+).

---

## 2. Reglas para cualquier Agente

1. **Lee antes de tocar:** Antes de implementar una tarea, lee `docs/ARCHITECTURE.md`, `docs/TASKS.md` y (si aplica) `docs/DEPLOY.md`.
2. **Scope estricto:** Limítate a los archivos y criterios de aceptación de la tarea asignada. No hagas refactors no solicitados fuera de tu alcance.
3. **Código compartido primero:** Toda lógica de dominio (tipos de película, estados, estadísticas, cliente TMDB, filtros de "¿Qué veo hoy?", perfil de gustos, listas sugeridas) va en `packages/shared`, nunca duplicada entre `apps/web` y `apps/mobile`.
4. **Seguridad y secretos:**
   - Nunca expongas `TMDB_API_KEY` ni `GEMINI_API_KEY` ni `SUPABASE_SERVICE_ROLE_KEY` en el cliente ni en el APK móvil; para Gemini en móvil se consume `/api/recommendations` de `apps/web` enviando `Authorization: Bearer <supabase_access_token>`.
   - Todas las tablas de usuario en Supabase deben tener **Row Level Security (RLS)** habilitado con políticas `auth.uid() = user_id`.
   - Toda migración nueva en `supabase/migrations/` debe ser **aditiva** para no perder datos existentes del usuario.
5. **Idioma:**
   - Código, nombres de símbolos, tablas, columnas y commits: **inglés** (ej. `user_movies`, `download_status`).
   - UI, textos visibles al usuario y documentación del proyecto: **español**.
6. **Git y Versionado:**
   - Usa Conventional Commits: `feat:`, `fix:`, `docs:`, `chore:`, `refactor:`.
   - Al terminar una tarea de `docs/TASKS.md`, actualiza su estado (`[x]`), verifica `npm run typecheck` y `npm run test` en la raíz, y si modificas `package.json` de cualquier workspace ejecuta `npm install` en la raíz para mantener `package-lock.json` sincronizado con EAS Build / Vercel.
7. **Alcance actual:** Las Fases 0–11 ya están implementadas (Web/PWA, Android Expo SDK 58, Sagas, Cast, Recomendaciones IA anti-spoilers, Listas sugeridas, qBittorrent Sync, Control Remoto VLC en PC + Móvil con auto-cambio a Solo TV y badge "En PC", sincronización en vivo con Supabase Realtime y progreso de qBittorrent en móvil). No implementes calendario, gráficas avanzadas ni importación/exportación salvo que el usuario lo pida explícitamente.
