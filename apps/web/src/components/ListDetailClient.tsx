'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Film,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  MOVIE_STATUS_LABELS,
  getTmdbImageUrl,
  type ListItem,
  type MovieList,
  type MovieStatus,
  type UserMovieWithDetails,
} from '@cineshelf/shared';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { createClient } from '@/lib/supabase/client';

export interface ListItemWithDetails extends ListItem {
  user_movie: UserMovieWithDetails;
}

interface ListDetailClientProps {
  userId: string;
  initialList: MovieList;
  initialItems: ListItemWithDetails[];
  libraryMovies: UserMovieWithDetails[];
  loadError?: string | null;
}

const SUGGESTED_ICONS = ['🎬', '⭐', '🎃', '👻', '🍿', '❤️', '🔥', '🛸', '🧠', '🏆'];

const STATUS_BADGE_CLASSES: Record<MovieStatus, string> = {
  pending: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  watched: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  abandoned: 'border-red-500/40 bg-red-500/15 text-red-300',
};

export function ListDetailClient({
  userId,
  initialList,
  initialItems,
  libraryMovies,
  loadError,
}: ListDetailClientProps) {
  const router = useRouter();
  const [list, setList] = useState<MovieList>(initialList);
  const [items, setItems] = useState<ListItemWithDetails[]>(initialItems);

  useEffect(() => {
    setList(initialList);
  }, [initialList]);

  useEffect(() => {
    setItems(initialItems);
  }, [initialItems]);

  useRealtimeSync({
    userId,
    tables: ['user_movies', 'lists'],
    onSync: () => router.refresh(),
  });

  // Edit list metadata state
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(initialList.name);
  const [editDescription, setEditDescription] = useState(
    initialList.description ?? ''
  );
  const [editIcon, setEditIcon] = useState(initialList.icon ?? '');
  const [savingList, setSavingList] = useState(false);

  // Add from library state
  const [libraryQuery, setLibraryQuery] = useState('');
  const [addingUserMovieId, setAddingUserMovieId] = useState<string | null>(null);
  const [removingItemId, setRemovingItemId] = useState<string | null>(null);
  const [reorderingId, setReorderingId] = useState<string | null>(null);

  const [errorMessage, setErrorMessage] = useState<string | null>(
    loadError ?? null
  );
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const itemUserMovieIds = useMemo(
    () => new Set(items.map((item) => item.user_movie_id)),
    [items]
  );

  const availableMovies = useMemo(() => {
    const query = libraryQuery.trim().toLowerCase();

    return libraryMovies.filter((entry) => {
      if (itemUserMovieIds.has(entry.id)) {
        return false;
      }
      if (!query) {
        return true;
      }
      const title = entry.movie.title.toLowerCase();
      const originalTitle = entry.movie.original_title?.toLowerCase() ?? '';
      const director = entry.movie.director?.toLowerCase() ?? '';
      const year = entry.movie.release_year?.toString() ?? '';
      return (
        title.includes(query) ||
        originalTitle.includes(query) ||
        director.includes(query) ||
        year.includes(query)
      );
    });
  }, [libraryMovies, itemUserMovieIds, libraryQuery]);

  async function handleSaveList(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = editName.trim();
    if (!trimmedName) {
      setErrorMessage('El nombre de la lista no puede estar vacío.');
      return;
    }

    setSavingList(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from('lists')
        .update({
          name: trimmedName,
          description: editDescription.trim() || null,
          icon: editIcon.trim() || null,
        })
        .eq('id', list.id)
        .select('*')
        .single();

      if (error || !data) {
        setErrorMessage('No se pudieron guardar los cambios de la lista.');
        return;
      }

      setList(data as MovieList);
      setIsEditing(false);
      setSuccessMessage('Lista actualizada.');
      router.refresh();
    } catch {
      setErrorMessage('Ocurrió un error al actualizar la lista.');
    } finally {
      setSavingList(false);
    }
  }

  async function handleAddMovie(userMovie: UserMovieWithDetails) {
    setAddingUserMovieId(userMovie.id);
    setErrorMessage(null);
    setSuccessMessage(null);

    const nextPosition =
      items.length > 0
        ? Math.max(...items.map((item) => item.position)) + 1
        : 0;

    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from('list_items')
        .insert({
          list_id: list.id,
          user_movie_id: userMovie.id,
          position: nextPosition,
        })
        .select('id, list_id, user_movie_id, position, added_at')
        .single();

      if (error || !data) {
        setErrorMessage('No se pudo añadir la película a la lista.');
        return;
      }

      const createdItem: ListItemWithDetails = {
        ...(data as ListItem),
        user_movie: userMovie,
      };

      setItems((prev) => [...prev, createdItem]);
      setSuccessMessage(`«${userMovie.movie.title}» añadida a la lista.`);
      router.refresh();
    } catch {
      setErrorMessage('Ocurrió un error al añadir la película.');
    } finally {
      setAddingUserMovieId(null);
    }
  }

  async function handleRemoveItem(item: ListItemWithDetails) {
    setRemovingItemId(item.id);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('list_items')
        .delete()
        .eq('id', item.id)
        .eq('list_id', list.id);

      if (error) {
        setErrorMessage('No se pudo quitar la película de la lista.');
        return;
      }

      setItems((prev) => prev.filter((entry) => entry.id !== item.id));
      router.refresh();
    } catch {
      setErrorMessage('Ocurrió un error al quitar la película.');
    } finally {
      setRemovingItemId(null);
    }
  }

  async function handleMoveItem(index: number, direction: 'up' | 'down') {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= items.length) {
      return;
    }

    const movingItem = items[index];
    const previousItems = items;

    const reordered = [...items];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);

    const normalized = reordered.map((entry, idx) => ({
      ...entry,
      position: idx,
    }));

    const changedEntries = normalized.filter(
      (entry, idx) =>
        entry.id === moved.id ||
        entry.id === items[targetIndex].id ||
        entry.position !== items[idx]?.position
    );

    setItems(normalized);
    setReorderingId(movingItem.id);
    setErrorMessage(null);

    try {
      const supabase = createClient();
      const updates = await Promise.all(
        changedEntries.map((entry) =>
          supabase
            .from('list_items')
            .update({ position: entry.position })
            .eq('id', entry.id)
            .eq('list_id', list.id)
        )
      );

      const hasError = updates.some((res) => res.error !== null);
      if (hasError) {
        setItems(previousItems);
        setErrorMessage('No se pudo guardar el nuevo orden.');
        return;
      }

      router.refresh();
    } catch {
      setItems(previousItems);
      setErrorMessage('Ocurrió un error al reordenar la lista.');
    } finally {
      setReorderingId(null);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <Link
          href="/lists"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-zinc-400 transition-colors hover:text-amber-400"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Volver a listas</span>
        </Link>
      </div>

      <section className="rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-5 sm:p-6">
        {!isEditing ? (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-4">
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-950 text-3xl">
                {list.icon ? (
                  list.icon
                ) : (
                  <Film className="h-6 w-6 text-amber-400" />
                )}
              </span>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
                  {list.name}
                </h1>
                {list.description ? (
                  <p className="mt-1.5 max-w-2xl text-sm text-zinc-400">
                    {list.description}
                  </p>
                ) : null}
                <p className="mt-2 text-xs font-medium text-amber-400">
                  {items.length}{' '}
                  {items.length === 1 ? 'película en la lista' : 'películas en la lista'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setEditName(list.name);
                setEditDescription(list.description ?? '');
                setEditIcon(list.icon ?? '');
                setIsEditing(true);
                setErrorMessage(null);
              }}
              className="inline-flex items-center justify-center gap-2 self-start rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2 text-sm font-medium text-zinc-200 transition-colors hover:border-amber-500/50 hover:text-amber-300"
            >
              <Pencil className="h-4 w-4" />
              <span>Editar lista</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleSaveList} className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-zinc-100">
                Editar detalles de la lista
              </h2>
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
              <div>
                <label
                  htmlFor="edit-list-name"
                  className="mb-1.5 block text-xs font-medium text-zinc-400"
                >
                  Nombre *
                </label>
                <input
                  id="edit-list-name"
                  type="text"
                  required
                  maxLength={80}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-amber-500/60 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-list-icon"
                  className="mb-1.5 block text-xs font-medium text-zinc-400"
                >
                  Ícono (emoji)
                </label>
                <input
                  id="edit-list-icon"
                  type="text"
                  maxLength={8}
                  value={editIcon}
                  onChange={(e) => setEditIcon(e.target.value)}
                  placeholder="🎬"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-center text-lg text-zinc-100 focus:border-amber-500/60 focus:outline-none focus:ring-2 focus:ring-amber-500/20 sm:w-28"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {SUGGESTED_ICONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => setEditIcon(emoji)}
                  className={`flex h-9 w-9 items-center justify-center rounded-lg border text-base transition-colors ${
                    editIcon === emoji
                      ? 'border-amber-500/60 bg-amber-500/15'
                      : 'border-zinc-800 bg-zinc-950 hover:border-zinc-700'
                  }`}
                >
                  {emoji}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setEditIcon('')}
                className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
              >
                Sin ícono
              </button>
            </div>

            <div>
              <label
                htmlFor="edit-list-description"
                className="mb-1.5 block text-xs font-medium text-zinc-400"
              >
                Descripción
              </label>
              <textarea
                id="edit-list-description"
                rows={2}
                maxLength={280}
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-amber-500/60 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2 text-sm font-medium text-zinc-300 transition-colors hover:border-zinc-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingList}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:opacity-60"
              >
                <Check className="h-4 w-4" />
                <span>{savingList ? 'Guardando...' : 'Guardar cambios'}</span>
              </button>
            </div>
          </form>
        )}
      </section>

      {errorMessage ? (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300"
        >
          {errorMessage}
        </div>
      ) : null}

      {successMessage ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300"
        >
          {successMessage}
        </div>
      ) : null}

      <div className="grid gap-8 lg:grid-cols-[1.4fr_1fr]">
        {/* Películas en la lista */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-zinc-100">
              Orden de la lista
            </h2>
            {items.length > 1 ? (
              <span className="text-xs text-zinc-400">
                Usa las flechas para reordenar
              </span>
            ) : null}
          </div>

          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-12 text-center">
              <Film className="h-8 w-8 text-zinc-600" />
              <h3 className="mt-3 text-base font-semibold text-zinc-200">
                Esta lista está vacía
              </h3>
              <p className="mt-1 max-w-sm text-sm text-zinc-400">
                Añade películas desde tu biblioteca usando el panel de la
                derecha.
              </p>
            </div>
          ) : (
            <ol className="space-y-3">
              {items.map((item, index) => {
                const { movie } = item.user_movie;
                const posterUrl = getTmdbImageUrl(movie.poster_path, 'w185');
                const isFirst = index === 0;
                const isLast = index === items.length - 1;
                const isBusy =
                  reorderingId !== null || removingItemId === item.id;

                return (
                  <li
                    key={item.id}
                    className="flex items-center gap-3 rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-3 transition-colors hover:border-zinc-700 sm:gap-4 sm:p-4"
                  >
                    <span className="w-7 shrink-0 text-center text-sm font-bold text-amber-400">
                      #{index + 1}
                    </span>

                    <Link
                      href={`/movies/${movie.tmdb_id}`}
                      className="relative h-20 w-14 shrink-0 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950"
                    >
                      {posterUrl ? (
                        <Image
                          src={posterUrl}
                          alt={movie.title}
                          fill
                          sizes="56px"
                          className="object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-600">
                          <Film className="h-5 w-5" />
                        </div>
                      )}
                    </Link>

                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/movies/${movie.tmdb_id}`}
                        className="block truncate text-base font-semibold text-zinc-100 transition-colors hover:text-amber-300"
                      >
                        {movie.title}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                        {movie.release_year ? (
                          <span>{movie.release_year}</span>
                        ) : null}
                        {movie.runtime ? <span>· {movie.runtime} min</span> : null}
                        <span
                          className={`rounded-md border px-1.5 py-0.5 text-[11px] font-medium ${
                            STATUS_BADGE_CLASSES[item.user_movie.status]
                          }`}
                        >
                          {MOVIE_STATUS_LABELS[item.user_movie.status].label}
                        </span>
                        {item.user_movie.rating !== null ? (
                          <span className="inline-flex items-center gap-1 text-amber-300">
                            <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                            {item.user_movie.rating.toFixed(1).replace('.0', '')}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleMoveItem(index, 'up')}
                        disabled={isFirst || isBusy}
                        aria-label={`Subir ${movie.title}`}
                        title="Subir"
                        className="rounded-lg border border-zinc-800 bg-zinc-950 p-2 text-zinc-300 transition-colors hover:border-amber-500/40 hover:text-amber-300 disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveItem(index, 'down')}
                        disabled={isLast || isBusy}
                        aria-label={`Bajar ${movie.title}`}
                        title="Bajar"
                        className="rounded-lg border border-zinc-800 bg-zinc-950 p-2 text-zinc-300 transition-colors hover:border-amber-500/40 hover:text-amber-300 disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(item)}
                        disabled={isBusy}
                        aria-label={`Quitar ${movie.title} de la lista`}
                        title="Quitar de la lista"
                        className="rounded-lg border border-zinc-800 bg-zinc-950 p-2 text-zinc-400 transition-colors hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300 disabled:opacity-35"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {/* Añadir desde biblioteca */}
        <section className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-zinc-100">
              Añadir desde tu biblioteca
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Selecciona películas guardadas en tu colección que aún no están en
              esta lista.
            </p>
          </div>

          <div className="rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="search"
                value={libraryQuery}
                onChange={(e) => setLibraryQuery(e.target.value)}
                placeholder="Filtrar biblioteca por título o año..."
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
              />
            </div>

            <div className="mt-3 max-h-[460px] space-y-2 overflow-y-auto pr-1">
              {libraryMovies.length === 0 ? (
                <div className="py-8 text-center text-sm text-zinc-400">
                  <p>Tu biblioteca está vacía.</p>
                  <Link
                    href="/search"
                    className="mt-2 inline-block font-semibold text-amber-400 hover:text-amber-300"
                  >
                    Buscar películas en TMDB →
                  </Link>
                </div>
              ) : availableMovies.length === 0 ? (
                <p className="py-8 text-center text-sm text-zinc-400">
                  {libraryQuery.trim()
                    ? 'No hay películas disponibles que coincidan con tu búsqueda.'
                    : 'Todas las películas de tu biblioteca ya están en esta lista.'}
                </p>
              ) : (
                availableMovies.map((entry) => {
                  const posterUrl = getTmdbImageUrl(entry.movie.poster_path, 'w185');
                  const isAdding = addingUserMovieId === entry.id;

                  return (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="relative h-12 w-8 shrink-0 overflow-hidden rounded border border-zinc-800 bg-zinc-900">
                          {posterUrl ? (
                            <Image
                              src={posterUrl}
                              alt={entry.movie.title}
                              fill
                              sizes="32px"
                              className="object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-zinc-600">
                              <Film className="h-3.5 w-3.5" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <Link
                            href={`/movies/${entry.movie.tmdb_id}`}
                            className="block truncate text-sm font-medium text-zinc-100 hover:text-amber-300"
                          >
                            {entry.movie.title}
                          </Link>
                          <p className="text-xs text-zinc-500">
                            {entry.movie.release_year ?? 'Año desc.'} ·{' '}
                            {MOVIE_STATUS_LABELS[entry.status].label}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleAddMovie(entry)}
                        disabled={addingUserMovieId !== null}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-300 ring-1 ring-amber-500/30 transition-colors hover:bg-amber-500/25 disabled:opacity-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{isAdding ? 'Añadiendo...' : 'Añadir'}</span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
