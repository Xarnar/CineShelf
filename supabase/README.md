# Base de Datos y Migraciones — CineShelf (Supabase)

Esta carpeta contiene las migraciones SQL de PostgreSQL para el proyecto **CineShelf**, incluyendo el esquema inicial, índices, triggers de actualización automática y políticas de **Row Level Security (RLS)**.

## Contenido

- `migrations/0001_initial_schema.sql`:
  - **Tablas:** `movies`, `user_movies`, `watch_history`, `lists`, `list_items`.
  - **Índices:** optimizados para consultas por usuario, estado, descargas, historial cronológico y orden de listas.
  - **Triggers:** actualización automática de `updated_at` en `movies`, `user_movies` y `lists`.
  - **RLS:** habilitado en todas las tablas; los datos personales están aislados por `auth.uid() = user_id` y `movies` actúa como caché compartida para usuarios autenticados.
- `migrations/0002_sagas_and_cast.sql`:
  - **Migración aditiva y segura sobre datos existentes:** añade `cast_members`, `collection_id`, `collection_name` y `release_date` a `public.movies`, junto con el índice parcial `idx_movies_collection_id`, sin modificar `user_movies`, `watch_history`, `lists` ni `list_items`.

---

## Cómo aplicar la migración

Puedes aplicar la migración de dos formas: directamente desde el **SQL Editor** de Supabase o mediante la **Supabase CLI**.

### Opción 1: Desde el SQL Editor de Supabase (sin CLI)

1. Abre tu proyecto en el [Dashboard de Supabase](https://supabase.com/dashboard).
2. En el menú lateral izquierdo, entra en **SQL Editor**.
3. Haz clic en **New query**.
4. Copia todo el contenido de `supabase/migrations/0001_initial_schema.sql` y pégalo en el editor.
5. Pulsa **Run** (o `Ctrl + Enter` / `Cmd + Enter`).
6. Verifica en **Table Editor** que aparezcan las 5 tablas (`movies`, `user_movies`, `watch_history`, `lists`, `list_items`) con el candado de RLS activo.

### Opción 2: Usando Supabase CLI (`supabase db push`)

1. Asegúrate de tener instalada la [Supabase CLI](https://supabase.com/docs/guides/cli).
2. Inicia sesión en tu cuenta:
   ```bash
   supabase login
   ```
3. Vincula este repositorio con tu proyecto remoto de Supabase (sustituye `<PROJECT_REF>` por el Reference ID de tu proyecto en **Project Settings → General**):
   ```bash
   supabase link --project-ref <PROJECT_REF>
   ```
4. Aplica las migraciones pendientes a la base de datos remota:
   ```bash
   supabase db push
   ```

---

## Verificación rápida

Tras aplicar la migración, puedes comprobar desde el **SQL Editor** que todas las tablas y políticas RLS están creadas:

```sql
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in ('movies', 'user_movies', 'watch_history', 'lists', 'list_items')
order by tablename;
```

Todas las filas deben mostrar `rowsecurity = true`.
