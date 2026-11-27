import type {
  DownloadStatus,
  MovieStatus,
  UserMovieWithDetails,
} from '../types/movie';

/** Filter criteria for the local random movie picker ("¿Qué veo hoy?"). */
export interface RandomPickerFilters {
  status?: MovieStatus | 'all';
  genre?: string | 'all';
  downloadStatus?: DownloadStatus | 'all';
  maxRuntime?: number | null;
  minRating?: number | null;
}

/** Result returned by `pickRandomMovie`. */
export interface RandomPickResult {
  picked: UserMovieWithDetails | null;
  totalMatching: number;
}

/**
 * Filters a user's library items according to the given picker criteria.
 * All active filters are combined with logical AND.
 */
export function filterMoviesForPicker(
  items: UserMovieWithDetails[],
  filters: RandomPickerFilters
): UserMovieWithDetails[] {
  const normalizedGenre =
    filters.genre && filters.genre !== 'all'
      ? filters.genre.trim().toLowerCase()
      : null;

  return items.filter((item) => {
    if (filters.status && filters.status !== 'all' && item.status !== filters.status) {
      return false;
    }

    if (
      filters.downloadStatus &&
      filters.downloadStatus !== 'all' &&
      item.download_status !== filters.downloadStatus
    ) {
      return false;
    }

    if (normalizedGenre) {
      const hasGenre = (item.movie.genres ?? []).some(
        (genre) => genre.name.trim().toLowerCase() === normalizedGenre
      );
      if (!hasGenre) {
        return false;
      }
    }

    if (filters.maxRuntime != null) {
      if (item.movie.runtime === null || item.movie.runtime > filters.maxRuntime) {
        return false;
      }
    }

    if (filters.minRating != null) {
      if (item.rating === null || item.rating < filters.minRating) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Picks a random movie from the items matching `filters`.
 * If `excludeTmdbIds` filters out all matching candidates while at least one
 * movie matched `filters`, it falls back to picking from all matching items
 * so the picker never gets stuck.
 */
export function pickRandomMovie(
  items: UserMovieWithDetails[],
  filters: RandomPickerFilters,
  excludeTmdbIds?: number[]
): RandomPickResult {
  const matching = filterMoviesForPicker(items, filters);
  const totalMatching = matching.length;

  if (totalMatching === 0) {
    return { picked: null, totalMatching: 0 };
  }

  let candidates = matching;

  if (excludeTmdbIds && excludeTmdbIds.length > 0) {
    const excludedSet = new Set(excludeTmdbIds);
    const nonExcluded = matching.filter((item) => !excludedSet.has(item.tmdb_id));
    if (nonExcluded.length > 0) {
      candidates = nonExcluded;
    }
  }

  const randomIndex = Math.floor(Math.random() * candidates.length);
  const picked = candidates[randomIndex] ?? null;

  return { picked, totalMatching };
}

/**
 * Extracts unique genre names from the provided library items,
 * sorted alphabetically.
 */
export function extractAvailableGenres(items: UserMovieWithDetails[]): string[] {
  const genreSet = new Set<string>();

  for (const item of items) {
    for (const genre of item.movie.genres ?? []) {
      const name = genre.name.trim();
      if (name.length > 0) {
        genreSet.add(name);
      }
    }
  }

  return Array.from(genreSet).sort((a, b) => a.localeCompare(b, 'es'));
}
