'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  Film,
  FilterX,
  Library,
  Search,
  Star,
} from 'lucide-react';
import {
  DOWNLOAD_STATUS_LABELS,
  MOVIE_STATUS_LABELS,
  getTmdbImageUrl,
  type DownloadStatus,
  type MovieGenre,
  type MovieStatus,
  type UserMovieWithDetails,
} from '@cineshelf/shared';

interface LibraryClientProps {
  initialItems: UserMovieWithDetails[];
  initialStatus?: 'all' | MovieStatus;
  initialDownloadStatus?: 'all' | DownloadStatus;
  loadError?: string | null;
}

const STATUS_OPTIONS: Array<{ value: 'all' | MovieStatus; label: string }> = [
  { value: 'all', label: 'Todas' },
  { value: 'pending', label: MOVIE_STATUS_LABELS.pending.label },
  { value: 'watched', label: MOVIE_STATUS_LABELS.watched.label },
  { value: 'abandoned', label: MOVIE_STATUS_LABELS.abandoned.label },
];

const DOWNLOAD_OPTIONS: Array<{ value: 'all' | DownloadStatus; label: string }> = [
  { value: 'all', label: 'Todas las descargas' },
  { value: 'not_requested', label: DOWNLOAD_STATUS_LABELS.not_requested.label },
  { value: 'to_download', label: DOWNLOAD_STATUS_LABELS.to_download.label },
  { value: 'downloading', label: DOWNLOAD_STATUS_LABELS.downloading.label },
  { value: 'downloaded', label: DOWNLOAD_STATUS_LABELS.downloaded.label },
];

const STATUS_BADGE_CLASSES: Record<MovieStatus, string> = {
  pending: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  watched: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  abandoned: 'border-red-500/40 bg-red-500/15 text-red-300',
};

const DOWNLOAD_BADGE_CLASSES: Record<DownloadStatus, string> = {
  not_requested: 'border-zinc-700/80 bg-zinc-900/90 text-zinc-400',
  to_download: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  downloading: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  downloaded: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
};

function RatingStars({ rating }: { rating: number }) {
  return (
    <div
      className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-semibold text-amber-300"
      aria-label={`Calificación: ${rating} de 5 estrellas`}
    >
      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
      <span>{rating.toFixed(1).replace('.0', '')}</span>
    </div>
  );
}

export function LibraryClient({
  initialItems,
  initialStatus = 'all',
  initialDownloadStatus = 'all',
  loadError,
}: LibraryClientProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | MovieStatus>(initialStatus);
  const [genreFilter, setGenreFilter] = useState<string>('all');
  const [downloadFilter, setDownloadFilter] = useState<'all' | DownloadStatus>(
    initialDownloadStatus
  );

  useEffect(() => {
    setStatusFilter(initialStatus);
  }, [initialStatus]);

  useEffect(() => {
    setDownloadFilter(initialDownloadStatus);
  }, [initialDownloadStatus]);

  const availableGenres = useMemo<MovieGenre[]>(() => {
    const genreMap = new Map<number, MovieGenre>();
    for (const item of initialItems) {
      for (const genre of item.movie.genres ?? []) {
        if (!genreMap.has(genre.id)) {
          genreMap.set(genre.id, genre);
        }
      }
    }
    return Array.from(genreMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name, 'es')
    );
  }, [initialItems]);

  const filteredItems = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return initialItems.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }

      if (downloadFilter !== 'all' && item.download_status !== downloadFilter) {
        return false;
      }

      if (genreFilter !== 'all') {
        const selectedGenreId = Number(genreFilter);
        const hasGenre = (item.movie.genres ?? []).some(
          (g) => g.id === selectedGenreId
        );
        if (!hasGenre) {
          return false;
        }
      }

      if (normalizedQuery) {
        const title = item.movie.title.toLowerCase();
        const originalTitle = item.movie.original_title?.toLowerCase() ?? '';
        const director = item.movie.director?.toLowerCase() ?? '';
        if (
          !title.includes(normalizedQuery) &&
          !originalTitle.includes(normalizedQuery) &&
          !director.includes(normalizedQuery)
        ) {
          return false;
        }
      }

      return true;
    });
  }, [initialItems, searchQuery, statusFilter, genreFilter, downloadFilter]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    statusFilter !== 'all' ||
    genreFilter !== 'all' ||
    downloadFilter !== 'all';

  function resetFilters() {
    setSearchQuery('');
    setStatusFilter('all');
    setGenreFilter('all');
    setDownloadFilter('all');
  }

  return (
    <div className="space-y-6 py-2">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
            <Library className="h-3.5 w-3.5" />
            <span>Colección personal</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
            Mi Biblioteca
          </h1>
          <p className="text-sm text-zinc-400">
            {initialItems.length === 0
              ? 'Aún no tienes películas guardadas.'
              : `Mostrando ${filteredItems.length} de ${initialItems.length} ${
                  initialItems.length === 1 ? 'película' : 'películas'
                }.`}
          </p>
        </div>

        <Link
          href="/search"
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400"
        >
          <Search className="h-4 w-4" />
          <span>Añadir película</span>
        </Link>
      </header>

      {loadError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          {loadError}
        </div>
      )}

      {initialItems.length > 0 && (
        <section
          aria-label="Filtros de biblioteca"
          className="space-y-4 rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center gap-2">
            {STATUS_OPTIONS.map((option) => {
              const active = statusFilter === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setStatusFilter(option.value)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-amber-500 text-zinc-950'
                      : 'border border-zinc-800 bg-zinc-950/70 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="relative md:col-span-5">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por título o director..."
                aria-label="Buscar por título o director"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 py-2.5 pr-3 pl-9 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:ring-1 focus:ring-amber-500/40 focus:outline-none"
              />
            </div>

            <div className="md:col-span-3">
              <select
                value={genreFilter}
                onChange={(e) => setGenreFilter(e.target.value)}
                aria-label="Filtrar por género"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-2.5 text-sm text-zinc-100 focus:border-amber-500/60 focus:ring-1 focus:ring-amber-500/40 focus:outline-none"
              >
                <option value="all">Todos los géneros</option>
                {availableGenres.map((genre) => (
                  <option key={genre.id} value={String(genre.id)}>
                    {genre.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <select
                value={downloadFilter}
                onChange={(e) =>
                  setDownloadFilter(e.target.value as 'all' | DownloadStatus)
                }
                aria-label="Filtrar por estado de descarga"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-2.5 text-sm text-zinc-100 focus:border-amber-500/60 focus:ring-1 focus:ring-amber-500/40 focus:outline-none"
              >
                {DOWNLOAD_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center md:col-span-1 md:justify-end">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  title="Limpiar filtros"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-2.5 text-sm text-zinc-300 transition-colors hover:border-amber-500/40 hover:text-amber-300 md:w-auto"
                >
                  <FilterX className="h-4 w-4" />
                  <span className="md:hidden">Limpiar filtros</span>
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {initialItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/20">
            <Film className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-zinc-100">
            Tu biblioteca está vacía
          </h2>
          <p className="mt-1 max-w-md text-sm text-zinc-400">
            Busca películas en TMDB y añádelas para llevar el control de lo que
            quieres ver, puntuarlas y gestionar tus descargas.
          </p>
          <Link
            href="/search"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400"
          >
            <Search className="h-4 w-4" />
            <span>Buscar en TMDB</span>
          </Link>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-14 text-center">
          <p className="text-base font-medium text-zinc-200">
            No hay películas que coincidan con los filtros actuales.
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
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {filteredItems.map((item) => {
            const posterUrl = getTmdbImageUrl(item.movie.poster_path, 'w500');
            const statusMeta = MOVIE_STATUS_LABELS[item.status];
            const downloadMeta = DOWNLOAD_STATUS_LABELS[item.download_status];

            return (
              <Link
                key={item.id}
                href={`/movies/${item.tmdb_id}`}
                className="group flex flex-col overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900/60 transition-all hover:-translate-y-0.5 hover:border-amber-500/40 hover:bg-zinc-900"
              >
                <div className="relative aspect-[2/3] w-full overflow-hidden bg-zinc-950">
                  {posterUrl ? (
                    <Image
                      src={posterUrl}
                      alt={item.movie.title}
                      fill
                      sizes="(max-width: 640px) 50vw, (max-width: 768px) 33vw, (max-width: 1024px) 25vw, 20vw"
                      className="object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-zinc-600">
                      <Film className="h-10 w-10" />
                      <span className="px-3 text-center text-xs">
                        Sin póster
                      </span>
                    </div>
                  )}

                  {item.rating !== null && (
                    <div className="absolute top-2 right-2">
                      <RatingStars rating={item.rating} />
                    </div>
                  )}
                </div>

                <div className="flex flex-1 flex-col justify-between gap-2.5 p-3.5">
                  <div>
                    <h2 className="line-clamp-2 text-sm font-semibold text-zinc-100 transition-colors group-hover:text-amber-400">
                      {item.movie.title}
                    </h2>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      {item.movie.release_year ?? 'Año desconocido'}
                      {item.movie.director ? ` · ${item.movie.director}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                        STATUS_BADGE_CLASSES[item.status]
                      }`}
                    >
                      {statusMeta.label}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                        DOWNLOAD_BADGE_CLASSES[item.download_status]
                      }`}
                    >
                      <Download className="h-3 w-3" />
                      <span>{downloadMeta.label}</span>
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
