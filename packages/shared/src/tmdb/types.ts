import type { MovieGenre } from '../types/movie';

/** Supported TMDB poster/backdrop image sizes. */
export type TmdbImageSize = 'w185' | 'w342' | 'w500' | 'w780' | 'original';

/** Generic paginated response wrapper returned by TMDB list endpoints. */
export interface TmdbPaginatedResponse<T> {
  page: number;
  results: T[];
  total_pages: number;
  total_results: number;
}

/** Movie item returned by `/search/movie`, `/discover/movie`, and `/recommendations`. */
export interface TmdbMovieSearchResult {
  id: number;
  title: string;
  original_title: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date: string;
  genre_ids: number[];
  vote_average: number;
  vote_count: number;
  popularity: number;
  adult: boolean;
  original_language: string;
  video: boolean;
}

/** Cast member entry in TMDB movie credits. */
export interface TmdbCastMember {
  id: number;
  name: string;
  character: string;
  order: number;
  profile_path: string | null;
}

/** Crew member entry in TMDB movie credits. */
export interface TmdbCrewMember {
  id: number;
  name: string;
  job: string;
  department: string;
  profile_path: string | null;
}

/** Credits payload returned when `append_to_response=credits` is requested. */
export interface TmdbCredits {
  cast: TmdbCastMember[];
  crew: TmdbCrewMember[];
}

/** Single keyword tag returned by TMDB. */
export interface TmdbKeyword {
  id: number;
  name: string;
}

/** Keywords payload returned when `append_to_response=keywords` is requested. */
export interface TmdbKeywordsResponse {
  id?: number;
  keywords: TmdbKeyword[];
}

/** Full movie details returned by `/movie/{id}`. */
export interface TmdbMovieDetails {
  id: number;
  title: string;
  original_title: string;
  overview: string | null;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date: string;
  runtime: number | null;
  genres: MovieGenre[];
  vote_average: number;
  vote_count: number;
  popularity?: number;
  tagline?: string | null;
  status?: string;
  original_language?: string;
  belongs_to_collection?: {
    id: number;
    name: string;
    poster_path: string | null;
    backdrop_path: string | null;
  } | null;
  credits?: TmdbCredits;
  keywords?: TmdbKeywordsResponse;
}

/** Movie item inside a TMDB collection/saga returned by `/collection/{id}`. */
export interface TmdbCollectionPart {
  id: number;
  title: string;
  poster_path: string | null;
  release_date: string;
  vote_average: number;
}

/** Collection/saga details returned by `/collection/{id}`. */
export interface TmdbCollection {
  id: number;
  name: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  parts: TmdbCollectionPart[];
}

/** Person item returned by `/search/person`. */
export interface TmdbPersonSearchResult {
  id: number;
  name: string;
  known_for_department: string;
  profile_path: string | null;
  known_for?: TmdbMovieSearchResult[];
}

/** Movie credit entry returned by `/person/{id}/movie_credits`. */
export interface TmdbPersonMovieCredit {
  id: number;
  title: string;
  poster_path: string | null;
  release_date: string;
  vote_average: number;
  character?: string;
  overview?: string;
}

/** Movie credits payload returned by `/person/{id}/movie_credits`. */
export interface TmdbPersonMovieCredits {
  id: number;
  cast: TmdbPersonMovieCredit[];
}

/** Supported query parameters for `/discover/movie`. */
export interface TmdbDiscoverParams {
  page?: number;
  sort_by?: string;
  with_genres?: string;
  without_genres?: string;
  with_keywords?: string;
  without_keywords?: string;
  primary_release_year?: number;
  'primary_release_date.gte'?: string;
  'primary_release_date.lte'?: string;
  'vote_average.gte'?: number;
  'vote_average.lte'?: number;
  'vote_count.gte'?: number;
  'with_runtime.gte'?: number;
  'with_runtime.lte'?: number;
  include_adult?: boolean;
}

/** Configuration options for `createTmdbClient`. */
export interface TmdbClientConfig {
  /** TMDB v3 API key or v4 Read Access Token. */
  apiKey: string;
  /** Preferred response language (default: `'es-MX'`). */
  language?: string;
  /** Optional custom fetch implementation (useful for testing). */
  fetchImpl?: typeof fetch;
}

/** Typed TMDB API client interface. */
export interface TmdbClient {
  searchMovies: (
    query: string,
    page?: number
  ) => Promise<TmdbPaginatedResponse<TmdbMovieSearchResult>>;
  getMovieDetails: (tmdbId: number) => Promise<TmdbMovieDetails>;
  discoverMovies: (
    params?: TmdbDiscoverParams
  ) => Promise<TmdbPaginatedResponse<TmdbMovieSearchResult>>;
  getMovieRecommendations: (
    tmdbId: number,
    page?: number
  ) => Promise<TmdbPaginatedResponse<TmdbMovieSearchResult>>;
  getCollection: (collectionId: number) => Promise<TmdbCollection>;
  searchPeople: (
    query: string,
    page?: number
  ) => Promise<TmdbPaginatedResponse<TmdbPersonSearchResult>>;
  getPersonMovieCredits: (personId: number) => Promise<TmdbPersonMovieCredits>;
}
