import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { UserMovieWithDetails } from '../types/movie.ts';
import {
  buildFallbackExplanation,
  buildTasteProfile,
  getExcludedTmdbIds,
  type TasteProfile,
} from './tasteProfile.ts';

function createMockItem(
  overrides: Partial<UserMovieWithDetails> & {
    tmdb_id: number;
    title?: string;
    genres?: Array<{ id: number; name: string }>;
    director?: string | null;
    keywords?: string[];
    cast_members?: string[] | null;
    release_year?: number | null;
  }
): UserMovieWithDetails {
  const {
    tmdb_id,
    title = `Movie ${tmdb_id}`,
    genres = [{ id: 18, name: 'Drama' }],
    director = 'Director Test',
    keywords = [],
    cast_members = null,
    release_year = 2022,
    ...userMovieOverrides
  } = overrides;

  return {
    id: `um-${tmdb_id}`,
    user_id: 'user-1',
    tmdb_id,
    status: 'watched',
    rating: null,
    rewatch_intent: null,
    download_status: 'not_requested',
    notes: null,
    watched_at: null,
    rewatch_count: 0,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...userMovieOverrides,
    movie: {
      tmdb_id,
      title,
      original_title: title,
      overview: 'Sinopsis de prueba',
      poster_path: '/poster.jpg',
      backdrop_path: null,
      release_year,
      runtime: 120,
      genres,
      keywords,
      director,
      cast_members,
      vote_average: 7.8,
      updated_at: '2026-01-01T00:00:00Z',
    },
  };
}

describe('buildTasteProfile', () => {
  it('returns an empty profile when there are no positive or negative signals', () => {
    const items = [
      createMockItem({ tmdb_id: 1, rating: 3.0, rewatch_intent: 'neutral' }),
      createMockItem({ tmdb_id: 2, status: 'pending', rating: null }),
    ];

    const profile = buildTasteProfile(items);

    assert.deepEqual(profile, {
      topGenres: [],
      topDirectors: [],
      topActors: [],
      topKeywords: [],
      preferredYearRange: null,
      dislikedGenres: [],
      excludedKeywords: [],
      favoriteMovies: [],
    });
  });

  it('weights genres, directors, actors, keywords, year range, and negatives accurately', () => {
    const items = [
      createMockItem({
        tmdb_id: 10,
        title: 'Hereditary',
        rating: 5.0,
        rewatch_intent: 'yes',
        director: 'Ari Aster',
        release_year: 2018,
        cast_members: ['Toni Collette', 'Alex Wolff', 'Milly Shapiro'],
        genres: [
          { id: 27, name: 'Terror' },
          { id: 9648, name: 'Misterio' },
        ],
        keywords: ['grief', 'cult', 'family trauma'],
      }),
      createMockItem({
        tmdb_id: 11,
        title: 'Midsommar',
        rating: 4.0,
        rewatch_intent: 'neutral',
        director: 'Ari Aster',
        release_year: 2019,
        cast_members: ['Florence Pugh', 'Alex Wolff', 'Jack Reynor'],
        genres: [{ id: 27, name: 'Terror' }],
        keywords: ['cult', 'folk horror'],
      }),
      createMockItem({
        tmdb_id: 12,
        title: 'The Thing',
        rating: null,
        rewatch_intent: 'yes',
        director: 'John Carpenter',
        release_year: 1982,
        cast_members: ['Kurt Russell', 'Keith David'],
        genres: [
          { id: 27, name: 'Terror' },
          { id: 878, name: 'Ciencia ficción' },
        ],
        keywords: ['isolation'],
      }),
      createMockItem({
        tmdb_id: 13,
        title: 'Película Regular',
        rating: 3.0,
        rewatch_intent: 'no',
        director: 'Otro Director',
        release_year: 2005,
        cast_members: ['Actor Rechazado'],
        genres: [{ id: 35, name: 'Comedia' }],
        keywords: ['slapstick'],
      }),
    ];

    const profile = buildTasteProfile(items);

    assert.equal(profile.topGenres[0]?.name, 'Terror');
    assert.equal(profile.topGenres[0]?.score, 13.5);
    assert.equal(profile.topDirectors[0], 'Ari Aster');
    assert.equal(profile.topActors[0], 'Alex Wolff');
    assert.ok(profile.topActors.includes('Toni Collette'));
    assert.ok(!profile.topActors.includes('Actor Rechazado'));
    assert.equal(profile.topKeywords[0], 'cult');
    assert.deepEqual(profile.preferredYearRange, { min: 1982, max: 2019 });
    assert.equal(profile.favoriteMovies.length, 3);
    assert.equal(profile.favoriteMovies[0]?.title, 'Hereditary');
    assert.ok(!profile.topDirectors.includes('Otro Director'));
    assert.ok(!profile.topGenres.some((g) => g.name === 'Comedia'));
    assert.deepEqual(profile.dislikedGenres, [
      { id: 35, name: 'Comedia', score: 1 },
    ]);
    assert.deepEqual(profile.excludedKeywords, ['slapstick']);
  });

  it('extracts negative signals from low ratings, abandoned movies, and rewatch no without contradicting favorites', () => {
    const items = [
      createMockItem({
        tmdb_id: 20,
        title: 'Heavy Masterpiece',
        rating: 4.5,
        rewatch_intent: 'no',
        genres: [{ id: 18, name: 'Drama' }],
        keywords: ['slow burn'],
      }),
      createMockItem({
        tmdb_id: 21,
        title: 'Great Drama',
        rating: 5.0,
        rewatch_intent: 'yes',
        genres: [{ id: 18, name: 'Drama' }],
        keywords: ['character study'],
      }),
      createMockItem({
        tmdb_id: 22,
        title: 'Bad RomCom',
        rating: 1.5,
        rewatch_intent: 'no',
        genres: [
          { id: 10749, name: 'Romance' },
          { id: 18, name: 'Drama' },
        ],
        keywords: ['love triangle', 'slow burn'],
      }),
      createMockItem({
        tmdb_id: 23,
        title: 'Abandoned Musical',
        status: 'abandoned',
        rating: null,
        genres: [{ id: 10402, name: 'Música' }],
        keywords: ['jukebox musical'],
      }),
    ];

    const profile = buildTasteProfile(items);

    // High-rated movie with rewatch_intent='no' stays positive.
    assert.ok(
      profile.favoriteMovies.some((movie) => movie.title === 'Heavy Masterpiece')
    );

    // Drama has much higher positive weight than negative weight, so it stays in topGenres only.
    assert.ok(profile.topGenres.some((g) => g.id === 18));
    assert.ok(!profile.dislikedGenres.some((g) => g.id === 18));

    // Romance (low rating + no rewatch = 3.0) and Música (abandoned = 2.0) appear in dislikedGenres.
    assert.deepEqual(profile.dislikedGenres, [
      { id: 10749, name: 'Romance', score: 3 },
      { id: 10402, name: 'Música', score: 2 },
    ]);

    // 'slow burn' was liked strongly (4.5) vs disliked (3.0), so it is not excluded.
    assert.ok(profile.topKeywords.includes('slow burn'));
    assert.ok(!profile.excludedKeywords.includes('slow burn'));
    assert.deepEqual(profile.excludedKeywords, [
      'love triangle',
      'jukebox musical',
    ]);
  });

  it('trims isolated classic outliers when computing preferredYearRange for 5+ favorites', () => {
    const items = [
      createMockItem({ tmdb_id: 30, rating: 4.5, release_year: 1954 }),
      createMockItem({ tmdb_id: 31, rating: 4.5, release_year: 2015 }),
      createMockItem({ tmdb_id: 32, rating: 4.5, release_year: 2018 }),
      createMockItem({ tmdb_id: 33, rating: 4.5, release_year: 2020 }),
      createMockItem({ tmdb_id: 34, rating: 4.5, release_year: 2023 }),
    ];

    const profile = buildTasteProfile(items);

    assert.deepEqual(profile.preferredYearRange, { min: 2015, max: 2023 });
  });

  it('keeps genres and keywords disjoint when negative signals outweigh a lukewarm positive', () => {
    const items = [
      createMockItem({
        tmdb_id: 40,
        rating: 3.5,
        genres: [{ id: 35, name: 'Comedia' }],
        keywords: ['parody'],
      }),
      createMockItem({
        tmdb_id: 41,
        status: 'abandoned',
        rating: 1.0,
        rewatch_intent: 'no',
        genres: [{ id: 35, name: 'Comedia' }],
        keywords: ['parody'],
      }),
    ];

    const profile = buildTasteProfile(items);

    assert.ok(!profile.topGenres.some((g) => g.id === 35));
    assert.equal(profile.dislikedGenres[0]?.id, 35);
    assert.equal(profile.dislikedGenres[0]?.score, 2);
    assert.ok(!profile.topKeywords.includes('parody'));
    assert.deepEqual(profile.excludedKeywords, ['parody']);
  });
});

describe('getExcludedTmdbIds', () => {
  it('excludes watched, abandoned, no-rewatch, and all library movies', () => {
    const items = [
      createMockItem({ tmdb_id: 100, status: 'watched' }),
      createMockItem({ tmdb_id: 101, status: 'abandoned' }),
      createMockItem({ tmdb_id: 102, status: 'pending', rewatch_intent: 'no' }),
      createMockItem({ tmdb_id: 103, status: 'pending', rewatch_intent: null }),
    ];

    const excluded = getExcludedTmdbIds(items);

    assert.deepEqual(
      Array.from(excluded).sort((a, b) => a - b),
      [100, 101, 102, 103]
    );
  });
});

describe('buildFallbackExplanation', () => {
  it('mentions matching genres and a genre-matching favorite movie when available', () => {
    const profile: TasteProfile = {
      topGenres: [
        { id: 27, name: 'Terror', score: 9.5 },
        { id: 878, name: 'Ciencia ficción', score: 6.0 },
      ],
      topDirectors: ['Ari Aster'],
      topActors: ['Toni Collette'],
      topKeywords: ['cult'],
      preferredYearRange: { min: 2014, max: 2022 },
      dislikedGenres: [],
      excludedKeywords: [],
      favoriteMovies: [
        { tmdb_id: 10, title: 'Hereditary', rating: 5, genres: ['Terror'] },
        { tmdb_id: 11, title: 'Dune', rating: 4.5, genres: ['Ciencia ficción'] },
      ],
    };

    const horrorExplanation = buildFallbackExplanation(['Terror', 'Drama'], profile);
    assert.match(horrorExplanation, /Terror/);
    assert.match(horrorExplanation, /Hereditary/);

    const sciFiExplanation = buildFallbackExplanation(['Ciencia ficción'], profile);
    assert.match(sciFiExplanation, /Ciencia ficción/);
    assert.match(sciFiExplanation, /Dune/);
  });

  it('falls back to profile genres when candidate genres do not overlap', () => {
    const profile: TasteProfile = {
      topGenres: [{ id: 878, name: 'Ciencia ficción', score: 8 }],
      topDirectors: [],
      topActors: [],
      topKeywords: [],
      preferredYearRange: null,
      dislikedGenres: [],
      excludedKeywords: [],
      favoriteMovies: [],
    };

    const explanation = buildFallbackExplanation(['Comedia'], profile);
    assert.match(explanation, /Ciencia ficción/);
  });

  it('returns a generic Spanish recommendation when profile is empty', () => {
    const emptyProfile: TasteProfile = {
      topGenres: [],
      topDirectors: [],
      topActors: [],
      topKeywords: [],
      preferredYearRange: null,
      dislikedGenres: [],
      excludedKeywords: [],
      favoriteMovies: [],
    };

    const explanation = buildFallbackExplanation(['Drama'], emptyProfile);
    assert.ok(explanation.length > 10);
  });
});
