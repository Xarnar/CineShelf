-- CineShelf - Initial Database Schema (T-02)
-- Tables: movies, user_movies, watch_history, lists, list_items
-- Includes indexes, updated_at triggers, and Row Level Security (RLS) policies.

-- ============================================================================
-- 1. Helper Functions
-- ============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ============================================================================
-- 2. Tables
-- ============================================================================

-- TMDB metadata cache
create table if not exists public.movies (
  tmdb_id integer primary key,
  title text not null,
  original_title text,
  overview text,
  poster_path text,
  backdrop_path text,
  release_year integer,
  runtime integer,
  genres jsonb not null default '[]'::jsonb,
  keywords jsonb not null default '[]'::jsonb,
  director text,
  vote_average numeric(3, 1),
  updated_at timestamptz not null default now()
);

-- Personal movie library and tracking
create table if not exists public.user_movies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tmdb_id integer not null references public.movies(tmdb_id),
  status text not null default 'pending'
    check (status in ('pending', 'watched', 'abandoned')),
  rating numeric(2, 1)
    check (
      rating is null
      or (rating >= 0.5 and rating <= 5.0 and (rating * 2) = floor(rating * 2))
    ),
  rewatch_intent text
    check (rewatch_intent is null or rewatch_intent in ('yes', 'neutral', 'no')),
  download_status text not null default 'not_requested'
    check (download_status in ('not_requested', 'to_download', 'downloading', 'downloaded')),
  notes text,
  watched_at timestamptz,
  rewatch_count integer not null default 0 check (rewatch_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_movies_user_tmdb_unique unique (user_id, tmdb_id)
);

-- Chronological watch and rewatch history
create table if not exists public.watch_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  user_movie_id uuid not null references public.user_movies(id) on delete cascade,
  tmdb_id integer not null references public.movies(tmdb_id),
  event_type text not null
    check (event_type in ('watched', 'rewatched', 'abandoned')),
  rating_at_time numeric(2, 1)
    check (
      rating_at_time is null
      or (
        rating_at_time >= 0.5
        and rating_at_time <= 5.0
        and (rating_at_time * 2) = floor(rating_at_time * 2)
      )
    ),
  notes text,
  watched_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- Custom user lists
create table if not exists public.lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text,
  icon text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Items within custom lists
create table if not exists public.list_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists(id) on delete cascade,
  user_movie_id uuid not null references public.user_movies(id) on delete cascade,
  position integer not null default 0,
  added_at timestamptz not null default now(),
  constraint list_items_list_user_movie_unique unique (list_id, user_movie_id)
);

-- ============================================================================
-- 3. Indexes
-- ============================================================================

create index if not exists idx_user_movies_user_status
  on public.user_movies (user_id, status);

create index if not exists idx_user_movies_user_download_status
  on public.user_movies (user_id, download_status);

create index if not exists idx_watch_history_user_watched_at
  on public.watch_history (user_id, watched_at desc);

create index if not exists idx_watch_history_user_movie_id
  on public.watch_history (user_movie_id);

create index if not exists idx_lists_user_id
  on public.lists (user_id);

create index if not exists idx_list_items_list_position
  on public.list_items (list_id, position);

-- ============================================================================
-- 4. Triggers (updated_at)
-- ============================================================================

drop trigger if exists trg_movies_set_updated_at on public.movies;
create trigger trg_movies_set_updated_at
  before update on public.movies
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_user_movies_set_updated_at on public.user_movies;
create trigger trg_user_movies_set_updated_at
  before update on public.user_movies
  for each row
  execute function public.set_updated_at();

drop trigger if exists trg_lists_set_updated_at on public.lists;
create trigger trg_lists_set_updated_at
  before update on public.lists
  for each row
  execute function public.set_updated_at();

-- ============================================================================
-- 5. Row Level Security (RLS)
-- ============================================================================

alter table public.movies enable row level security;
alter table public.user_movies enable row level security;
alter table public.watch_history enable row level security;
alter table public.lists enable row level security;
alter table public.list_items enable row level security;

-- movies: authenticated users can read, insert, and update cached TMDB metadata
create policy "movies_select_authenticated"
  on public.movies
  for select
  to authenticated
  using (true);

create policy "movies_insert_authenticated"
  on public.movies
  for insert
  to authenticated
  with check (true);

create policy "movies_update_authenticated"
  on public.movies
  for update
  to authenticated
  using (true)
  with check (true);

-- user_movies: strict ownership per user
create policy "user_movies_select_own"
  on public.user_movies
  for select
  to authenticated
  using (auth.uid() = user_id);

create policy "user_movies_insert_own"
  on public.user_movies
  for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "user_movies_update_own"
  on public.user_movies
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "user_movies_delete_own"
  on public.user_movies
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- watch_history: strict ownership per user
create policy "watch_history_select_own"
  on public.watch_history
  for select
  to authenticated
  using (auth.uid() = user_id);

create policy "watch_history_insert_own"
  on public.watch_history
  for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "watch_history_update_own"
  on public.watch_history
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "watch_history_delete_own"
  on public.watch_history
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- lists: strict ownership per user
create policy "lists_select_own"
  on public.lists
  for select
  to authenticated
  using (auth.uid() = user_id);

create policy "lists_insert_own"
  on public.lists
  for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "lists_update_own"
  on public.lists
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "lists_delete_own"
  on public.lists
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- list_items: ownership verified through parent list (and user_movie on insert/update)
create policy "list_items_select_own"
  on public.list_items
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.lists l
      where l.id = list_items.list_id
        and l.user_id = auth.uid()
    )
  );

create policy "list_items_insert_own"
  on public.list_items
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.lists l
      where l.id = list_items.list_id
        and l.user_id = auth.uid()
    )
    and exists (
      select 1
      from public.user_movies um
      where um.id = list_items.user_movie_id
        and um.user_id = auth.uid()
    )
  );

create policy "list_items_update_own"
  on public.list_items
  for update
  to authenticated
  using (
    exists (
      select 1
      from public.lists l
      where l.id = list_items.list_id
        and l.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1
      from public.lists l
      where l.id = list_items.list_id
        and l.user_id = auth.uid()
    )
    and exists (
      select 1
      from public.user_movies um
      where um.id = list_items.user_movie_id
        and um.user_id = auth.uid()
    )
  );

create policy "list_items_delete_own"
  on public.list_items
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.lists l
      where l.id = list_items.list_id
        and l.user_id = auth.uid()
    )
  );
