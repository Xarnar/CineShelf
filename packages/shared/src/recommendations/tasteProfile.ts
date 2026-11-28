import type { UserMovieWithDetails } from '../types/movie';

/** Summarized taste profile extracted from a user's favorite movies. */
export interface TasteProfile {
  topGenres: { id: number; name: string; score: number }[];
  topDirectors: string[];
  topKeywords: string[];
  favoriteMovies: {
    tmdb_id: number;
    title: string;
    rating: number | null;
    genres: string[];
  }[];
}

const MIN_POSITIVE_RATING = 3.5;
const MAX_TOP_GENRES = 5;
const MAX_TOP_DIRECTORS = 5;
const MAX_TOP_KEYWORDS = 10;
const MAX_FAVORITE_MOVIES = 8;

function getItemWeight(item: UserMovieWithDetails): number | null {
  const hasHighRating =
    item.rating !== null && item.rating >= MIN_POSITIVE_RATING;
  const wantsRewatch = item.rewatch_intent === 'yes';

  if (!hasHighRating && !wantsRewatch) {
    return null;
  }

  const baseWeight =
    item.rating !== null ? Math.max(item.rating, MIN_POSITIVE_RATING) : MIN_POSITIVE_RATING;

  return wantsRewatch ? baseWeight + 0.5 : baseWeight;
}

function roundScore(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatSpanishList(items: string[]): string {
  if (items.length === 0) {
    return '';
  }
  if (items.length === 1) {
    return items[0] ?? '';
  }
  if (items.length === 2) {
    return `${items[0] ?? ''} y ${items[1] ?? ''}`;
  }
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1] ?? ''}`;
}

/**
 * Builds a deterministic taste profile from movies rated >= 3.5 or marked with
 * `rewatch_intent === 'yes'`, weighted by rating.
 */
export function buildTasteProfile(items: UserMovieWithDetails[]): TasteProfile {
  const genreScores = new Map<number, { id: number; name: string; score: number }>();
  const directorScores = new Map<string, number>();
  const keywordScores = new Map<string, number>();
  const weightedFavorites: Array<{
    weight: number;
    rating: number | null;
    tmdb_id: number;
    title: string;
    genres: string[];
  }> = [];

  for (const item of items) {
    const weight = getItemWeight(item);
    if (weight === null) {
      continue;
    }

    const genreNames: string[] = [];
    for (const genre of item.movie.genres ?? []) {
      if (!genre || typeof genre.id !== 'number' || !genre.name) {
        continue;
      }
      genreNames.push(genre.name);
      const existing = genreScores.get(genre.id);
      if (existing) {
        existing.score += weight;
      } else {
        genreScores.set(genre.id, {
          id: genre.id,
          name: genre.name,
          score: weight,
        });
      }
    }

    const director = item.movie.director?.trim();
    if (director) {
      directorScores.set(director, (directorScores.get(director) ?? 0) + weight);
    }

    for (const rawKeyword of item.movie.keywords ?? []) {
      const keyword = rawKeyword.trim();
      if (!keyword) {
        continue;
      }
      keywordScores.set(keyword, (keywordScores.get(keyword) ?? 0) + weight);
    }

    weightedFavorites.push({
      weight,
      rating: item.rating,
      tmdb_id: item.tmdb_id,
      title: item.movie.title,
      genres: genreNames,
    });
  }

  const topGenres = Array.from(genreScores.values())
    .map((entry) => ({
      ...entry,
      score: roundScore(entry.score),
    }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'es'))
    .slice(0, MAX_TOP_GENRES);

  const topDirectors = Array.from(directorScores.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'))
    .slice(0, MAX_TOP_DIRECTORS)
    .map(([director]) => director);

  const topKeywords = Array.from(keywordScores.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'))
    .slice(0, MAX_TOP_KEYWORDS)
    .map(([keyword]) => keyword);

  const favoriteMovies = weightedFavorites
    .sort(
      (a, b) =>
        b.weight - a.weight ||
        (b.rating ?? 0) - (a.rating ?? 0) ||
        a.title.localeCompare(b.title, 'es')
    )
    .slice(0, MAX_FAVORITE_MOVIES)
    .map(({ tmdb_id, title, rating, genres }) => ({
      tmdb_id,
      title,
      rating,
      genres,
    }));

  return {
    topGenres,
    topDirectors,
    topKeywords,
    favoriteMovies,
  };
}

/**
 * Returns the set of TMDB IDs that should be excluded from recommendations:
 * movies already in the user's library (including watched, abandoned, or
 * marked with `rewatch_intent === 'no'`).
 */
export function getExcludedTmdbIds(items: UserMovieWithDetails[]): Set<number> {
  const excluded = new Set<number>();

  for (const item of items) {
    if (
      item.status === 'watched' ||
      item.status === 'abandoned' ||
      item.rewatch_intent === 'no' ||
      typeof item.tmdb_id === 'number'
    ) {
      excluded.add(item.tmdb_id);
    }
  }

  return excluded;
}

/**
 * Builds a deterministic natural-language explanation in Spanish when Gemini
 * is unavailable or fails.
 */
export function buildFallbackExplanation(
  candidateGenres: string[],
  profile: TasteProfile
): string {
  const topGenreNames = new Map(
    profile.topGenres.map((genre) => [genre.name.toLowerCase(), genre.name])
  );

  const matchedGenres: string[] = [];
  for (const genre of candidateGenres) {
    const normalized = genre.trim().toLowerCase();
    const matched = topGenreNames.get(normalized);
    if (matched && !matchedGenres.includes(matched)) {
      matchedGenres.push(matched);
    }
  }

  const anchorMovie = profile.favoriteMovies[0]?.title;

  if (matchedGenres.length > 0) {
    const genreList = formatSpanishList(matchedGenres.slice(0, 2));
    if (anchorMovie) {
      return `Te la recomendamos porque encaja con tu gusto por ${genreList} y películas como ${anchorMovie}.`;
    }
    return `Te la recomendamos porque puntuaste alto películas de ${genreList}.`;
  }

  if (profile.topGenres.length > 0) {
    const profileGenres = formatSpanishList(
      profile.topGenres.slice(0, 2).map((genre) => genre.name)
    );
    if (anchorMovie) {
      return `Sugerencia afín a tu perfil cinéfilo de ${profileGenres}, inspirada en favoritos como ${anchorMovie}.`;
    }
    return `Sugerencia seleccionada según tu afinidad por ${profileGenres}.`;
  }

  return 'Una recomendación destacada para descubrir algo nuevo y sumarlo a tu biblioteca.';
}
