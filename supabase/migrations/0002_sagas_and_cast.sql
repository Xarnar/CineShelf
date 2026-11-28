-- 0002_sagas_and_cast.sql
-- Migración aditiva para soportar sagas/colecciones, reparto principal y fecha de lanzamiento completa.
-- 100% segura sobre datos existentes; no modifica user_movies, watch_history, lists ni list_items.

ALTER TABLE public.movies
  ADD COLUMN IF NOT EXISTS cast_members jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS collection_id integer,
  ADD COLUMN IF NOT EXISTS collection_name text,
  ADD COLUMN IF NOT EXISTS release_date text;

CREATE INDEX IF NOT EXISTS idx_movies_collection_id
  ON public.movies(collection_id)
  WHERE collection_id IS NOT NULL;
