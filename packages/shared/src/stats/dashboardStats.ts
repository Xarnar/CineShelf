import type { UserMovieWithDetails } from '../types/movie';

/** Genre count summary for the user's watched library. */
export interface GenreCountStat {
  name: string;
  count: number;
}

/** Genre average rating summary for the user's rated movies. */
export interface GenreRatingStat {
  name: string;
  averageRating: number;
  count: number;
}

/** Aggregated personal dashboard metrics computed from cached library items. */
export interface DashboardStats {
  totalMovies: number;
  pendingCount: number;
  watchedCount: number;
  abandonedCount: number;
  toDownloadCount: number;
  downloadingCount: number;
  downloadedCount: number;
  recentlyWatched: UserMovieWithDetails[];
  mostWatchedGenre: GenreCountStat | null;
  topRatedGenre: GenreRatingStat | null;
  featuredPending: UserMovieWithDetails | null;
}

function parseTimestamp(value: string | null | undefined): number {
  if (!value) {
    return 0;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function getUniqueGenreNames(item: UserMovieWithDetails): string[] {
  const seen = new Set<string>();
  for (const genre of item.movie.genres ?? []) {
    const name = genre.name.trim();
    if (name.length > 0) {
      seen.add(name);
    }
  }
  return Array.from(seen);
}

/**
 * Computes personal dashboard statistics from a user's library items.
 */
export function computeDashboardStats(
  items: UserMovieWithDetails[]
): DashboardStats {
  let pendingCount = 0;
  let watchedCount = 0;
  let abandonedCount = 0;
  let toDownloadCount = 0;
  let downloadingCount = 0;
  let downloadedCount = 0;

  const watchedItems: UserMovieWithDetails[] = [];
  const pendingItems: UserMovieWithDetails[] = [];
  const watchedGenreCounts = new Map<string, number>();
  const genreRatingTotals = new Map<string, { sum: number; count: number }>();

  for (const item of items) {
    if (item.status === 'pending') {
      pendingCount += 1;
      pendingItems.push(item);
    } else if (item.status === 'watched') {
      watchedCount += 1;
      watchedItems.push(item);
      for (const genreName of getUniqueGenreNames(item)) {
        watchedGenreCounts.set(
          genreName,
          (watchedGenreCounts.get(genreName) ?? 0) + 1
        );
      }
    } else if (item.status === 'abandoned') {
      abandonedCount += 1;
    }

    if (item.download_status === 'to_download') {
      toDownloadCount += 1;
    } else if (item.download_status === 'downloading') {
      downloadingCount += 1;
    } else if (item.download_status === 'downloaded') {
      downloadedCount += 1;
    }

    if (item.rating !== null && Number.isFinite(item.rating)) {
      for (const genreName of getUniqueGenreNames(item)) {
        const current = genreRatingTotals.get(genreName) ?? { sum: 0, count: 0 };
        current.sum += item.rating;
        current.count += 1;
        genreRatingTotals.set(genreName, current);
      }
    }
  }

  const recentlyWatched = [...watchedItems]
    .sort((a, b) => {
      const watchedDiff =
        parseTimestamp(b.watched_at) - parseTimestamp(a.watched_at);
      if (watchedDiff !== 0) {
        return watchedDiff;
      }
      return parseTimestamp(b.updated_at) - parseTimestamp(a.updated_at);
    })
    .slice(0, 5);

  let mostWatchedGenre: GenreCountStat | null = null;
  for (const [name, count] of watchedGenreCounts.entries()) {
    if (
      !mostWatchedGenre ||
      count > mostWatchedGenre.count ||
      (count === mostWatchedGenre.count &&
        name.localeCompare(mostWatchedGenre.name, 'es') < 0)
    ) {
      mostWatchedGenre = { name, count };
    }
  }

  let topRatedGenre: GenreRatingStat | null = null;
  for (const [name, { sum, count }] of genreRatingTotals.entries()) {
    const averageRating = Math.round((sum / count) * 100) / 100;
    if (
      !topRatedGenre ||
      averageRating > topRatedGenre.averageRating ||
      (averageRating === topRatedGenre.averageRating &&
        (count > topRatedGenre.count ||
          (count === topRatedGenre.count &&
            name.localeCompare(topRatedGenre.name, 'es') < 0)))
    ) {
      topRatedGenre = { name, averageRating, count };
    }
  }

  let featuredPending: UserMovieWithDetails | null = null;
  for (const item of pendingItems) {
    if (!featuredPending) {
      featuredPending = item;
      continue;
    }
    const candidateScore = item.movie.vote_average ?? -1;
    const currentScore = featuredPending.movie.vote_average ?? -1;
    if (
      candidateScore > currentScore ||
      (candidateScore === currentScore &&
        parseTimestamp(item.updated_at) >
          parseTimestamp(featuredPending.updated_at))
    ) {
      featuredPending = item;
    }
  }

  return {
    totalMovies: items.length,
    pendingCount,
    watchedCount,
    abandonedCount,
    toDownloadCount,
    downloadingCount,
    downloadedCount,
    recentlyWatched,
    mostWatchedGenre,
    topRatedGenre,
    featuredPending,
  };
}
