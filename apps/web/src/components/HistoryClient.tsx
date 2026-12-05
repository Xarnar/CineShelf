'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import {
  Ban,
  Calendar,
  Eye,
  Film,
  FilterX,
  History,
  Library,
  RotateCcw,
  Search,
  Star,
} from 'lucide-react';
import {
  WATCH_EVENT_LABELS,
  getTmdbImageUrl,
  type Movie,
  type WatchEventType,
  type WatchHistoryEntry,
} from '@cineshelf/shared';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';

export interface WatchHistoryWithMovie extends WatchHistoryEntry {
  movie: Movie;
}

interface HistoryClientProps {
  userId: string;
  initialEntries: WatchHistoryWithMovie[];
  loadError?: string | null;
}

const EVENT_FILTERS: Array<{ value: 'all' | WatchEventType; label: string }> = [
  { value: 'all', label: 'Todos' },
  { value: 'watched', label: WATCH_EVENT_LABELS.watched.label },
  { value: 'rewatched', label: WATCH_EVENT_LABELS.rewatched.label },
  { value: 'abandoned', label: WATCH_EVENT_LABELS.abandoned.label },
];

const EVENT_BADGE_CLASSES: Record<WatchEventType, string> = {
  watched: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  rewatched: 'border-violet-500/40 bg-violet-500/15 text-violet-300',
  abandoned: 'border-red-500/40 bg-red-500/15 text-red-300',
};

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

export function HistoryClient({
  userId,
  initialEntries,
  loadError,
}: HistoryClientProps) {
  const router = useRouter();
  const [eventFilter, setEventFilter] = useState<'all' | WatchEventType>('all');
  const [searchQuery, setSearchQuery] = useState('');

  useRealtimeSync({
    userId,
    tables: ['user_movies'],
    onSync: () => router.refresh(),
  });

  const summary = useMemo(() => {
    let watched = 0;
    let rewatched = 0;
    let abandoned = 0;

    for (const entry of initialEntries) {
      if (entry.event_type === 'watched') watched += 1;
      else if (entry.event_type === 'rewatched') rewatched += 1;
      else if (entry.event_type === 'abandoned') abandoned += 1;
    }

    return { watched, rewatched, abandoned, total: initialEntries.length };
  }, [initialEntries]);

  const filteredEntries = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return initialEntries.filter((entry) => {
      if (eventFilter !== 'all' && entry.event_type !== eventFilter) {
        return false;
      }

      if (normalizedQuery) {
        const title = entry.movie.title.toLowerCase();
        const originalTitle = entry.movie.original_title?.toLowerCase() ?? '';
        if (
          !title.includes(normalizedQuery) &&
          !originalTitle.includes(normalizedQuery)
        ) {
          return false;
        }
      }

      return true;
    });
  }, [initialEntries, eventFilter, searchQuery]);

  const hasActiveFilters = eventFilter !== 'all' || searchQuery.trim() !== '';

  function resetFilters() {
    setEventFilter('all');
    setSearchQuery('');
  }

  return (
    <div className="space-y-6 py-2">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
            <History className="h-3.5 w-3.5" />
            <span>Registro cronológico</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
            Historial de Visionado
          </h1>
          <p className="text-sm text-zinc-400">
            {initialEntries.length === 0
              ? 'Aún no hay eventos registrados en tu historial.'
              : `Mostrando ${filteredEntries.length} de ${initialEntries.length} ${
                  initialEntries.length === 1 ? 'evento' : 'eventos'
                }.`}
          </p>
        </div>

        <Link
          href="/library"
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-sm font-medium text-zinc-200 transition-colors hover:border-amber-500/40 hover:text-amber-300"
        >
          <Library className="h-4 w-4" />
          <span>Ir a mi biblioteca</span>
        </Link>
      </header>

      {loadError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          {loadError}
        </div>
      )}

      <section
        aria-label="Resumen de historial"
        className="grid grid-cols-1 gap-3 sm:grid-cols-3"
      >
        <div className="flex items-center justify-between rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
              Total vistas
            </p>
            <p className="mt-1 text-2xl font-bold text-zinc-100">
              {summary.watched}
            </p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
            <Eye className="h-5 w-5" />
          </span>
        </div>

        <div className="flex items-center justify-between rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
              Revisionados
            </p>
            <p className="mt-1 text-2xl font-bold text-zinc-100">
              {summary.rewatched}
            </p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-violet-500/30 bg-violet-500/10 text-violet-300">
            <RotateCcw className="h-5 w-5" />
          </span>
        </div>

        <div className="flex items-center justify-between rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
              Abandonadas
            </p>
            <p className="mt-1 text-2xl font-bold text-zinc-100">
              {summary.abandoned}
            </p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-red-500/30 bg-red-500/10 text-red-300">
            <Ban className="h-5 w-5" />
          </span>
        </div>
      </section>

      {initialEntries.length > 0 && (
        <section
          aria-label="Filtros del historial"
          className="flex flex-col gap-3 rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
        >
          <div className="flex flex-wrap items-center gap-2">
            {EVENT_FILTERS.map((option) => {
              const active = eventFilter === option.value;
              const count =
                option.value === 'all'
                  ? summary.total
                  : summary[option.value];

              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setEventFilter(option.value)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-amber-500 text-zinc-950'
                      : 'border border-zinc-800 bg-zinc-950/70 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
                  }`}
                >
                  <span>{option.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
                      active
                        ? 'bg-zinc-950/20 text-zinc-950'
                        : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 sm:w-80">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por título..."
                aria-label="Buscar por título"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 py-2 pr-3 pl-9 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:ring-1 focus:ring-amber-500/40 focus:outline-none"
              />
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                title="Limpiar filtros"
                aria-label="Limpiar filtros"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950/80 text-zinc-300 transition-colors hover:border-amber-500/40 hover:text-amber-300"
              >
                <FilterX className="h-4 w-4" />
              </button>
            )}
          </div>
        </section>
      )}

      {initialEntries.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/20">
            <History className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-zinc-100">
            Sin eventos en tu historial
          </h2>
          <p className="mt-1 max-w-md text-sm text-zinc-400">
            Cuando marques una película como vista, registres un revisionado o
            la marques como abandonada, aparecerá aquí cronológicamente.
          </p>
          <Link
            href="/library"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400"
          >
            <Library className="h-4 w-4" />
            <span>Explorar biblioteca</span>
          </Link>
        </div>
      ) : filteredEntries.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-14 text-center">
          <p className="text-base font-medium text-zinc-200">
            No hay eventos que coincidan con los filtros actuales.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-4 inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-medium text-zinc-200 transition-colors hover:border-amber-500/40 hover:text-amber-300"
          >
            <FilterX className="h-4 w-4" />
            <span>Limpiar filtros</span>
          </button>
        </div>
      ) : (
        <ol className="space-y-3" aria-label="Lista cronológica de historial">
          {filteredEntries.map((entry) => {
            const posterUrl = getTmdbImageUrl(entry.movie.poster_path, 'w185');
            const eventMeta = WATCH_EVENT_LABELS[entry.event_type];

            return (
              <li
                key={entry.id}
                className="group flex gap-4 rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-3.5 transition-colors hover:border-amber-500/30 hover:bg-zinc-900 sm:p-4"
              >
                <Link
                  href={`/movies/${entry.tmdb_id}`}
                  className="relative h-24 w-16 shrink-0 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 sm:h-28 sm:w-[74px]"
                >
                  {posterUrl ? (
                    <Image
                      src={posterUrl}
                      alt={entry.movie.title}
                      fill
                      sizes="80px"
                      className="object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-600">
                      <Film className="h-6 w-6" />
                    </div>
                  )}
                </Link>

                <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={`/movies/${entry.tmdb_id}`}
                        className="line-clamp-1 text-base font-semibold text-zinc-100 transition-colors hover:text-amber-400"
                      >
                        {entry.movie.title}
                      </Link>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        {entry.movie.release_year ?? 'Año desconocido'}
                        {entry.movie.director
                          ? ` · ${entry.movie.director}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-medium ${
                          EVENT_BADGE_CLASSES[entry.event_type]
                        }`}
                      >
                        {eventMeta.label}
                      </span>

                      {entry.rating_at_time !== null && (
                        <span
                          className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-semibold text-amber-300"
                          aria-label={`Calificación: ${entry.rating_at_time} de 5`}
                        >
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                          <span>
                            {entry.rating_at_time.toFixed(1).replace('.0', '')}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>

                  {entry.notes && (
                    <p className="line-clamp-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2 text-xs text-zinc-300">
                      {entry.notes}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-zinc-500" />
                      <time dateTime={entry.watched_at}>
                        {formatDisplayDate(entry.watched_at)}
                      </time>
                    </span>

                    <Link
                      href={`/movies/${entry.tmdb_id}`}
                      className="font-medium text-amber-400/90 transition-colors hover:text-amber-300"
                    >
                      Ver ficha →
                    </Link>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
