import type { UserMovieWithDetails } from '../types/movie';

/** Summarized taste profile extracted from a user's favorite and disliked movies. */
export interface TasteProfile {
  topGenres: { id: number; name: string; score: number }[];
  topDirectors: string[];
  topActors: string[];
  topKeywords: string[];
  preferredYearRange?: { min: number; max: number } | null;
  dislikedGenres: { id: number; name: string; score: number }[];
  excludedKeywords: string[];
  favoriteMovies: {
    tmdb_id: number;
    title: string;
    rating: number | null;
    genres: string[];
  }[];
}

const MIN_POSITIVE_RATING = 3.5;
const MAX_NEGATIVE_RATING = 2.0;
const MAX_TOP_GENRES = 5;
const MAX_TOP_DIRECTORS = 5;
const MAX_TOP_ACTORS = 8;
const MAX_CAST_MEMBERS_PER_MOVIE = 6;
const MAX_TOP_KEYWORDS = 10;
const MAX_DISLIKED_GENRES = 5;
const MAX_EXCLUDED_KEYWORDS = 10;
const MAX_FAVORITE_MOVIES = 8;

function getPositiveWeight(item: UserMovieWithDetails): number | null {
  const isAbandoned = item.status === 'abandoned';
  const hasLowRating =
    item.rating !== null && item.rating <= MAX_NEGATIVE_RATING;

  if (isAbandoned || hasLowRating) {
    return null;
  }

  const hasHighRating =
    item.rating !== null && item.rating >= MIN_POSITIVE_RATING;
  const wantsRewatch = item.rewatch_intent === 'yes';

  if (!hasHighRating && !wantsRewatch) {
    return null;
  }

  const baseWeight =
    item.rating !== null
      ? Math.max(item.rating, MIN_POSITIVE_RATING)
      : MIN_POSITIVE_RATING;

  return wantsRewatch ? baseWeight + 0.5 : baseWeight;
}

function getNegativeWeight(item: UserMovieWithDetails): number | null {
  const hasLowRating =
    item.rating !== null && item.rating <= MAX_NEGATIVE_RATING;
  const isAbandoned = item.status === 'abandoned';
  const rejectsRewatch = item.rewatch_intent === 'no';

  if (!hasLowRating && !isAbandoned && !rejectsRewatch) {
    return null;
  }

  let weight = 0;
  if (hasLowRating && item.rating !== null) {
    weight += MAX_NEGATIVE_RATING + 1.5 - item.rating;
  }
  if (isAbandoned) {
    weight += 2.0;
  }
  if (rejectsRewatch) {
    weight += 1.0;
  }

  return roundScore(weight);
}

function computePreferredYearRange(
  years: number[]
): { min: number; max: number } | null {
  const validYears = years
    .filter((year) => Number.isInteger(year) && year >= 1888 && year <= 2100)
    .sort((a, b) => a - b);

  if (validYears.length === 0) {
    return null;
  }

  if (validYears.length < 5) {
    return {
      min: validYears[0]!,
      max: validYears[validYears.length - 1]!,
    };
  }

  const q1 = validYears[Math.floor((validYears.length - 1) * 0.25)]!;
  const q3 = validYears[Math.floor((validYears.length - 1) * 0.75)]!;
  const iqr = q3 - q1;
  const margin = Math.max(iqr * 1.5, 10);
  const lowerFence = q1 - margin;
  const upperFence = q3 + margin;

  const inliers = validYears.filter(
    (year) => year >= lowerFence && year <= upperFence
  );
  const rangeSource = inliers.length > 0 ? inliers : validYears;

  return {
    min: rangeSource[0]!,
    max: rangeSource[rangeSource.length - 1]!,
  };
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
 * Builds a deterministic taste profile from positive signals (`rating >= 3.5`
 * or `rewatch_intent === 'yes'`) and negative signals (`rating <= 2.0`,
 * `status === 'abandoned'`, or `rewatch_intent === 'no'`).
 */
export function buildTasteProfile(items: UserMovieWithDetails[]): TasteProfile {
  const genreScores = new Map<number, { id: number; name: string; score: number }>();
  const negativeGenreScores = new Map<
    number,
    { id: number; name: string; score: number }
  >();
  const directorScores = new Map<string, number>();
  const actorScores = new Map<string, { name: string; score: number }>();
  const keywordScores = new Map<string, { name: string; score: number }>();
  const negativeKeywordScores = new Map<string, { name: string; score: number }>();
  const positiveYears: number[] = [];
  const weightedFavorites: Array<{
    weight: number;
    rating: number | null;
    tmdb_id: number;
    title: string;
    genres: string[];
  }> = [];

  for (const item of items) {
    const positiveWeight = getPositiveWeight(item);
    if (positiveWeight !== null) {
      const genreNames: string[] = [];
      for (const genre of item.movie.genres ?? []) {
        if (!genre || typeof genre.id !== 'number' || !genre.name) {
          continue;
        }
        genreNames.push(genre.name);
        const existing = genreScores.get(genre.id);
        if (existing) {
          existing.score += positiveWeight;
        } else {
          genreScores.set(genre.id, {
            id: genre.id,
            name: genre.name,
            score: positiveWeight,
          });
        }
      }

      const director = item.movie.director?.trim();
      if (director) {
        directorScores.set(
          director,
          (directorScores.get(director) ?? 0) + positiveWeight
        );
      }

      const seenActors = new Set<string>();
      const castMembers = (item.movie.cast_members ?? []).slice(
        0,
        MAX_CAST_MEMBERS_PER_MOVIE
      );
      for (let index = 0; index < castMembers.length; index += 1) {
        const rawActor = castMembers[index];
        const actor = typeof rawActor === 'string' ? rawActor.trim() : '';
        if (!actor) {
          continue;
        }
        const normalizedActor = actor.toLowerCase();
        if (seenActors.has(normalizedActor)) {
          continue;
        }
        seenActors.add(normalizedActor);

        const billingFactor = Math.max(0.5, 1 - index * 0.05);
        const actorWeight = positiveWeight * billingFactor;
        const existing = actorScores.get(normalizedActor);
        if (existing) {
          existing.score += actorWeight;
        } else {
          actorScores.set(normalizedActor, { name: actor, score: actorWeight });
        }
      }

      const seenKeywords = new Set<string>();
      for (const rawKeyword of item.movie.keywords ?? []) {
        const keyword = rawKeyword.trim();
        if (!keyword) {
          continue;
        }
        const normalizedKeyword = keyword.toLowerCase();
        if (seenKeywords.has(normalizedKeyword)) {
          continue;
        }
        seenKeywords.add(normalizedKeyword);

        const existing = keywordScores.get(normalizedKeyword);
        if (existing) {
          existing.score += positiveWeight;
        } else {
          keywordScores.set(normalizedKeyword, {
            name: keyword,
            score: positiveWeight,
          });
        }
      }

      if (
        typeof item.movie.release_year === 'number' &&
        Number.isInteger(item.movie.release_year)
      ) {
        positiveYears.push(item.movie.release_year);
      }

      weightedFavorites.push({
        weight: positiveWeight,
        rating: item.rating,
        tmdb_id: item.tmdb_id,
        title: item.movie.title,
        genres: genreNames,
      });
      continue;
    }

    const negativeWeight = getNegativeWeight(item);
    if (negativeWeight !== null) {
      for (const genre of item.movie.genres ?? []) {
        if (!genre || typeof genre.id !== 'number' || !genre.name) {
          continue;
        }
        const existing = negativeGenreScores.get(genre.id);
        if (existing) {
          existing.score += negativeWeight;
        } else {
          negativeGenreScores.set(genre.id, {
            id: genre.id,
            name: genre.name,
            score: negativeWeight,
          });
        }
      }

      const seenNegativeKeywords = new Set<string>();
      for (const rawKeyword of item.movie.keywords ?? []) {
        const keyword = rawKeyword.trim();
        if (!keyword) {
          continue;
        }
        const normalizedKeyword = keyword.toLowerCase();
        if (seenNegativeKeywords.has(normalizedKeyword)) {
          continue;
        }
        seenNegativeKeywords.add(normalizedKeyword);

        const existing = negativeKeywordScores.get(normalizedKeyword);
        if (existing) {
          existing.score += negativeWeight;
        } else {
          negativeKeywordScores.set(normalizedKeyword, {
            name: keyword,
            score: negativeWeight,
          });
        }
      }
    }
  }

  const topGenres = Array.from(genreScores.values())
    .filter((entry) => {
      const negativeScore = negativeGenreScores.get(entry.id)?.score ?? 0;
      return entry.score >= negativeScore;
    })
    .map((entry) => ({
      ...entry,
      score: roundScore(entry.score),
    }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'es'))
    .slice(0, MAX_TOP_GENRES);

  const dislikedGenres = Array.from(negativeGenreScores.values())
    .map((entry) => {
      const positiveScore = genreScores.get(entry.id)?.score ?? 0;
      return {
        id: entry.id,
        name: entry.name,
        score: roundScore(entry.score - positiveScore),
      };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'es'))
    .slice(0, MAX_DISLIKED_GENRES);

  const topDirectors = Array.from(directorScores.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'))
    .slice(0, MAX_TOP_DIRECTORS)
    .map(([director]) => director);

  const topActors = Array.from(actorScores.values())
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'es'))
    .slice(0, MAX_TOP_ACTORS)
    .map((entry) => entry.name);

  const topKeywords = Array.from(keywordScores.entries())
    .filter(([normalized, entry]) => {
      const negativeScore = negativeKeywordScores.get(normalized)?.score ?? 0;
      return entry.score >= negativeScore;
    })
    .sort(
      (a, b) =>
        b[1].score - a[1].score || a[1].name.localeCompare(b[1].name, 'es')
    )
    .slice(0, MAX_TOP_KEYWORDS)
    .map(([, entry]) => entry.name);

  const excludedKeywords = Array.from(negativeKeywordScores.entries())
    .map(([normalized, entry]) => {
      const positiveScore = keywordScores.get(normalized)?.score ?? 0;
      return {
        name: entry.name,
        score: roundScore(entry.score - positiveScore),
      };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'es'))
    .slice(0, MAX_EXCLUDED_KEYWORDS)
    .map((entry) => entry.name);

  const preferredYearRange = computePreferredYearRange(positiveYears);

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
    topActors,
    topKeywords,
    preferredYearRange,
    dislikedGenres,
    excludedKeywords,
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

  const matchedGenreSet = new Set(
    matchedGenres.map((genre) => genre.toLowerCase())
  );
  const matchingAnchorMovie =
    matchedGenreSet.size > 0
      ? profile.favoriteMovies.find((movie) =>
          movie.genres.some((genre) =>
            matchedGenreSet.has(genre.trim().toLowerCase())
          )
        )?.title
      : undefined;
  const anchorMovie = matchingAnchorMovie ?? profile.favoriteMovies[0]?.title;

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
