'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Compass,
  ExternalLink,
  Film,
  Loader2,
  Plus,
  Search,
  Star,
  User,
} from 'lucide-react';
import {
  getTmdbImageUrl,
  type TmdbMovieSearchResult,
  type TmdbPaginatedResponse,
  type TmdbPersonMovieCredit,
  type TmdbPersonSearchResult,
} from '@cineshelf/shared';

type SearchMode = 'search' | 'discover' | 'person';

const TMDB_GENRES = [
  { id: '28', name: 'Acción' },
  { id: '12', name: 'Aventura' },
  { id: '16', name: 'Animación' },
  { id: '35', name: 'Comedia' },
  { id: '80', name: 'Crimen' },
  { id: '99', name: 'Documental' },
  { id: '18', name: 'Drama' },
  { id: '10751', name: 'Familia' },
  { id: '14', name: 'Fantasía' },
  { id: '36', name: 'Historia' },
  { id: '27', name: 'Terror' },
  { id: '10402', name: 'Música' },
  { id: '9648', name: 'Misterio' },
  { id: '10749', name: 'Romance' },
  { id: '878', name: 'Ciencia ficción' },
  { id: '53', name: 'Suspense' },
  { id: '10752', name: 'Bélica' },
  { id: '37', name: 'Western' },
] as const;

const MIN_VOTE_OPTIONS = [
  { value: '', label: 'Cualquiera' },
  { value: '6', label: '6+' },
  { value: '7', label: '7+' },
  { value: '7.5', label: '7.5+' },
  { value: '8', label: '8+' },
] as const;

const MAX_VOTE_OPTIONS = [
  { value: '', label: 'Cualquiera' },
  { value: '7', label: '7' },
  { value: '8', label: '8' },
  { value: '9', label: '9' },
] as const;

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
  const [mode, setMode] = useState<SearchMode>('search');
  const [query, setQuery] = useState('');
  const [genreId, setGenreId] = useState('all');
  const [minVote, setMinVote] = useState('');
  const [maxVote, setMaxVote] = useState('');

  const [results, setResults] = useState<TmdbMovieSearchResult[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [totalResults, setTotalResults] = useState(0);
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [personQuery, setPersonQuery] = useState('');
  const [personResults, setPersonResults] = useState<TmdbPersonSearchResult[]>([]);
  const [selectedPerson, setSelectedPerson] =
    useState<TmdbPersonSearchResult | null>(null);
  const [personMovies, setPersonMovies] = useState<TmdbPersonMovieCredit[]>([]);
  const [hasSearchedPerson, setHasSearchedPerson] = useState(false);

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

  const executeDiscover = useCallback(
    async (
      targetGenreId: string,
      targetMinVote: string,
      targetMaxVote: string,
      targetPage = 1
    ) => {
      abortControllerRef.current?.abort();

      const controller = new AbortController();
      abortControllerRef.current = controller;

      setLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams({
          page: String(targetPage),
        });
        if (targetGenreId && targetGenreId !== 'all') {
          params.set('genreId', targetGenreId);
        }
        if (targetMinVote) {
          params.set('minVote', targetMinVote);
        }
        if (targetMaxVote) {
          params.set('maxVote', targetMaxVote);
        }

        const response = await fetch(`/api/tmdb/discover?${params.toString()}`, {
          signal: controller.signal,
        });

        const data = (await response.json()) as
          | TmdbPaginatedResponse<TmdbMovieSearchResult>
          | { error?: string };

        if (!response.ok) {
          const message =
            'error' in data && data.error
              ? data.error
              : 'No se pudo completar la exploración.';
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
            : 'Ocurrió un error inesperado al explorar películas.'
        );
        setHasSearched(true);
      } finally {
        if (abortControllerRef.current === controller) {
          setLoading(false);
        }
      }
    },
    []
  );

  const executePersonSearch = useCallback(async (term: string) => {
    const trimmed = term.trim();
    abortControllerRef.current?.abort();

    if (!trimmed) {
      setPersonResults([]);
      setSelectedPerson(null);
      setPersonMovies([]);
      setHasSearchedPerson(false);
      setLoading(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setError(null);
    setSelectedPerson(null);
    setPersonMovies([]);

    try {
      const params = new URLSearchParams({ query: trimmed });
      const response = await fetch(`/api/tmdb/person?${params.toString()}`, {
        signal: controller.signal,
      });

      const data = (await response.json()) as
        | { results?: TmdbPersonSearchResult[]; error?: string }
        | { error?: string };

      if (!response.ok) {
        const message =
          'error' in data && data.error
            ? data.error
            : 'No se pudo completar la búsqueda de personas.';
        throw new Error(message);
      }

      const payload = data as { results?: TmdbPersonSearchResult[] };
      setPersonResults(payload.results ?? []);
      setHasSearchedPerson(true);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Ocurrió un error inesperado al buscar personas.'
      );
      setHasSearchedPerson(true);
    } finally {
      if (abortControllerRef.current === controller) {
        setLoading(false);
      }
    }
  }, []);

  const handleSelectPerson = useCallback(
    async (person: TmdbPersonSearchResult) => {
      abortControllerRef.current?.abort();

      const controller = new AbortController();
      abortControllerRef.current = controller;

      setSelectedPerson(person);
      setPersonMovies([]);
      setLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams({ personId: String(person.id) });
        const response = await fetch(`/api/tmdb/person?${params.toString()}`, {
          signal: controller.signal,
        });

        const data = (await response.json()) as
          | { cast?: TmdbPersonMovieCredit[]; error?: string }
          | { error?: string };

        if (!response.ok) {
          const message =
            'error' in data && data.error
              ? data.error
              : 'No se pudo cargar la filmografía.';
          throw new Error(message);
        }

        const payload = data as { cast?: TmdbPersonMovieCredit[] };
        setPersonMovies(payload.cast ?? []);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setError(
          err instanceof Error
            ? err.message
            : 'Ocurrió un error inesperado al cargar la filmografía.'
        );
      } finally {
        if (abortControllerRef.current === controller) {
          setLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (mode !== 'search') {
      return;
    }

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
  }, [mode, query, executeSearch]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  function handleModeChange(nextMode: SearchMode) {
    if (nextMode === mode) {
      return;
    }
    abortControllerRef.current?.abort();
    setMode(nextMode);
    setResults([]);
    setPage(1);
    setTotalPages(0);
    setTotalResults(0);
    setHasSearched(false);
    setPersonResults([]);
    setSelectedPerson(null);
    setPersonMovies([]);
    setHasSearchedPerson(false);
    setLoading(false);
    setError(null);
  }

  function handleFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void executeSearch(query, 1);
  }

  function handlePersonSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void executePersonSearch(personQuery);
  }

  function handleDiscoverSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void executeDiscover(genreId, minVote, maxVote, 1);
  }

  function handlePageChange(targetPage: number) {
    if (mode === 'search') {
      void executeSearch(query, targetPage);
    } else {
      void executeDiscover(genreId, minVote, maxVote, targetPage);
    }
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
      <div
        role="tablist"
        aria-label="Modo de búsqueda en TMDB"
        className="inline-flex w-full flex-col gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/70 p-1.5 sm:w-auto sm:flex-row sm:flex-wrap"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'search'}
          onClick={() => handleModeChange('search')}
          className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            mode === 'search'
              ? 'bg-amber-500 text-zinc-950 shadow-sm'
              : 'text-zinc-300 hover:bg-zinc-800/80 hover:text-zinc-100'
          }`}
        >
          <Search className="h-4 w-4" />
          <span>Buscar por título</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'discover'}
          onClick={() => handleModeChange('discover')}
          className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            mode === 'discover'
              ? 'bg-amber-500 text-zinc-950 shadow-sm'
              : 'text-zinc-300 hover:bg-zinc-800/80 hover:text-zinc-100'
          }`}
        >
          <Compass className="h-4 w-4" />
          <span>Explorar por género y puntaje</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'person'}
          onClick={() => handleModeChange('person')}
          className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            mode === 'person'
              ? 'bg-amber-500 text-zinc-950 shadow-sm'
              : 'text-zinc-300 hover:bg-zinc-800/80 hover:text-zinc-100'
          }`}
        >
          <User className="h-4 w-4" />
          <span>Por actor / persona</span>
        </button>
      </div>

      {mode === 'search' ? (
        <form onSubmit={handleFormSubmit} className="relative">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative min-w-0 flex-1">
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
      ) : mode === 'person' ? (
        <form onSubmit={handlePersonSubmit} className="relative">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative min-w-0 flex-1">
              <User className="pointer-events-none absolute top-1/2 left-4 h-5 w-5 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                value={personQuery}
                onChange={(event) => {
                  setPersonQuery(event.target.value);
                  if (selectedPerson) {
                    setSelectedPerson(null);
                    setPersonMovies([]);
                  }
                }}
                placeholder="Busca un actor o actriz (ej. Zendaya, Ryan Gosling, Al Pacino)..."
                aria-label="Buscar actores o personas en TMDB"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 py-3.5 pr-4 pl-12 text-sm text-zinc-100 placeholder-zinc-500 transition-colors focus:border-amber-500/60 focus:ring-2 focus:ring-amber-500/20 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !personQuery.trim()}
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
                  <span>Buscar persona</span>
                </>
              )}
            </button>
          </div>
        </form>
      ) : (
        <form
          onSubmit={handleDiscoverSubmit}
          className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <label
                htmlFor="discover-genre"
                className="block text-xs font-medium text-zinc-300"
              >
                Género
              </label>
              <select
                id="discover-genre"
                value={genreId}
                onChange={(event) => setGenreId(event.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 transition-colors focus:border-amber-500/60 focus:ring-2 focus:ring-amber-500/20 focus:outline-none"
              >
                <option value="all">Todos los géneros</option>
                {TMDB_GENRES.map((genre) => (
                  <option key={genre.id} value={genre.id}>
                    {genre.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="discover-min-vote"
                className="block text-xs font-medium text-zinc-300"
              >
                Puntuación mínima (TMDB)
              </label>
              <select
                id="discover-min-vote"
                value={minVote}
                onChange={(event) => setMinVote(event.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 transition-colors focus:border-amber-500/60 focus:ring-2 focus:ring-amber-500/20 focus:outline-none"
              >
                {MIN_VOTE_OPTIONS.map((option) => (
                  <option key={option.value || 'any'} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="discover-max-vote"
                className="block text-xs font-medium text-zinc-300"
              >
                Puntuación máxima (TMDB)
              </label>
              <select
                id="discover-max-vote"
                value={maxVote}
                onChange={(event) => setMaxVote(event.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 transition-colors focus:border-amber-500/60 focus:ring-2 focus:ring-amber-500/20 focus:outline-none"
              >
                {MAX_VOTE_OPTIONS.map((option) => (
                  <option key={option.value || 'any'} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={loading}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Explorando...</span>
                  </>
                ) : (
                  <>
                    <Compass className="h-4 w-4" />
                    <span>Explorar películas</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      )}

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

      {mode !== 'person' && !hasSearched && !loading && (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/20">
            {mode === 'search' ? (
              <Film className="h-7 w-7" />
            ) : (
              <Compass className="h-7 w-7" />
            )}
          </div>
          <h2 className="mt-4 text-lg font-semibold text-zinc-100">
            {mode === 'search'
              ? 'Explora el catálogo de TMDB'
              : 'Explora por género y puntaje'}
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-zinc-400">
            {mode === 'search'
              ? 'Escribe el título de una película para buscar sus datos y añadirla a tu biblioteca personal con un clic.'
              : 'Elige un género y un rango de puntuación en TMDB, luego pulsa «Explorar películas» para descubrir títulos.'}
          </p>
        </div>
      )}

      {mode === 'person' && !hasSearchedPerson && !selectedPerson && !loading && (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/20">
            <User className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-zinc-100">
            Busca por actor o actriz
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-zinc-400">
            Escribe el nombre de un intérprete para ver su filmografía y añadir
            sus películas a tu biblioteca.
          </p>
        </div>
      )}

      {mode === 'person' &&
        hasSearchedPerson &&
        !selectedPerson &&
        !loading &&
        !error &&
        personResults.length === 0 && (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/40 px-6 py-14 text-center">
            <User className="h-10 w-10 text-zinc-600" />
            <h2 className="mt-3 text-base font-semibold text-zinc-200">
              Sin personas para “{personQuery.trim()}”
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              Verifica la ortografía o prueba con otro nombre.
            </p>
          </div>
        )}

      {mode === 'person' && !selectedPerson && personResults.length > 0 && (
        <div className="space-y-4">
          <p className="text-xs text-zinc-400">
            Selecciona una persona para ver su filmografía (
            <strong className="text-zinc-200">{personResults.length}</strong>{' '}
            resultados)
          </p>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {personResults.map((person) => {
              const profileUrl = getTmdbImageUrl(person.profile_path, 'w185');
              return (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => void handleSelectPerson(person)}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900/60 text-left transition-colors hover:border-amber-500/50 hover:bg-zinc-900"
                >
                  <div className="relative aspect-[2/3] w-full overflow-hidden bg-zinc-950">
                    {profileUrl ? (
                      <Image
                        src={profileUrl}
                        alt={person.name}
                        fill
                        sizes="(max-width: 640px) 50vw, (max-width: 1024px) 25vw, 20vw"
                        className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-zinc-600">
                        <User className="h-10 w-10" />
                        <span className="text-xs">Sin foto</span>
                      </div>
                    )}
                  </div>
                  <div className="space-y-0.5 p-3">
                    <p className="line-clamp-2 text-sm font-semibold text-zinc-100 group-hover:text-amber-400">
                      {person.name}
                    </p>
                    {person.known_for_department && (
                      <p className="text-xs text-zinc-400">
                        {person.known_for_department}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {mode === 'person' && selectedPerson && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              {getTmdbImageUrl(selectedPerson.profile_path, 'w185') ? (
                <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full border border-zinc-700 bg-zinc-950">
                  <Image
                    src={getTmdbImageUrl(selectedPerson.profile_path, 'w185')!}
                    alt={selectedPerson.name}
                    fill
                    sizes="48px"
                    className="object-cover"
                  />
                </div>
              ) : (
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-zinc-700 bg-zinc-950 text-zinc-500">
                  <User className="h-6 w-6" />
                </div>
              )}
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold text-zinc-100">
                  Filmografía de {selectedPerson.name}
                </h2>
                <p className="text-xs text-zinc-400">
                  {loading
                    ? 'Cargando películas...'
                    : `${personMovies.length} ${
                        personMovies.length === 1 ? 'película' : 'películas'
                      }`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedPerson(null);
                setPersonMovies([]);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-600 hover:text-zinc-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Volver a personas</span>
            </button>
          </div>

          {!loading && !error && personMovies.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/40 px-6 py-14 text-center">
              <Film className="h-10 w-10 text-zinc-600" />
              <h3 className="mt-3 text-base font-semibold text-zinc-200">
                Sin películas registradas
              </h3>
              <p className="mt-1 text-sm text-zinc-400">
                No se encontraron créditos de películas para esta persona.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {personMovies.map((movie) => {
                const posterUrl = getTmdbImageUrl(movie.poster_path, 'w500');
                const releaseYear = getReleaseYear(movie.release_date);
                const inLibrary = libraryIds.has(movie.id);
                const isAdding = addingIds.has(movie.id);

                return (
                  <article
                    key={movie.id}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900/60 transition-colors hover:border-zinc-700"
                  >
                    <Link
                      href={`/movies/${movie.id}`}
                      className="relative block aspect-[2/3] w-full overflow-hidden bg-zinc-950"
                    >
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
                    </Link>

                    <div className="flex flex-1 flex-col justify-between gap-4 p-4">
                      <div className="space-y-1.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <Link
                            href={`/movies/${movie.id}`}
                            className="line-clamp-2 text-base font-semibold leading-snug text-zinc-100 transition-colors hover:text-amber-400"
                          >
                            {movie.title}
                          </Link>
                          {releaseYear && (
                            <span className="shrink-0 text-xs font-medium text-zinc-400">
                              {releaseYear}
                            </span>
                          )}
                        </div>

                        {movie.character && (
                          <p className="line-clamp-1 text-xs font-medium text-amber-300/90">
                            como {movie.character}
                          </p>
                        )}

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
          )}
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

      {mode !== 'person' && hasSearched && !loading && !error && results.length === 0 && (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/40 px-6 py-14 text-center">
          <Search className="h-10 w-10 text-zinc-600" />
          <h2 className="mt-3 text-base font-semibold text-zinc-200">
            {mode === 'search'
              ? `Sin resultados para “${query.trim()}”`
              : 'No se encontraron películas con esos filtros'}
          </h2>
          <p className="mt-1 text-sm text-zinc-400">
            {mode === 'search'
              ? 'Prueba con el título original o verifica la ortografía.'
              : 'Prueba cambiando el género o ampliando el rango de puntuación.'}
          </p>
        </div>
      )}

      {mode !== 'person' && results.length > 0 && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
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
                  <Link
                    href={`/movies/${movie.id}`}
                    className="relative block aspect-[2/3] w-full overflow-hidden bg-zinc-950"
                  >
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
                  </Link>

                  <div className="flex flex-1 flex-col justify-between gap-4 p-4">
                    <div className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <Link
                          href={`/movies/${movie.id}`}
                          className="line-clamp-2 text-base font-semibold leading-snug text-zinc-100 transition-colors hover:text-amber-400"
                        >
                          {movie.title}
                        </Link>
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
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => handlePageChange(page - 1)}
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
                onClick={() => handlePageChange(page + 1)}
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
