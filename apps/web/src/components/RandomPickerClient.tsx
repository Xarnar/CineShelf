'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Dices,
  Film,
  FilterX,
  RefreshCw,
  Search,
  Sparkles,
  Star,
} from 'lucide-react';
import {
  DOWNLOAD_STATUS_LABELS,
  MOVIE_STATUS_LABELS,
  extractAvailableGenres,
  filterMoviesForPicker,
  getTmdbImageUrl,
  pickRandomMovie,
  type DownloadStatus,
  type MovieStatus,
  type RandomPickerFilters,
  type UserMovieWithDetails,
} from '@cineshelf/shared';

interface RandomPickerClientProps {
  initialItems: UserMovieWithDetails[];
  loadError?: string | null;
}

const DEFAULT_FILTERS: Required<RandomPickerFilters> = {
  status: 'pending',
  genre: 'all',
  downloadStatus: 'all',
  maxRuntime: null,
  minRating: null,
  respectSagaOrder: true,
};

const STATUS_OPTIONS: Array<{ value: 'all' | MovieStatus; label: string }> = [
  { value: 'pending', label: MOVIE_STATUS_LABELS.pending.label },
  { value: 'all', label: 'Todos los estados' },
  { value: 'watched', label: MOVIE_STATUS_LABELS.watched.label },
  { value: 'abandoned', label: MOVIE_STATUS_LABELS.abandoned.label },
];

const DOWNLOAD_OPTIONS: Array<{ value: 'all' | DownloadStatus; label: string }> = [
  { value: 'all', label: 'Todas las descargas' },
  { value: 'downloaded', label: DOWNLOAD_STATUS_LABELS.downloaded.label },
  { value: 'downloading', label: DOWNLOAD_STATUS_LABELS.downloading.label },
  { value: 'to_download', label: DOWNLOAD_STATUS_LABELS.to_download.label },
  { value: 'not_requested', label: DOWNLOAD_STATUS_LABELS.not_requested.label },
];

const RUNTIME_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'any', label: 'Cualquier duración' },
  { value: '90', label: 'Hasta 90 min' },
  { value: '120', label: 'Hasta 120 min' },
  { value: '150', label: 'Hasta 150 min' },
];

const RATING_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'any', label: 'Cualquier calificación' },
  { value: '3', label: '3+ estrellas' },
  { value: '3.5', label: '3.5+ estrellas' },
  { value: '4', label: '4+ estrellas' },
  { value: '4.5', label: '4.5+ estrellas' },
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

const ROULETTE_CARD_WIDTH = 112;
const ROULETTE_CARD_GAP = 12;
const ROULETTE_CARD_STEP = ROULETTE_CARD_WIDTH + ROULETTE_CARD_GAP;
const ROULETTE_CARD_HEIGHT = 168;
const ROULETTE_STRIP_LENGTH = 20;
const ROULETTE_TARGET_INDEX = 16;
const ROULETTE_TRANSITION_MS = 2400;

function buildRouletteStrip(
  candidates: UserMovieWithDetails[],
  picked: UserMovieWithDetails
): UserMovieWithDetails[] {
  const strip: UserMovieWithDetails[] = [];
  for (let i = 0; i < ROULETTE_STRIP_LENGTH; i += 1) {
    if (i === ROULETTE_TARGET_INDEX) {
      strip.push(picked);
      continue;
    }

    const prevId = i > 0 ? strip[i - 1]?.tmdb_id : undefined;
    const isAdjacentToTarget =
      i === ROULETTE_TARGET_INDEX - 1 || i === ROULETTE_TARGET_INDEX + 1;

    const pool = candidates.filter((item) => {
      if (candidates.length > 1 && item.tmdb_id === prevId) {
        return false;
      }
      if (
        candidates.length > 2 &&
        isAdjacentToTarget &&
        item.tmdb_id === picked.tmdb_id
      ) {
        return false;
      }
      if (
        candidates.length === 2 &&
        i === ROULETTE_TARGET_INDEX - 1 &&
        item.tmdb_id === picked.tmdb_id
      ) {
        return false;
      }
      return true;
    });

    const source = pool.length > 0 ? pool : candidates;
    const chosen =
      source[Math.floor(Math.random() * source.length)] ?? picked;
    strip.push(chosen);
  }
  return strip;
}

function getRouletteTranslateX(index: number, viewportWidth: number): number {
  return (
    viewportWidth / 2 - (index * ROULETTE_CARD_STEP + ROULETTE_CARD_WIDTH / 2)
  );
}

export function RandomPickerClient({
  initialItems,
  loadError,
}: RandomPickerClientProps) {
  const [filters, setFilters] =
    useState<Required<RandomPickerFilters>>(DEFAULT_FILTERS);
  const [pickedMovie, setPickedMovie] = useState<UserMovieWithDetails | null>(
    null
  );
  const [isSpinning, setIsSpinning] = useState(false);
  const [rouletteStrip, setRouletteStrip] = useState<UserMovieWithDetails[]>(
    []
  );
  const [viewportWidth, setViewportWidth] = useState(0);
  const [transitionEnabled, setTransitionEnabled] = useState(false);
  const [targetIndexActive, setTargetIndexActive] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const rafOneRef = useRef<number | null>(null);
  const rafTwoRef = useRef<number | null>(null);
  const spinTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPickedRef = useRef<UserMovieWithDetails | null>(null);
  const spinIdRef = useRef(0);

  const availableGenres = useMemo(
    () => extractAvailableGenres(initialItems),
    [initialItems]
  );

  const matchingMovies = useMemo(
    () => filterMoviesForPicker(initialItems, filters),
    [initialItems, filters]
  );

  const hasCustomFilters =
    filters.status !== DEFAULT_FILTERS.status ||
    filters.genre !== DEFAULT_FILTERS.genre ||
    filters.downloadStatus !== DEFAULT_FILTERS.downloadStatus ||
    filters.maxRuntime !== DEFAULT_FILTERS.maxRuntime ||
    filters.minRating !== DEFAULT_FILTERS.minRating ||
    filters.respectSagaOrder !== DEFAULT_FILTERS.respectSagaOrder;

  function clearSpinTimers() {
    if (rafOneRef.current !== null) {
      cancelAnimationFrame(rafOneRef.current);
      rafOneRef.current = null;
    }
    if (rafTwoRef.current !== null) {
      cancelAnimationFrame(rafTwoRef.current);
      rafTwoRef.current = null;
    }
    if (spinTimeoutRef.current) {
      clearTimeout(spinTimeoutRef.current);
      spinTimeoutRef.current = null;
    }
  }

  function clearRouletteState() {
    spinIdRef.current += 1;
    clearSpinTimers();
    pendingPickedRef.current = null;
    setIsSpinning(false);
    setTransitionEnabled(false);
    setTargetIndexActive(false);
    setRouletteStrip([]);
    setPickedMovie(null);
  }

  useEffect(() => {
    return () => {
      clearSpinTimers();
    };
  }, []);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || rouletteStrip.length === 0) {
      return;
    }

    const updateWidth = () => {
      if (viewportRef.current) {
        setViewportWidth(viewportRef.current.clientWidth);
      }
    };

    updateWidth();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateWidth);
      return () => window.removeEventListener('resize', updateWidth);
    }

    const observer = new ResizeObserver(() => {
      updateWidth();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [rouletteStrip.length]);

  function finishSpin(expectedSpinId: number) {
    if (spinIdRef.current !== expectedSpinId) {
      return;
    }
    clearSpinTimers();
    const winner = pendingPickedRef.current;
    pendingPickedRef.current = null;
    setIsSpinning(false);
    if (winner) {
      setPickedMovie(winner);
    }
  }

  function runPick(excludeCurrent: boolean) {
    if (matchingMovies.length === 0 || isSpinning) {
      return;
    }

    clearSpinTimers();

    const excludeTmdbIds =
      excludeCurrent && pickedMovie ? [pickedMovie.tmdb_id] : undefined;
    const { picked } = pickRandomMovie(initialItems, filters, excludeTmdbIds);

    if (!picked) {
      clearRouletteState();
      return;
    }

    if (matchingMovies.length === 1) {
      pendingPickedRef.current = null;
      setRouletteStrip([]);
      setIsSpinning(false);
      setTransitionEnabled(false);
      setTargetIndexActive(false);
      setPickedMovie(picked);
      return;
    }

    const currentSpinId = ++spinIdRef.current;
    const strip = buildRouletteStrip(matchingMovies, picked);
    pendingPickedRef.current = picked;

    setPickedMovie(null);
    setTransitionEnabled(false);
    setTargetIndexActive(false);
    setRouletteStrip(strip);
    setIsSpinning(true);

    rafOneRef.current = requestAnimationFrame(() => {
      if (spinIdRef.current !== currentSpinId) return;
      const measuredWidth = viewportRef.current?.clientWidth ?? 320;
      setViewportWidth(measuredWidth);

      rafTwoRef.current = requestAnimationFrame(() => {
        if (spinIdRef.current !== currentSpinId) return;
        setTransitionEnabled(true);
        setTargetIndexActive(true);
      });
    });

    spinTimeoutRef.current = setTimeout(() => {
      finishSpin(currentSpinId);
    }, ROULETTE_TRANSITION_MS + 150);
  }

  function resetFilters() {
    clearRouletteState();
    setFilters(DEFAULT_FILTERS);
  }

  const effectiveViewportWidth = viewportWidth > 0 ? viewportWidth : 320;
  const activeRouletteIndex = targetIndexActive ? ROULETTE_TARGET_INDEX : 1;
  const rouletteTranslateX = getRouletteTranslateX(
    activeRouletteIndex,
    effectiveViewportWidth
  );
  const posterUrl = pickedMovie
    ? getTmdbImageUrl(pickedMovie.movie.poster_path, 'w500')
    : null;

  return (
    <div className="space-y-8">
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-zinc-100">
            🎲 ¿Qué veo hoy?
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Elige tus filtros y deja que el selector decida tu próxima película
            al instante desde tu biblioteca.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 self-start rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-2 text-sm sm:self-auto">
          <Sparkles className="h-4 w-4 text-amber-400" />
          <span className="font-semibold text-zinc-100">
            {matchingMovies.length}
          </span>
          <span className="text-zinc-400">
            {matchingMovies.length === 1
              ? 'película candidata'
              : 'películas candidatas'}
          </span>
        </div>
      </section>

      {loadError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {loadError}
        </div>
      )}

      {initialItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/20">
            <Film className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-xl font-semibold text-zinc-100">
            Tu biblioteca está vacía
          </h2>
          <p className="mt-2 max-w-md text-sm text-zinc-400">
            Añade algunas películas desde TMDB para poder usar el selector
            aleatorio.
          </p>
          <Link
            href="/search"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400"
          >
            <Search className="h-4 w-4" />
            <span>Buscar películas</span>
          </Link>
        </div>
      ) : (
        <>
          <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label
                  htmlFor="picker-status"
                  className="mb-1.5 block text-xs font-medium text-zinc-400"
                >
                  Estado
                </label>
                <select
                  id="picker-status"
                  value={filters.status}
                  onChange={(event) => {
                    setFilters((prev) => ({
                      ...prev,
                      status: event.target.value as 'all' | MovieStatus,
                    }));
                    clearRouletteState();
                  }}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3 py-2.5 text-sm text-zinc-100 focus:border-amber-500/60 focus:outline-none"
                >
                  {STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="picker-genre"
                  className="mb-1.5 block text-xs font-medium text-zinc-400"
                >
                  Género
                </label>
                <select
                  id="picker-genre"
                  value={filters.genre}
                  onChange={(event) => {
                    setFilters((prev) => ({
                      ...prev,
                      genre: event.target.value,
                    }));
                    clearRouletteState();
                  }}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3 py-2.5 text-sm text-zinc-100 focus:border-amber-500/60 focus:outline-none"
                >
                  <option value="all">Todos los géneros</option>
                  {availableGenres.map((genre) => (
                    <option key={genre} value={genre}>
                      {genre}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="picker-download"
                  className="mb-1.5 block text-xs font-medium text-zinc-400"
                >
                  Descarga
                </label>
                <select
                  id="picker-download"
                  value={filters.downloadStatus}
                  onChange={(event) => {
                    setFilters((prev) => ({
                      ...prev,
                      downloadStatus: event.target.value as
                        | 'all'
                        | DownloadStatus,
                    }));
                    clearRouletteState();
                  }}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3 py-2.5 text-sm text-zinc-100 focus:border-amber-500/60 focus:outline-none"
                >
                  {DOWNLOAD_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="picker-runtime"
                  className="mb-1.5 block text-xs font-medium text-zinc-400"
                >
                  Duración máxima
                </label>
                <select
                  id="picker-runtime"
                  value={
                    filters.maxRuntime === null
                      ? 'any'
                      : String(filters.maxRuntime)
                  }
                  onChange={(event) => {
                    const value = event.target.value;
                    setFilters((prev) => ({
                      ...prev,
                      maxRuntime: value === 'any' ? null : Number(value),
                    }));
                    clearRouletteState();
                  }}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3 py-2.5 text-sm text-zinc-100 focus:border-amber-500/60 focus:outline-none"
                >
                  {RUNTIME_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="picker-rating"
                  className="mb-1.5 block text-xs font-medium text-zinc-400"
                >
                  Calificación mínima
                </label>
                <select
                  id="picker-rating"
                  value={
                    filters.minRating === null
                      ? 'any'
                      : String(filters.minRating)
                  }
                  onChange={(event) => {
                    const value = event.target.value;
                    setFilters((prev) => ({
                      ...prev,
                      minRating: value === 'any' ? null : Number(value),
                    }));
                    clearRouletteState();
                  }}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3 py-2.5 text-sm text-zinc-100 focus:border-amber-500/60 focus:outline-none"
                >
                  {RATING_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3.5 py-2.5">
              <label
                htmlFor="picker-respect-saga-order"
                className="cursor-pointer text-sm font-medium text-zinc-200"
              >
                Respetar orden de sagas
              </label>
              <button
                id="picker-respect-saga-order"
                type="button"
                role="switch"
                aria-checked={filters.respectSagaOrder}
                onClick={() => {
                  setFilters((prev) => ({
                    ...prev,
                    respectSagaOrder: !prev.respectSagaOrder,
                  }));
                  clearRouletteState();
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus:outline-none focus:ring-2 focus:ring-amber-500/40 ${
                  filters.respectSagaOrder
                    ? 'border-amber-500/60 bg-amber-500'
                    : 'border-zinc-700 bg-zinc-800'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-zinc-950 transition-transform ${
                    filters.respectSagaOrder ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 pt-4">
              {hasCustomFilters ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100"
                >
                  <FilterX className="h-3.5 w-3.5" />
                  <span>Restablecer filtros</span>
                </button>
              ) : (
                <span className="text-xs text-zinc-500">
                  Mostrando películas pendientes por defecto.
                </span>
              )}

              <button
                type="button"
                onClick={() => runPick(false)}
                disabled={matchingMovies.length === 0 || isSpinning}
                className="inline-flex items-center gap-2.5 rounded-xl bg-amber-500 px-6 py-3 text-sm font-semibold text-zinc-950 shadow-lg shadow-amber-500/15 transition-all hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Dices
                  className={`h-5 w-5 ${isSpinning ? 'animate-spin' : ''}`}
                />
                <span>
                  {isSpinning ? 'Eligiendo película...' : 'Sortear película'}
                </span>
              </button>
            </div>
          </section>

          {matchingMovies.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-12 text-center">
              <p className="text-base font-medium text-zinc-200">
                Ninguna película coincide con los filtros actuales
              </p>
              <p className="mt-1 text-sm text-zinc-400">
                Prueba ampliando la duración máxima, cambiando el género o
                incluyendo otros estados.
              </p>
              {hasCustomFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-medium text-zinc-200 transition-colors hover:bg-zinc-800"
                >
                  <FilterX className="h-4 w-4" />
                  <span>Restablecer filtros</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              {rouletteStrip.length > 0 && (
                <section
                  aria-live="polite"
                  className={`overflow-hidden rounded-2xl border bg-zinc-900/80 p-4 sm:p-5 transition-colors ${
                    isSpinning
                      ? 'border-amber-500/60 ring-2 ring-amber-500/20'
                      : 'border-amber-500/40'
                  }`}
                >
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-300">
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>
                        {isSpinning
                          ? 'Girando ruleta...'
                          : '¡Película seleccionada!'}
                      </span>
                    </span>
                    <span className="text-xs text-zinc-400">
                      {matchingMovies.length} candidatas
                    </span>
                  </div>

                  <div
                    ref={viewportRef}
                    className="relative w-full overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-950/90 py-4"
                  >
                    <div
                      ref={trackRef}
                      onTransitionEnd={(event) => {
                        if (
                          event.propertyName === 'transform' &&
                          event.target === trackRef.current &&
                          isSpinning
                        ) {
                          finishSpin(spinIdRef.current);
                        }
                      }}
                      style={{
                        gap: `${ROULETTE_CARD_GAP}px`,
                        transform: `translate3d(${rouletteTranslateX}px, 0, 0)`,
                        transition: transitionEnabled
                          ? `transform ${ROULETTE_TRANSITION_MS}ms cubic-bezier(0.12, 0.85, 0.22, 1)`
                          : 'none',
                      }}
                      className="flex items-center will-change-transform"
                    >
                      {rouletteStrip.map((item, index) => {
                        const cardPosterUrl = getTmdbImageUrl(
                          item.movie.poster_path,
                          'w342'
                        );
                        const isWinner =
                          !isSpinning && index === ROULETTE_TARGET_INDEX;
                        const isDimmed =
                          !isSpinning && index !== ROULETTE_TARGET_INDEX;

                        return (
                          <div
                            key={`${item.tmdb_id}-${index}`}
                            style={{
                              width: `${ROULETTE_CARD_WIDTH}px`,
                              height: `${ROULETTE_CARD_HEIGHT}px`,
                            }}
                            className={`relative shrink-0 overflow-hidden rounded-xl border bg-zinc-900 transition-all duration-300 ${
                              isWinner
                                ? 'scale-[1.03] border-amber-400 shadow-lg shadow-amber-500/25 ring-2 ring-amber-400/50'
                                : 'border-zinc-800'
                            } ${isDimmed ? 'opacity-40' : 'opacity-100'}`}
                          >
                            {cardPosterUrl ? (
                              <Image
                                src={cardPosterUrl}
                                alt={item.movie.title}
                                fill
                                sizes="112px"
                                className="object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-2 text-center text-zinc-500">
                                <Film className="h-6 w-6" />
                                <span className="line-clamp-2 text-[11px] font-medium text-zinc-400">
                                  {item.movie.title}
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-zinc-950 to-transparent sm:w-16"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-zinc-950 to-transparent sm:w-16"
                    />

                    <div
                      aria-hidden="true"
                      style={{
                        width: `${ROULETTE_CARD_WIDTH + 10}px`,
                        height: `${ROULETTE_CARD_HEIGHT + 10}px`,
                      }}
                      className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-amber-400 shadow-[0_0_24px_rgba(245,158,11,0.35)]"
                    >
                      <span className="absolute -top-1.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 bg-amber-400" />
                      <span className="absolute -bottom-1.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 bg-amber-400" />
                    </div>
                  </div>
                </section>
              )}

              {!isSpinning && pickedMovie ? (
                <section
                  aria-live="polite"
                  className="overflow-hidden rounded-2xl border border-amber-500/40 bg-zinc-900/85 shadow-lg shadow-amber-500/5"
                >
                  <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-[220px_1fr]">
                    <div className="relative mx-auto aspect-[2/3] w-48 overflow-hidden rounded-xl border border-amber-500/30 bg-zinc-950 md:mx-0 md:w-full">
                      {posterUrl ? (
                        <Image
                          src={posterUrl}
                          alt={pickedMovie.movie.title}
                          fill
                          sizes="(max-width: 768px) 192px, 220px"
                          className="object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-zinc-600">
                          <Film className="h-10 w-10" />
                          <span className="text-xs">Sin póster</span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col justify-between gap-5">
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-300">
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>Tu elección de hoy</span>
                          </span>

                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium ${
                              STATUS_BADGE_CLASSES[pickedMovie.status]
                            }`}
                          >
                            {MOVIE_STATUS_LABELS[pickedMovie.status].label}
                          </span>

                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium ${
                              DOWNLOAD_BADGE_CLASSES[pickedMovie.download_status]
                            }`}
                          >
                            {
                              DOWNLOAD_STATUS_LABELS[pickedMovie.download_status]
                                .label
                            }
                          </span>

                          {pickedMovie.rating !== null && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-300">
                              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                              <span>
                                {pickedMovie.rating
                                  .toFixed(1)
                                  .replace('.0', '')}
                              </span>
                            </span>
                          )}
                        </div>

                        <div>
                          <h2 className="text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
                            {pickedMovie.movie.title}
                          </h2>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-zinc-400">
                            {pickedMovie.movie.release_year && (
                              <span>{pickedMovie.movie.release_year}</span>
                            )}
                            {pickedMovie.movie.runtime && (
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3.5 w-3.5 text-zinc-500" />
                                <span>{pickedMovie.movie.runtime} min</span>
                              </span>
                            )}
                            {pickedMovie.movie.director && (
                              <span>Dir. {pickedMovie.movie.director}</span>
                            )}
                          </div>
                        </div>

                        {pickedMovie.movie.genres.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {pickedMovie.movie.genres.map((genre) => (
                              <span
                                key={genre.id}
                                className="rounded-lg border border-zinc-800 bg-zinc-950/80 px-2.5 py-1 text-xs font-medium text-zinc-300"
                              >
                                {genre.name}
                              </span>
                            ))}
                          </div>
                        )}

                        <p className="text-sm leading-relaxed text-zinc-300">
                          {pickedMovie.movie.overview?.trim() ||
                            'Esta película no tiene sinopsis disponible.'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 border-t border-zinc-800/80 pt-4">
                        <Link
                          href={`/movies/${pickedMovie.tmdb_id}`}
                          className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400"
                        >
                          <span>Ver ficha completa</span>
                          <ArrowRight className="h-4 w-4" />
                        </Link>

                        <button
                          type="button"
                          onClick={() => runPick(true)}
                          className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800"
                        >
                          <RefreshCw className="h-4 w-4" />
                          <span>Volver a sortear</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </section>
              ) : (
                !isSpinning && (
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-12 text-center">
                    <Dices className="h-10 w-10 text-amber-400/80" />
                    <p className="mt-3 text-base font-medium text-zinc-200">
                      Todo listo para elegir
                    </p>
                    <p className="mt-1 text-sm text-zinc-400">
                      Pulsa «Sortear película» para escoger una al azar entre
                      las {matchingMovies.length} candidatas.
                    </p>
                  </div>
                )
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
