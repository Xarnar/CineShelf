-- 0003_realtime_publication.sql
-- Migración aditiva e idempotente para habilitar Supabase Realtime (postgres_changes)
-- sobre las tablas public.user_movies y public.lists.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_publication
    WHERE pubname = 'supabase_realtime'
  ) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'user_movies'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.user_movies;
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'lists'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.lists;
    END IF;
  END IF;
END $$;
