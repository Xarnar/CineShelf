import type { UserMovieWithDetails } from '../types/movie';

/** Suggested or AI-generated movie list derived from the user's library. */
export interface SuggestedList {
  key: string;
  name: string;
  description: string;
  icon: string;
  userMovieIds: string[];
  movieTitles: string[];
  source: 'heuristic' | 'gemini';
}

const MIN_SUGGESTION_ITEMS = 2;

function toSuggestedList(
  key: string,
  name: string,
  description: string,
  icon: string,
  matchedItems: UserMovieWithDetails[]
): SuggestedList | null {
  if (matchedItems.length < MIN_SUGGESTION_ITEMS) {
    return null;
  }

  return {
    key,
    name,
    description,
    icon,
    userMovieIds: matchedItems.map((item) => item.id),
    movieTitles: matchedItems.map((item) => item.movie.title),
    source: 'heuristic',
  };
}

/**
 * Builds deterministic heuristic list suggestions from the user's library.
 * Only returns suggestions containing at least 2 movies.
 */
export function buildSuggestedLists(
  items: UserMovieWithDetails[]
): SuggestedList[] {
  const suggestions: SuggestedList[] = [];

  const pendingItems = items.filter((item) => item.status === 'pending');
  const watchedItems = items.filter((item) => item.status === 'watched');

  // 1. Noche rápida (< 100 min)
  const quickWatch = pendingItems.filter(
    (item) =>
      item.movie.runtime != null &&
      item.movie.runtime > 0 &&
      item.movie.runtime <= 100
  );
  const quickSuggestion = toSuggestedList(
    'quick-watch',
    'Noche rápida (< 100 min)',
    'Películas pendientes de hasta 100 minutos para ver sin trasnochar.',
    '⏱️',
    quickWatch
  );
  if (quickSuggestion) {
    suggestions.push(quickSuggestion);
  }

  // 2. Joyas para volver a ver
  const rewatchGems = watchedItems.filter(
    (item) =>
      (item.rating != null && item.rating >= 4.5) ||
      item.rewatch_intent === 'yes'
  );
  const rewatchSuggestion = toSuggestedList(
    'rewatch-gems',
    'Joyas para volver a ver',
    'Tus favoritas mejor puntuadas o marcadas con ganas de repetir.',
    '⭐',
    rewatchGems
  );
  if (rewatchSuggestion) {
    suggestions.push(rewatchSuggestion);
  }

  // 3. Listas para ver (Descargadas)
  const downloadedPending = pendingItems.filter(
    (item) => item.download_status === 'downloaded'
  );
  const downloadedSuggestion = toSuggestedList(
    'downloaded-pending',
    'Listas para ver (Descargadas)',
    'Películas pendientes que ya tienes descargadas y listas para reproducir.',
    '📥',
    downloadedPending
  );
  if (downloadedSuggestion) {
    suggestions.push(downloadedSuggestion);
  }

  // 4. Top 2 géneros con más pendientes
  const genreBuckets = new Map<
    number,
    { id: number; name: string; items: UserMovieWithDetails[] }
  >();

  for (const item of pendingItems) {
    const seenGenres = new Set<number>();
    for (const genre of item.movie.genres ?? []) {
      if (!genre || typeof genre.id !== 'number' || !genre.name) {
        continue;
      }
      if (seenGenres.has(genre.id)) {
        continue;
      }
      seenGenres.add(genre.id);

      const existing = genreBuckets.get(genre.id);
      if (existing) {
        existing.items.push(item);
      } else {
        genreBuckets.set(genre.id, {
          id: genre.id,
          name: genre.name,
          items: [item],
        });
      }
    }
  }

  const topGenres = Array.from(genreBuckets.values())
    .filter((bucket) => bucket.items.length >= MIN_SUGGESTION_ITEMS)
    .sort((a, b) => {
      if (b.items.length !== a.items.length) {
        return b.items.length - a.items.length;
      }
      return a.name.localeCompare(b.name, 'es');
    })
    .slice(0, 2);

  for (const genre of topGenres) {
    const genreSuggestion = toSuggestedList(
      `genre-pending-${genre.id}`,
      `Pendientes de ${genre.name}`,
      `Tu selección de películas de ${genre.name.toLowerCase()} por ver.`,
      '🎬',
      genre.items
    );
    if (genreSuggestion) {
      suggestions.push(genreSuggestion);
    }
  }

  // 5. Sagas por empezar
  const collectionBuckets = new Map<number, UserMovieWithDetails[]>();
  for (const item of pendingItems) {
    const collectionId = item.movie.collection_id;
    if (collectionId == null) {
      continue;
    }
    const bucket = collectionBuckets.get(collectionId);
    if (bucket) {
      bucket.push(item);
    } else {
      collectionBuckets.set(collectionId, [item]);
    }
  }

  const sagaItems: UserMovieWithDetails[] = [];
  for (const bucket of collectionBuckets.values()) {
    if (bucket.length >= MIN_SUGGESTION_ITEMS) {
      const sortedBucket = [...bucket].sort((a, b) => {
        const yearA = a.movie.release_year ?? Number.MAX_SAFE_INTEGER;
        const yearB = b.movie.release_year ?? Number.MAX_SAFE_INTEGER;
        return yearA - yearB;
      });
      sagaItems.push(...sortedBucket);
    }
  }

  const sagaSuggestion = toSuggestedList(
    'sagas-to-start',
    'Sagas por empezar',
    'Películas pendientes que forman parte de colecciones con varias entregas.',
    '🎞️',
    sagaItems
  );
  if (sagaSuggestion) {
    suggestions.push(sagaSuggestion);
  }

  return suggestions;
}
