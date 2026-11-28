# CineShelf

Tu biblioteca cinematográfica personal sincronizada entre **Web**, **Celular** y **Supabase**.

## Funcionalidades Implementadas

1. **Biblioteca personal (TMDB):** Buscar por título, explorar por género/puntaje (`/discover`), buscar por actor/persona, ver ficha previa antes de añadir, paginación y filtros por estado, género, descarga y rango de calificación (`0.5★`–`5.0★`).
2. **Seguimiento detallado:** Estado (`pendiente`, `vista`, `abandonada`), calificación (`0.5` a `5` estrellas), intención de rewatched (`sí`, `neutral`, `no`), notas personales y fecha de visualización.
3. **Sagas y Cast:** Soporte de colecciones TMDB (precuelas/secuelas), reparto principal en fichas y backfill seguro para bibliotecas existentes.
4. **Listas personalizadas e inteligentes:** Crear/editar/reordenar listas y generar listas sugeridas automáticamente (heurísticas + Gemini).
5. **Recomendaciones personalizadas (Web y Móvil):** Basadas en tu historial y puntuaciones, con explicaciones naturales anti-spoilers generadas con IA (Gemini) y exclusión de ya vistas/abandonadas/no-rewatch.
6. **Selector aleatorio (`🎲 ¿Qué veo hoy?`):** Ruleta horizontal animada con filtros (estado, género, descarga, duración máxima, calificación mínima y respeto al orden de sagas).
7. **Gestión de descargas + qBittorrent Sync:** Flujo manual + agente local `tools/qbittorrent-sync` para actualizar automáticamente `Descargando` y `Descargada` desde tu PC.
8. **Historial y Dashboard:** Registro cronológico de vistas/revisionados/abandonadas y métricas personales sincronizadas vía **Supabase** (Celular ↔ Web/PWA ↔ DB).

## Estructura del Proyecto

```text
CineShelf/
├── apps/
│   ├── web/          # Next.js 15 / PWA (App Router + Tailwind v4)
│   └── mobile/       # Expo SDK 58 / React Native (Expo Router)
├── packages/
│   └── shared/       # Tipos, cliente TMDB, lógica de dominio, stats y filtros
├── tools/
│   └── qbittorrent-sync/ # Agente local Node.js para sincronizar descargas
├── supabase/         # Migraciones SQL aditivas y RLS
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DEPLOY.md
│   ├── AGENT_WORKFLOW.md
│   └── TASKS.md
├── AGENTS.md         # Guía de contexto para agentes
└── package.json      # Workspaces raíz
```

## Puesta en marcha rápida

1. Copia `.env.example` a `.env.local` (web) / `.env` (mobile y supabase) con tus credenciales de Supabase, TMDB y Gemini.
2. Instala dependencias desde la raíz:
   ```bash
   npm install
   ```
3. Revisa [docs/TASKS.md](docs/TASKS.md) para ver el roadmap de implementación paso a paso.
