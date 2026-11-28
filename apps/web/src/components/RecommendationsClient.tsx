'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  Film,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Star,
  UserCheck,
} from 'lucide-react';
import { getTmdbImageUrl, type TasteProfile } from '@cineshelf/shared';

interface RecommendationItem {
  tmdb_id: number;
  title: string;
  release_year: number | null;
  poster_path: string | null;
  overview: string | null;
  vote_average: number | null;
  genres: string[];
  explanation: string;
}

interface RecommendationsApiResponse {
  profile: TasteProfile;
  recommendations: RecommendationItem[];
  source: 'gemini' | 'heuristic';
  error?: string;
}

type AddedMode = 'library' | 'to_download';

export function RecommendationsClient() {
  const [profile, setProfile] = useState<TasteProfile | null>(null);
  const [recommendations, setRecommendations] = useState<RecommendationItem[]>(
    []
  );
  const [source, setSource] = useState<'gemini' | 'heuristic' | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [addingState, setAddingState] = useState<Record<number, AddedMode>>({});
  const [addedMovies, setAddedMovies] = useState<Record<number, AddedMode>>({});
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchRecommendations = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/recommendations', {
        method: 'GET',
        cache: 'no-store',
      });

      const data = (await response.json()) as RecommendationsApiResponse;
      if (!response.ok) {
        throw new Error(
          data.error || 'No se pudieron generar tus recomendaciones.'
        );
      }

      setProfile(data.profile);
      setRecommendations(data.recommendations ?? []);
      setSource(data.source);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Ocurrió un error al consultar recomendaciones.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchRecommendations();
  }, [fetchRecommendations]);

  async function handleAddMovie(tmdbId: number, mode: AddedMode) {
    if (addingState[tmdbId] || addedMovies[tmdbId]) {
      return;
    }

    setActionError(null);
    setAddingState((prev) => ({ ...prev, [tmdbId]: mode }));

    try {
      const payload =
        mode === 'to_download'
          ? { tmdbId, downloadStatus: 'to_download' }
          : { tmdbId };

      const response = await fetch('/api/library/add', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(
          data.error || 'No se pudo añadir la película a tu biblioteca.'
        );
      }

      setAddedMovies((prev) => ({ ...prev, [tmdbId]: mode }));
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'No se pudo añadir la película a tu biblioteca.'
      );
    } finally {
      setAddingState((prev) => {
        const next = { ...prev };
        delete next[tmdbId];
        return next;
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-zinc-800/90 bg-zinc-900/70 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-zinc-100">
              Tu perfil de gustos
            </h2>
            {source && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  source === 'gemini'
                    ? 'border border-amber-500/30 bg-amber-500/15 text-amber-300'
                    : 'border border-zinc-700 bg-zinc-800 text-zinc-300'
                }`}
              >
                <Sparkles className="h-3 w-3" />
                {source === 'gemini' ? 'IA · Gemini' : 'Motor heurístico'}
              </span>
            )}
          </div>

          {profile ? (
            <div className="space-y-2 text-sm text-zinc-400">
              {profile.topGenres.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-medium text-zinc-500">
                    Géneros favoritos:
                  </span>
                  {profile.topGenres.map((genre) => (
                    <span
                      key={genre.id}
                      className="rounded-md border border-zinc-700/80 bg-zinc-950/70 px-2 py-0.5 text-xs font-medium text-zinc-200"
                    >
                      {genre.name}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-zinc-400">
                  Aún no tienes películas puntuadas con 3.5+ estrellas o
                  marcadas para volver a ver. Mostrando sugerencias populares.
                </p>
              )}

              {profile.topDirectors.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500">
                    <UserCheck className="h-3.5 w-3.5" />
                    Directores frecuentes:
                  </span>
                  {profile.topDirectors.slice(0, 3).map((director) => (
                    <span
                      key={director}
                      className="rounded-md bg-zinc-800/80 px-2 py-0.5 text-xs text-zinc-300"
                    >
                      {director}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-zinc-400">
              Analizando tu biblioteca para construir tu perfil cinematográfico...
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => void fetchRecommendations()}
          disabled={loading}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Generando...</span>
            </>
          ) : (
            <>
              <RefreshCw className="h-4 w-4" />
              <span>Generar / Actualizar recomendaciones</span>
            </>
          )}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
          <p>{error}</p>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
          <p>{actionError}</p>
        </div>
      )}

      {loading && recommendations.length === 0 ? (
        <div className="grid gap-5 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <div
              key={index}
              className="flex animate-pulse gap-4 rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-4"
            >
              <div className="h-40 w-28 shrink-0 rounded-xl bg-zinc-800" />
              <div className="flex-1 space-y-3 py-1">
                <div className="h-5 w-2/3 rounded bg-zinc-800" />
                <div className="h-3 w-1/3 rounded bg-zinc-800" />
                <div className="h-16 w-full rounded-xl bg-zinc-800/80" />
                <div className="h-9 w-full rounded-lg bg-zinc-800" />
              </div>
            </div>
          ))}
        </div>
      ) : !loading && !error && recommendations.length === 0 ? (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-10 text-center">
          <Film className="mx-auto h-10 w-10 text-zinc-600" />
          <h3 className="mt-3 text-base font-semibold text-zinc-200">
            No encontramos nuevas recomendaciones por ahora
          </h3>
          <p className="mt-1 text-sm text-zinc-400">
            Añade o puntúa algunas películas en tu biblioteca para afinar el
            motor de recomendaciones.
          </p>
          <Link
            href="/search"
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400"
          >
            Buscar películas
          </Link>
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {recommendations.map((rec) => {
            const posterUrl = getTmdbImageUrl(rec.poster_path, 'w342');
            const addingMode = addingState[rec.tmdb_id];
            const addedMode = addedMovies[rec.tmdb_id];

            return (
              <article
                key={rec.tmdb_id}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-zinc-800/90 bg-zinc-900/70 p-4 transition-colors hover:border-zinc-700"
              >
                <div className="flex gap-4">
                  <div className="relative h-44 w-28 shrink-0 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
                    {posterUrl ? (
                      <Image
                        src={posterUrl}
                        alt={`Póster de ${rec.title}`}
                        fill
                        sizes="112px"
                        className="object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-zinc-700">
                        <Film className="h-8 w-8" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-2.5">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-base font-bold leading-snug text-zinc-100">
                          {rec.title}
                        </h3>
                        {rec.vote_average !== null && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-zinc-800 px-2 py-0.5 text-xs font-medium text-amber-300">
                            <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                            {rec.vote_average.toFixed(1)}
                          </span>
                        )}
                      </div>
                      {rec.release_year && (
                        <p className="text-xs text-zinc-400">
                          {rec.release_year}
                        </p>
                      )}
                    </div>

                    {rec.genres.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {rec.genres.slice(0, 3).map((genre) => (
                          <span
                            key={genre}
                            className="rounded-md border border-zinc-800 bg-zinc-950/80 px-2 py-0.5 text-[11px] font-medium text-zinc-300"
                          >
                            {genre}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3">
                      <div className="flex items-start gap-2">
                        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                        <p className="text-xs leading-relaxed text-amber-100">
                          {rec.explanation}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {rec.overview && (
                  <p className="line-clamp-2 text-xs leading-relaxed text-zinc-400">
                    {rec.overview}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800/80 pt-3">
                  {addedMode ? (
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300">
                        <Check className="h-3.5 w-3.5" />
                        {addedMode === 'to_download'
                          ? 'Añadida · Por descargar'
                          : 'Añadida a tu biblioteca'}
                      </span>
                      <Link
                        href={`/movies/${rec.tmdb_id}`}
                        className="text-xs font-medium text-amber-400 hover:text-amber-300"
                      >
                        Ver ficha →
                      </Link>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          void handleAddMovie(rec.tmdb_id, 'library')
                        }
                        disabled={Boolean(addingMode)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800/90 px-3 py-2 text-xs font-semibold text-zinc-100 transition-colors hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {addingMode === 'library' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Plus className="h-3.5 w-3.5" />
                        )}
                        <span>Añadir a biblioteca</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          void handleAddMovie(rec.tmdb_id, 'to_download')
                        }
                        disabled={Boolean(addingMode)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {addingMode === 'to_download' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                        <span>Añadir y marcar Por descargar</span>
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
