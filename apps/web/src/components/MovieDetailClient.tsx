'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  Clock,
  Film,
  History,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Star,
  Trash2,
  User,
  Users,
} from 'lucide-react';
import {
  DOWNLOAD_STATUS_LABELS,
  MOVIE_STATUS_LABELS,
  REWATCH_INTENT_LABELS,
  WATCH_EVENT_LABELS,
  getTmdbImageUrl,
  type DownloadStatus,
  type Movie,
  type MovieStatus,
  type RewatchIntent,
  type TmdbCollection,
  type UserMovieWithDetails,
  type WatchEventType,
  type WatchHistoryEntry,
} from '@cineshelf/shared';
import { createClient } from '@/lib/supabase/client';

interface MovieDetailClientProps {
  initialUserMovie: UserMovieWithDetails | null;
  previewMovie?: Movie | null;
  initialHistory: WatchHistoryEntry[];
}

const STATUS_OPTIONS: MovieStatus[] = ['pending', 'watched', 'abandoned'];
const DOWNLOAD_OPTIONS: DownloadStatus[] = [
  'not_requested',
  'to_download',
  'downloading',
  'downloaded',
];
const REWATCH_OPTIONS: RewatchIntent[] = ['yes', 'neutral', 'no'];

const EVENT_BADGE_CLASSES: Record<WatchEventType, string> = {
  watched: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  rewatched: 'border-violet-500/40 bg-violet-500/15 text-violet-300',
  abandoned: 'border-red-500/40 bg-red-500/15 text-red-300',
};

function toDateInputValue(isoString: string | null): string {
  if (!isoString) {
    return '';
  }
  return isoString.slice(0, 10);
}

function toIsoFromDateInput(dateValue: string): string | null {
  if (!dateValue) {
    return null;
  }
  return new Date(`${dateValue}T12:00:00.000Z`).toISOString();
}

function formatDisplayDate(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function StarRatingInput({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (next: number | null) => void;
}) {
  const [hoverValue, setHoverValue] = useState<number | null>(null);
  const displayed = hoverValue ?? value ?? 0;

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div
        className="inline-flex items-center gap-1"
        onMouseLeave={() => setHoverValue(null)}
        role="group"
        aria-label="Selector de calificación de 0.5 a 5 estrellas"
      >
        {[1, 2, 3, 4, 5].map((starIndex) => {
          const halfVal = starIndex - 0.5;
          const fullVal = starIndex;
          const isFull = displayed >= fullVal;
          const isHalf = !isFull && displayed >= halfVal;

          return (
            <div key={starIndex} className="relative h-8 w-8">
              <Star className="h-8 w-8 text-zinc-700" />
              {isHalf && (
                <div className="pointer-events-none absolute inset-0 w-1/2 overflow-hidden">
                  <Star className="h-8 w-8 fill-amber-400 text-amber-400" />
                </div>
              )}
              {isFull && (
                <Star className="pointer-events-none absolute inset-0 h-8 w-8 fill-amber-400 text-amber-400" />
              )}

              <button
                type="button"
                aria-label={`${halfVal} estrellas`}
                onMouseEnter={() => setHoverValue(halfVal)}
                onClick={() => onChange(value === halfVal ? null : halfVal)}
                className="absolute inset-y-0 left-0 w-1/2 cursor-pointer focus:outline-none"
              />
              <button
                type="button"
                aria-label={`${fullVal} estrellas`}
                onMouseEnter={() => setHoverValue(fullVal)}
                onClick={() => onChange(value === fullVal ? null : fullVal)}
                className="absolute inset-y-0 right-0 w-1/2 cursor-pointer focus:outline-none"
              />
            </div>
          );
        })}
      </div>

      <span className="min-w-[4.5rem] text-sm font-medium text-amber-300">
        {value !== null ? `${value.toFixed(1).replace('.0', '')} / 5` : 'Sin nota'}
      </span>

      {value !== null && (
        <button
          type="button"
          onClick={() => onChange(null)}
          className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
        >
          Limpiar
        </button>
      )}
    </div>
  );
}

export function MovieDetailClient({
  initialUserMovie,
  previewMovie = null,
  initialHistory,
}: MovieDetailClientProps) {
  const router = useRouter();
  const resolvedMovie = initialUserMovie?.movie ?? previewMovie;
  const isPreviewMode = initialUserMovie === null;

  const [savedStatus, setSavedStatus] = useState<MovieStatus>(
    initialUserMovie?.status ?? 'pending'
  );
  const [status, setStatus] = useState<MovieStatus>(
    initialUserMovie?.status ?? 'pending'
  );
  const [rating, setRating] = useState<number | null>(
    initialUserMovie?.rating ?? null
  );
  const [rewatchIntent, setRewatchIntent] = useState<RewatchIntent | null>(
    initialUserMovie?.rewatch_intent ?? null
  );
  const [downloadStatus, setDownloadStatus] = useState<DownloadStatus>(
    initialUserMovie?.download_status ?? 'not_requested'
  );
  const [watchedAtDate, setWatchedAtDate] = useState<string>(
    toDateInputValue(initialUserMovie?.watched_at ?? null)
  );
  const [notes, setNotes] = useState<string>(initialUserMovie?.notes ?? '');
  const [rewatchCount, setRewatchCount] = useState<number>(
    initialUserMovie?.rewatch_count ?? 0
  );
  const [history, setHistory] = useState<WatchHistoryEntry[]>(initialHistory);

  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rewatching, setRewatching] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [collection, setCollection] = useState<TmdbCollection | null>(null);
  const [collectionLoading, setCollectionLoading] = useState(false);

  const collectionId = resolvedMovie?.collection_id ?? null;

  useEffect(() => {
    if (!collectionId) {
      setCollection(null);
      setCollectionLoading(false);
      return;
    }

    const controller = new AbortController();
    setCollectionLoading(true);

    fetch(`/api/tmdb/collection/${collectionId}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          return null;
        }
        return (await res.json()) as TmdbCollection;
      })
      .then((data) => {
        if (data && Array.isArray(data.parts)) {
          const sortedParts = [...data.parts].sort((a, b) =>
            (a.release_date || '9999').localeCompare(b.release_date || '9999')
          );
          setCollection({ ...data, parts: sortedParts });
        } else {
          setCollection(null);
        }
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setCollection(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setCollectionLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [collectionId]);

  if (!resolvedMovie) {
    return null;
  }

  const movie = resolvedMovie;
  const backdropUrl = getTmdbImageUrl(movie.backdrop_path, 'w780');
  const posterUrl = getTmdbImageUrl(movie.poster_path, 'w500');

  async function handleAddToLibrary() {
    if (adding) {
      return;
    }

    setAdding(true);
    setFeedback(null);

    try {
      const response = await fetch('/api/library/add', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ tmdbId: movie.tmdb_id }),
      });

      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(
          data.error || 'No se pudo añadir la película a tu biblioteca.'
        );
      }

      router.refresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo añadir la película a tu biblioteca.',
      });
    } finally {
      setAdding(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!initialUserMovie) {
      return;
    }
    setSaving(true);
    setFeedback(null);

    try {
      const supabase = createClient();
      const trimmedNotes = notes.trim() || null;
      const nowIso = new Date().toISOString();
      const watchedAtIso =
        toIsoFromDateInput(watchedAtDate) ??
        (status === 'watched' && savedStatus !== 'watched' ? nowIso : null);

      const { error: updateError } = await supabase
        .from('user_movies')
        .update({
          status,
          rating,
          rewatch_intent: rewatchIntent,
          download_status: downloadStatus,
          watched_at: watchedAtIso,
          notes: trimmedNotes,
        })
        .eq('id', initialUserMovie.id)
        .eq('user_id', initialUserMovie.user_id);

      if (updateError) {
        throw updateError;
      }

      if (watchedAtIso && !watchedAtDate) {
        setWatchedAtDate(toDateInputValue(watchedAtIso));
      }

      if (
        status !== savedStatus &&
        (status === 'watched' || status === 'abandoned')
      ) {
        const eventWatchedAt = watchedAtIso ?? nowIso;
        const { data: insertedEvent, error: historyError } = await supabase
          .from('watch_history')
          .insert({
            user_id: initialUserMovie.user_id,
            user_movie_id: initialUserMovie.id,
            tmdb_id: initialUserMovie.tmdb_id,
            event_type: status,
            rating_at_time: rating,
            notes: trimmedNotes,
            watched_at: eventWatchedAt,
          })
          .select('*')
          .single();

        if (historyError) {
          throw historyError;
        }

        if (insertedEvent) {
          setHistory((prev) => [insertedEvent as WatchHistoryEntry, ...prev]);
        }
      }

      setSavedStatus(status);
      setFeedback({
        type: 'success',
        message: 'Cambios guardados en tu biblioteca.',
      });
      router.refresh();
    } catch {
      setFeedback({
        type: 'error',
        message: 'No se pudieron guardar los cambios. Inténtalo de nuevo.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleRegisterRewatch() {
    if (!initialUserMovie) {
      return;
    }
    setRewatching(true);
    setFeedback(null);

    try {
      const supabase = createClient();
      const nowIso = new Date().toISOString();
      const nextCount = rewatchCount + 1;
      const trimmedNotes = notes.trim() || null;

      const { error: updateError } = await supabase
        .from('user_movies')
        .update({
          rewatch_count: nextCount,
          watched_at: nowIso,
        })
        .eq('id', initialUserMovie.id)
        .eq('user_id', initialUserMovie.user_id);

      if (updateError) {
        throw updateError;
      }

      const { data: insertedEvent, error: historyError } = await supabase
        .from('watch_history')
        .insert({
          user_id: initialUserMovie.user_id,
          user_movie_id: initialUserMovie.id,
          tmdb_id: initialUserMovie.tmdb_id,
          event_type: 'rewatched',
          rating_at_time: rating,
          notes: trimmedNotes,
          watched_at: nowIso,
        })
        .select('*')
        .single();

      if (historyError) {
        throw historyError;
      }

      setRewatchCount(nextCount);
      setWatchedAtDate(toDateInputValue(nowIso));
      if (insertedEvent) {
        setHistory((prev) => [insertedEvent as WatchHistoryEntry, ...prev]);
      }
      setFeedback({
        type: 'success',
        message: `Revisionado #${nextCount} registrado en tu historial.`,
      });
      router.refresh();
    } catch {
      setFeedback({
        type: 'error',
        message: 'No se pudo registrar el revisionado. Inténtalo de nuevo.',
      });
    } finally {
      setRewatching(false);
    }
  }

  async function handleDelete() {
    if (!initialUserMovie) {
      return;
    }
    setDeleting(true);
    setFeedback(null);

    try {
      const supabase = createClient();
      const { error: deleteError } = await supabase
        .from('user_movies')
        .delete()
        .eq('id', initialUserMovie.id)
        .eq('user_id', initialUserMovie.user_id);

      if (deleteError) {
        throw deleteError;
      }

      router.push('/library');
      router.refresh();
    } catch {
      setFeedback({
        type: 'error',
        message: 'No se pudo eliminar la película de tu biblioteca.',
      });
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-8 py-2">
      <div>
        <Link
          href={isPreviewMode ? '/search' : '/library'}
          className="inline-flex items-center gap-2 text-sm font-medium text-zinc-400 transition-colors hover:text-amber-400"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{isPreviewMode ? 'Volver a buscar' : 'Volver a mi biblioteca'}</span>
        </Link>
      </div>

      {/* Ficha completa de la película */}
      <section className="relative overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900/60">
        {backdropUrl && (
          <div className="pointer-events-none absolute inset-0">
            <Image
              src={backdropUrl}
              alt=""
              fill
              priority
              sizes="100vw"
              className="object-cover opacity-20 blur-[2px]"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/85 to-zinc-950/60" />
          </div>
        )}

        <div className="relative grid grid-cols-1 gap-6 p-6 sm:p-8 md:grid-cols-[220px_1fr] lg:grid-cols-[250px_1fr]">
          <div className="mx-auto w-48 sm:w-56 md:mx-0 md:w-full">
            <div className="relative aspect-[2/3] overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl">
              {posterUrl ? (
                <Image
                  src={posterUrl}
                  alt={movie.title}
                  fill
                  priority
                  sizes="(max-width: 768px) 224px, 250px"
                  className="object-cover"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-zinc-600">
                  <Film className="h-12 w-12" />
                  <span className="text-xs">Sin póster</span>
                </div>
              )}
            </div>
          </div>

          <div className="min-w-0 space-y-4">
            <div className="space-y-1">
              <h1 className="text-2xl font-bold tracking-tight break-words text-zinc-100 sm:text-3xl lg:text-4xl">
                {movie.title}
              </h1>
              {movie.original_title && movie.original_title !== movie.title && (
                <p className="text-sm text-zinc-400 italic">
                  Título original: {movie.original_title}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-zinc-300">
              {movie.release_year && (
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="h-4 w-4 text-amber-400" />
                  <span>{movie.release_year}</span>
                </span>
              )}
              {movie.runtime && (
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-4 w-4 text-amber-400" />
                  <span>{movie.runtime} min</span>
                </span>
              )}
              {movie.director && (
                <span className="inline-flex items-center gap-1.5">
                  <User className="h-4 w-4 text-amber-400" />
                  <span>{movie.director}</span>
                </span>
              )}
              {movie.vote_average !== null && (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-semibold text-amber-300">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                  <span>TMDB {Number(movie.vote_average).toFixed(1)}</span>
                </span>
              )}
              {rewatchCount > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-xs font-medium text-violet-300">
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>
                    {rewatchCount}{' '}
                    {rewatchCount === 1 ? 'revisionado' : 'revisionados'}
                  </span>
                </span>
              )}
            </div>

            {movie.genres && movie.genres.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {movie.genres.map((genre) => (
                  <span
                    key={genre.id}
                    className="rounded-full border border-zinc-700/80 bg-zinc-900/90 px-3 py-1 text-xs font-medium text-zinc-200"
                  >
                    {genre.name}
                  </span>
                ))}
              </div>
            )}

            <div className="space-y-1.5">
              <h2 className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                Sinopsis
              </h2>
              <p className="max-w-3xl text-sm leading-relaxed text-zinc-300 sm:text-base">
                {movie.overview || 'Sin sinopsis disponible.'}
              </p>
            </div>

            {movie.keywords && movie.keywords.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <h2 className="text-xs font-semibold tracking-wider text-zinc-500 uppercase">
                  Palabras clave
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {movie.keywords.slice(0, 12).map((keyword) => (
                    <span
                      key={keyword}
                      className="rounded-md border border-zinc-800 bg-zinc-950/70 px-2 py-0.5 text-xs text-zinc-400"
                    >
                      #{keyword}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {movie.cast_members && movie.cast_members.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <h2 className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                  <Users className="h-3.5 w-3.5 text-amber-400" />
                  <span>Reparto principal</span>
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {movie.cast_members.map((actor) => (
                    <span
                      key={actor}
                      className="rounded-full border border-zinc-700/80 bg-zinc-900/90 px-3 py-1 text-xs font-medium text-zinc-200"
                    >
                      {actor}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Bloque de saga / colección */}
      {movie.collection_id && (collectionLoading || (collection && collection.parts.length > 0)) && (
        <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-6 sm:p-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Layers className="h-5 w-5 shrink-0 text-amber-400" />
              <h2 className="text-lg font-semibold text-zinc-100">
                Parte de la saga: {collection?.name ?? movie.collection_name ?? 'Colección'}
              </h2>
            </div>
            {collectionLoading && (
              <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Cargando entregas...</span>
              </span>
            )}
          </div>

          {collection && collection.parts.length > 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {collection.parts.map((part) => {
                const partPosterUrl = getTmdbImageUrl(part.poster_path, 'w185');
                const partYear =
                  part.release_date && part.release_date.length >= 4
                    ? part.release_date.slice(0, 4)
                    : null;
                const isCurrent = part.id === movie.tmdb_id;

                return (
                  <Link
                    key={part.id}
                    href={`/movies/${part.id}`}
                    className={`group flex flex-col overflow-hidden rounded-xl border transition-colors ${
                      isCurrent
                        ? 'border-amber-500/60 bg-amber-500/10'
                        : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-700'
                    }`}
                  >
                    <div className="relative aspect-[2/3] w-full overflow-hidden bg-zinc-950">
                      {partPosterUrl ? (
                        <Image
                          src={partPosterUrl}
                          alt={part.title}
                          fill
                          sizes="(max-width: 640px) 50vw, 180px"
                          className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-600">
                          <Film className="h-8 w-8" />
                        </div>
                      )}
                      {isCurrent && (
                        <span className="absolute top-2 left-2 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-zinc-950">
                          Actual
                        </span>
                      )}
                    </div>
                    <div className="space-y-0.5 p-2.5">
                      <p className="line-clamp-2 text-xs font-semibold text-zinc-100 group-hover:text-amber-400">
                        {part.title}
                      </p>
                      {partYear && (
                        <p className="text-[11px] text-zinc-400">{partYear}</p>
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Vista previa (sin añadir aún) o formulario de seguimiento personal */}
      {isPreviewMode ? (
        <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-6 sm:p-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <h2 className="text-lg font-semibold text-zinc-100">
                Vista previa de TMDB
              </h2>
              <p className="text-sm text-zinc-400">
                Esta película aún no está en tu biblioteca personal. Añádela
                para registrar su estado, calificación, descarga y notas.
              </p>
            </div>

            <button
              type="button"
              onClick={handleAddToLibrary}
              disabled={adding}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {adding ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Añadiendo...</span>
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" />
                  <span>Añadir a mi biblioteca</span>
                </>
              )}
            </button>
          </div>

          {feedback && (
            <div
              role="status"
              className={`mt-4 flex items-center gap-2 rounded-xl border p-3.5 text-sm ${
                feedback.type === 'success'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : 'border-red-500/30 bg-red-500/10 text-red-200'
              }`}
            >
              <span>{feedback.message}</span>
            </div>
          )}
        </section>
      ) : (
        <>
          <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-6 sm:p-8">
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-zinc-100">
              Seguimiento personal
            </h2>
            <p className="text-sm text-zinc-400">
              Actualiza tu estado, puntuación, descarga y notas personales.
            </p>
          </div>

          {status === 'watched' && (
            <button
              type="button"
              onClick={handleRegisterRewatch}
              disabled={rewatching || saving || deleting}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-violet-500/40 bg-violet-500/15 px-4 py-2 text-sm font-semibold text-violet-200 transition-colors hover:bg-violet-500/25 disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" />
              <span>
                {rewatching ? 'Registrando...' : '+ Registrar revisionado'}
              </span>
            </button>
          )}
        </div>

        {feedback && (
          <div
            role="status"
            className={`mb-6 flex items-center gap-2 rounded-xl border p-3.5 text-sm ${
              feedback.type === 'success'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-red-500/30 bg-red-500/10 text-red-200'
            }`}
          >
            {feedback.type === 'success' && <Check className="h-4 w-4 shrink-0" />}
            <span>{feedback.message}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-6">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {/* Estado */}
            <div className="min-w-0 space-y-2">
              <label className="block text-sm font-medium text-zinc-300">
                Estado
              </label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {STATUS_OPTIONS.map((opt) => {
                  const active = status === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setStatus(opt)}
                      className={`rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors ${
                        active
                          ? 'border-amber-500 bg-amber-500/15 text-amber-300'
                          : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                      }`}
                    >
                      {MOVIE_STATUS_LABELS[opt].label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Calificación */}
            <div className="min-w-0 space-y-2">
              <label className="block text-sm font-medium text-zinc-300">
                Calificación
              </label>
              <div className="flex min-h-[42px] items-center rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-1.5">
                <StarRatingInput value={rating} onChange={setRating} />
              </div>
            </div>

            {/* ¿La volvería a ver? */}
            <div className="space-y-2">
              <label
                htmlFor="rewatch-intent"
                className="block text-sm font-medium text-zinc-300"
              >
                ¿La volvería a ver?
              </label>
              <select
                id="rewatch-intent"
                value={rewatchIntent ?? ''}
                onChange={(e) =>
                  setRewatchIntent(
                    e.target.value ? (e.target.value as RewatchIntent) : null
                  )
                }
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-2.5 text-sm text-zinc-100 focus:border-amber-500/60 focus:ring-1 focus:ring-amber-500/40 focus:outline-none"
              >
                <option value="">Sin definir</option>
                {REWATCH_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {REWATCH_INTENT_LABELS[opt].label}
                  </option>
                ))}
              </select>
            </div>

            {/* Estado de descarga */}
            <div className="space-y-2">
              <label
                htmlFor="download-status"
                className="block text-sm font-medium text-zinc-300"
              >
                Estado de descarga
              </label>
              <select
                id="download-status"
                value={downloadStatus}
                onChange={(e) =>
                  setDownloadStatus(e.target.value as DownloadStatus)
                }
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-2.5 text-sm text-zinc-100 focus:border-amber-500/60 focus:ring-1 focus:ring-amber-500/40 focus:outline-none"
              >
                {DOWNLOAD_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {DOWNLOAD_STATUS_LABELS[opt].label}
                  </option>
                ))}
              </select>
            </div>

            {/* Fecha en que la viste */}
            <div className="space-y-2">
              <label
                htmlFor="watched-at"
                className="block text-sm font-medium text-zinc-300"
              >
                Fecha en que la viste
              </label>
              <input
                id="watched-at"
                type="date"
                value={watchedAtDate}
                onChange={(e) => setWatchedAtDate(e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-2.5 text-sm text-zinc-100 focus:border-amber-500/60 focus:ring-1 focus:ring-amber-500/40 focus:outline-none"
              />
            </div>
          </div>

          {/* Notas personales */}
          <div className="space-y-2">
            <label
              htmlFor="personal-notes"
              className="block text-sm font-medium text-zinc-300"
            >
              Notas personales
            </label>
            <textarea
              id="personal-notes"
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Impresiones, con quién la viste, escenas favoritas..."
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 p-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:ring-1 focus:ring-amber-500/40 focus:outline-none"
            />
          </div>

          {/* Acciones */}
          <div className="flex flex-col gap-3 border-t border-zinc-800/80 pt-5 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="submit"
              disabled={saving || rewatching || deleting}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? 'Guardando...' : 'Guardar cambios'}</span>
            </button>

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                disabled={saving || rewatching || deleting}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm font-medium text-red-300 transition-colors hover:bg-red-500/20 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                <span>Eliminar de mi biblioteca</span>
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2">
                <span className="text-xs font-medium text-red-200">
                  ¿Seguro que quieres eliminarla?
                </span>
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleting}
                  className="rounded-lg bg-red-600 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-red-500 disabled:opacity-50"
                >
                  {deleting ? 'Eliminando...' : 'Confirmar'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  disabled={deleting}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>
        </form>
      </section>

      {/* Historial de visionado resumido */}
      {history.length > 0 && (
        <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-6 sm:p-8">
          <div className="mb-4 flex items-center gap-2">
            <History className="h-5 w-5 text-amber-400" />
            <h2 className="text-lg font-semibold text-zinc-100">
              Historial de esta película
            </h2>
          </div>

          <ul className="space-y-3">
            {history.map((entry) => {
              const eventMeta = WATCH_EVENT_LABELS[entry.event_type];
              return (
                <li
                  key={entry.id}
                  className="flex flex-col gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${
                          EVENT_BADGE_CLASSES[entry.event_type]
                        }`}
                      >
                        {eventMeta.label}
                      </span>
                      <span className="text-xs text-zinc-400">
                        {formatDisplayDate(entry.watched_at)}
                      </span>
                      {entry.rating_at_time !== null && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-300">
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                          {Number(entry.rating_at_time)
                            .toFixed(1)
                            .replace('.0', '')}
                        </span>
                      )}
                    </div>
                    {entry.notes && (
                      <p className="text-sm text-zinc-300">{entry.notes}</p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
        </>
      )}
    </div>
  );
}
