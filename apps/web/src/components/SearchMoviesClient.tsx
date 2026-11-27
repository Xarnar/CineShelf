'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ExternalLink,
  Film,
  Loader2,
  Plus,
  Search,
  Star,
} from 'lucide-react';
import {
  getTmdbImageUrl,
  type TmdbMovieSearchResult,
  type TmdbPaginatedResponse,
} from '@cineshelf/shared';

interface SearchMoviesClientProps {
  initialLibraryTmdbIds: number[];
}

function getReleaseYear(releaseDate: string | null | undefined): string | null {
  if (!releaseDate || releaseDate.length < 4) {
    return null;
  }
  const year = releaseDate.slice(0, 4);
  return /^\d{4}$/.test(year) ? year : null;
}

export function SearchMoviesClient({
  initialLibraryTmdbIds,
}: SearchMoviesClientProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TmdbMovieSearchResult[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [totalResults, setTotalResults] = useState(0);
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [libraryIds, setLibraryIds] = useState<Set<number>>(
    () => new Set(initialLibraryTmdbIds)
  );
  const [addingIds, setAddingIds] = useState<Set<number>>(() => new Set());
  const [addError, setAddError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);

  const executeSearch = useCallback(async (term: string, targetPage = 1) => {
    const trimmed = term.trim();
    abortControllerRef.current?.abort();

    if (!trimmed) {
      setResults([]);
      setPage(1);
      setTotalPages(0);
      setTotalResults(0);
      setHasSearched(false);
      setLoading(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams({
        query: trimmed,
        page: String(targetPage),
      });
      const response = await fetch(`/api/tmdb/search?${params.toString()}`, {
        signal: controller.signal,
      });

      const data = (await response.json()) as
        | TmdbPaginatedResponse<TmdbMovieSearchResult>
        | { error?: string };

      if (!response.ok) {
        const message =
          'error' in data && data.error
            ? data.error
            : 'No se pudo completar la búsqueda.';
        throw new Error(message);
      }

      const payload = data as TmdbPaginatedResponse<TmdbMovieSearchResult>;
      setResults(payload.results ?? []);
      setPage(payload.page ?? targetPage);
      setTotalPages(payload.total_pages ?? 0);
      setTotalResults(payload.total_results ?? 0);
      setHasSearched(true);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Ocurrió un error inesperado al buscar películas.'
      );
      setHasSearched(true);
    } finally {
      if (abortControllerRef.current === controller) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      abortControllerRef.current?.abort();
      setResults([]);
      setPage(1);
      setTotalPages(0);
      setTotalResults(0);
      setHasSearched(false);
      setLoading(false);
      setError(null);
      return;
    }

    const timer = window.setTimeout(() => {
      void executeSearch(trimmed, 1);
    }, 400);

    return () => {
      window.clearTimeout(timer);
    };
  }, [query, executeSearch]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  function handleFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void executeSearch(query, 1);
  }

  async function handleAddMovie(tmdbId: number) {
    if (addingIds.has(tmdbId) || libraryIds.has(tmdbId)) {
      return;
    }

    setAddError(null);
    setAddingIds((prev) => {
      const next = new Set(prev);
      next.add(tmdbId);
      return next;
    });

    try {
      const response = await fetch('/api/library/add', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ tmdbId }),
      });

      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(
          data.error || 'No se pudo añadir la película a tu biblioteca.'
        );
      }

      setLibraryIds((prev) => {
        const next = new Set(prev);
        next.add(tmdbId);
        return next;
      });
    } catch (err) {
      setAddError(
        err instanceof Error
          ? err.message
          : 'No se pudo añadir la película a tu biblioteca.'
      );
    } finally {
      setAddingIds((prev) => {
        const next = new Set(prev);
        next.delete(tmdbId);
        return next;
      });
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleFormSubmit} className="relative">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-4 h-5 w-5 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Busca por título (ej. Dune, Parasite, El Padrino)..."
              aria-label="Buscar películas en TMDB"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 py-3.5 pr-4 pl-12 text-sm text-zinc-100 placeholder-zinc-500 transition-colors focus:border-amber-500/60 focus:ring-2 focus:ring-amber-500/20 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-6 py-3.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Buscando...</span>
              </>
            ) : (
              <>
                <Search className="h-4 w-4" />
                <span>Buscar</span>
              </>
            )}
          </button>
        </div>
      </form>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
          <div>
            <p className="font-medium text-rose-100">Error al buscar en TMDB</p>
            <p className="mt-0.5 text-rose-200/80">{error}</p>
          </div>
        </div>
      )}

      {addError && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
          <p>{addError}</p>
        </div>
      )}

      {!hasSearched && !loading && (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/20">
            <Film className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-zinc-100">
            Explora el catálogo de TMDB
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-zinc-400">
            Escribe el título de una película para buscar sus datos y añadirla a
            tu biblioteca personal con un clic.
          </p>
        </div>
      )}

      {loading && results.length === 0 && (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <div
              key={index}
              className="overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900/60"
            >
              <div className="aspect-[2/3] animate-pulse bg-zinc-800/80" />
              <div className="space-y-3 p-4">
                <div className="h-5 w-3/4 animate-pulse rounded bg-zinc-800" />
                <div className="h-4 w-1/3 animate-pulse rounded bg-zinc-800/70" />
                <div className="h-12 animate-pulse rounded bg-zinc-800/50" />
                <div className="h-10 animate-pulse rounded-xl bg-zinc-800" />
              </div>
            </div>
          ))}
        </div>
      )}

      {hasSearched && !loading && !error && results.length === 0 && (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/40 px-6 py-14 text-center">
          <Search className="h-10 w-10 text-zinc-600" />
          <h2 className="mt-3 text-base font-semibold text-zinc-200">
            Sin resultados para &ldquo;{query.trim()}&rdquo;
          </h2>
          <p className="mt-1 text-sm text-zinc-400">
            Prueba con el título original o verifica la ortografía.
          </p>
        </div>
      )}

      {results.length > 0 && (
        <div className="space-y-6">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>
              Mostrando <strong className="text-zinc-200">{results.length}</strong>{' '}
              de <strong className="text-zinc-200">{totalResults}</strong>{' '}
              resultados
            </span>
            {totalPages > 1 && (
              <span>
                Página <strong className="text-zinc-200">{page}</strong> de{' '}
                <strong className="text-zinc-200">{totalPages}</strong>
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {results.map((movie) => {
              const posterUrl = getTmdbImageUrl(movie.poster_path, 'w500');
              const releaseYear = getReleaseYear(movie.release_date);
              const inLibrary = libraryIds.has(movie.id);
              const isAdding = addingIds.has(movie.id);

              return (
                <article
                  key={movie.id}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900/60 transition-colors hover:border-zinc-700"
                >
                  <div className="relative aspect-[2/3] w-full overflow-hidden bg-zinc-950">
                    {posterUrl ? (
                      <Image
                        src={posterUrl}
                        alt={`Póster de ${movie.title}`}
                        fill
                        sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                        className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-zinc-600">
                        <Film className="h-10 w-10" />
                        <span className="text-xs">Sin póster</span>
                      </div>
                    )}

                    {inLibrary && (
                      <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-zinc-950/85 px-2.5 py-1 text-xs font-medium text-emerald-300 backdrop-blur-sm">
                        <Check className="h-3.5 w-3.5" />
                        <span>En tu biblioteca</span>
                      </div>
                    )}

                    {movie.vote_average > 0 && (
                      <div className="absolute top-3 right-3 inline-flex items-center gap-1 rounded-full border border-zinc-700/80 bg-zinc-950/85 px-2.5 py-1 text-xs font-medium text-amber-300 backdrop-blur-sm">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                        <span>{movie.vote_average.toFixed(1)}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col justify-between gap-4 p-4">
                    <div className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="line-clamp-2 text-base font-semibold leading-snug text-zinc-100">
                          {movie.title}
                        </h3>
                        {releaseYear && (
                          <span className="shrink-0 text-xs font-medium text-zinc-400">
                            {releaseYear}
                          </span>
                        )}
                      </div>

                      <p className="line-clamp-3 text-xs leading-relaxed text-zinc-400">
                        {movie.overview ||
                          'Sin sinopsis disponible en español.'}
                      </p>
                    </div>

                    {inLibrary ? (
                      <Link
                        href={`/movies/${movie.id}`}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20"
                      >
                        <span>Ver en biblioteca</span>
                        <ExternalLink className="h-4 w-4" />
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleAddMovie(movie.id)}
                        disabled={isAdding}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isAdding ? (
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
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => void executeSearch(query, page - 1)}
                disabled={loading || page <= 1}
                className="rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2 text-sm font-medium text-zinc-200 transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Anterior
              </button>
              <span className="text-sm text-zinc-400">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => void executeSearch(query, page + 1)}
                disabled={loading || page >= totalPages}
                className="rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2 text-sm font-medium text-zinc-200 transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Siguiente
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
