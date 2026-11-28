import type { Movie } from '../types/movie';
import type {
  TmdbClient,
  TmdbClientConfig,
  TmdbCollection,
  TmdbDiscoverParams,
  TmdbImageSize,
  TmdbMovieDetails,
  TmdbMovieSearchResult,
  TmdbPaginatedResponse,
  TmdbPersonMovieCredits,
  TmdbPersonSearchResult,
} from './types';

const TMDB_API_BASE_URL = 'https://api.themoviedb.org/3';
const TMDB_IMAGE_BASE_URL = 'https://image.tmdb.org/t/p';

/** Error thrown when a TMDB API request fails. */
export class TmdbError extends Error {
  readonly status: number;
  readonly statusMessage?: string;

  constructor(message: string, status: number, statusMessage?: string) {
    super(message);
    this.name = 'TmdbError';
    this.status = status;
    this.statusMessage = statusMessage;
  }
}

function isV4ReadAccessToken(token: string): boolean {
  return token.startsWith('eyJ') || token.length > 40;
}

function extractReleaseYear(releaseDate: string | null | undefined): number | null {
  if (!releaseDate) {
    return null;
  }
  const yearStr = releaseDate.slice(0, 4);
  if (!/^\d{4}$/.test(yearStr)) {
    return null;
  }
  const year = Number.parseInt(yearStr, 10);
  return Number.isFinite(year) ? year : null;
}

/** Builds a full TMDB image URL for a given path and size, or returns `null` when `path` is empty. */
export function getTmdbImageUrl(
  path: string | null,
  size: TmdbImageSize = 'w500'
): string | null {
  if (!path) {
    return null;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${TMDB_IMAGE_BASE_URL}/${size}${normalizedPath}`;
}

/** Maps a TMDB movie details payload (with appended credits and keywords) into CineShelf's `Movie` type. */
export function mapTmdbDetailsToMovie(details: TmdbMovieDetails): Movie {
  const director =
    details.credits?.crew.find((member) => member.job === 'Director')?.name ?? null;
  const castMembers = [...(details.credits?.cast ?? [])]
    .sort((a, b) => a.order - b.order)
    .slice(0, 10)
    .map((member) => member.name);
  const keywords = (details.keywords?.keywords ?? []).map((keyword) => keyword.name);
  const voteAverage =
    typeof details.vote_average === 'number' && Number.isFinite(details.vote_average)
      ? Math.round(details.vote_average * 10) / 10
      : null;

  return {
    tmdb_id: details.id,
    title: details.title,
    original_title: details.original_title || null,
    overview: details.overview || null,
    poster_path: details.poster_path ?? null,
    backdrop_path: details.backdrop_path ?? null,
    release_year: extractReleaseYear(details.release_date),
    release_date: details.release_date || null,
    runtime: details.runtime ?? null,
    genres: details.genres ?? [],
    keywords,
    director,
    cast_members: castMembers,
    collection_id: details.belongs_to_collection?.id ?? null,
    collection_name: details.belongs_to_collection?.name ?? null,
    vote_average: voteAverage,
    updated_at: new Date().toISOString(),
  };
}

/** Creates a typed TMDB API client supporting both v3 API keys and v4 Read Access Tokens. */
export function createTmdbClient(config: TmdbClientConfig): TmdbClient {
  const apiKey = config.apiKey.trim();
  if (!apiKey) {
    throw new Error('TMDB apiKey must not be empty.');
  }

  const language = config.language ?? 'es-MX';
  const fetchFn = config.fetchImpl ?? globalThis.fetch;
  const useBearerAuth = isV4ReadAccessToken(apiKey);

  async function request<T>(
    path: string,
    queryParams: Record<string, string | number | boolean | undefined> = {}
  ): Promise<T> {
    const url = new URL(`${TMDB_API_BASE_URL}${path}`);
    url.searchParams.set('language', language);

    if (!useBearerAuth) {
      url.searchParams.set('api_key', apiKey);
    }

    for (const [key, value] of Object.entries(queryParams)) {
      if (value !== undefined) {
        url.searchParams.set(key, String(value));
      }
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (useBearerAuth) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const response = await fetchFn(url.toString(), {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      let statusMessage: string | undefined;
      try {
        const errorBody = (await response.json()) as { status_message?: unknown };
        if (typeof errorBody.status_message === 'string') {
          statusMessage = errorBody.status_message;
        }
      } catch {
        // Ignore JSON parse errors on non-JSON error responses.
      }

      throw new TmdbError(
        statusMessage
          ? `TMDB request failed (${response.status}): ${statusMessage}`
          : `TMDB request failed with status ${response.status}`,
        response.status,
        statusMessage
      );
    }

    return (await response.json()) as T;
  }

  return {
    searchMovies(query: string, page = 1) {
      return request<TmdbPaginatedResponse<TmdbMovieSearchResult>>('/search/movie', {
        query,
        page,
        include_adult: false,
      });
    },

    getMovieDetails(tmdbId: number) {
      return request<TmdbMovieDetails>(`/movie/${tmdbId}`, {
        append_to_response: 'credits,keywords',
      });
    },

    discoverMovies(params: TmdbDiscoverParams = {}) {
      return request<TmdbPaginatedResponse<TmdbMovieSearchResult>>('/discover/movie', {
        ...params,
      });
    },

    getMovieRecommendations(tmdbId: number, page = 1) {
      return request<TmdbPaginatedResponse<TmdbMovieSearchResult>>(
        `/movie/${tmdbId}/recommendations`,
        { page }
      );
    },

    getCollection(collectionId: number) {
      return request<TmdbCollection>(`/collection/${collectionId}`);
    },

    searchPeople(query: string, page = 1) {
      return request<TmdbPaginatedResponse<TmdbPersonSearchResult>>('/search/person', {
        query,
        page,
        include_adult: false,
      });
    },

    getPersonMovieCredits(personId: number) {
      return request<TmdbPersonMovieCredits>(`/person/${personId}/movie_credits`);
    },
  };
}
