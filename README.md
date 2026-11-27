# CineShelf

Tu biblioteca cinematográfica personal sincronizada entre **Web**, **Celular** y **Supabase**.

## Funcionalidades del MVP

1. **Biblioteca personal (TMDB):** Buscar películas, añadirlas, ver ficha completa (póster, año, géneros, duración, sinopsis) y editar/eliminar.
2. **Seguimiento detallado:** Estado (`pendiente`, `vista`, `abandonada`), calificación (`0.5` a `5` estrellas), intención de rewatched (`sí`, `neutral`, `no`), notas personales y fecha de visualización.
3. **Listas personalizadas:** Crear listas (ej. *Terror*, *Halloween*, *Favoritas*), añadir/quitar películas y reordenarlas.
4. **Recomendaciones personalizadas:** Basadas en tu historial y puntuaciones, con explicaciones naturales generadas con IA (Gemini) y exclusión de películas ya vistas, abandonadas o marcadas como "no volvería a verla".
5. **Selector aleatorio (`🎲 ¿Qué veo hoy?`):** Elige una película de tu biblioteca con filtros (estado, género, descarga, duración máxima).
6. **Gestión de descargas:** Flujo manual `No solicitada → Por descargar → Descargando → Descargada` (preparado para futura integración con qBittorrent).
7. **Historial:** Registro cronológico de películas vistas, abandonadas, puntuaciones y revisionados.
8. **Sincronización:** Autenticación y base de datos en **Supabase** para mantener Celular ↔ Web ↔ DB sincronizados.
9. **Dashboard personal:** Resumen con pendientes, vistas, por descargar, últimas vistas, género más visto, género mejor puntuado, recomendación destacada y acceso rápido a *¿Qué veo hoy?*.

## Estructura del Proyecto

```text
CineShelf/
├── apps/
│   ├── web/          # Next.js (App Router + Tailwind)
│   └── mobile/       # Expo / React Native (Expo Router)
├── packages/
│   └── shared/       # Tipos, cliente TMDB, lógica de dominio y filtros
├── supabase/         # Migraciones SQL, RLS y Edge Functions
├── docs/
│   ├── ARCHITECTURE.md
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
