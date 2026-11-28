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
  }
): UserMovieWithDetails {
  const {
    tmdb_id,
    title = `Movie ${tmdb_id}`,
    genres = [{ id: 18, name: 'Drama' }],
    director = 'Director Test',
    keywords = [],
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
      release_year: 2022,
      runtime: 120,
      genres,
      keywords,
      director,
      vote_average: 7.8,
      updated_at: '2026-01-01T00:00:00Z',
    },
  };
}

describe('buildTasteProfile', () => {
  it('returns an empty profile when there are no positive movies', () => {
    const items = [
      createMockItem({ tmdb_id: 1, rating: 2.5, rewatch_intent: 'no' }),
      createMockItem({ tmdb_id: 2, status: 'pending', rating: null }),
    ];

    const profile = buildTasteProfile(items);

    assert.deepEqual(profile, {
      topGenres: [],
      topDirectors: [],
      topKeywords: [],
      favoriteMovies: [],
    });
  });

  it('weights genres, directors, keywords, and favorites from positive movies', () => {
    const items = [
      createMockItem({
        tmdb_id: 10,
        title: 'Hereditary',
        rating: 5.0,
        rewatch_intent: 'yes',
        director: 'Ari Aster',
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
        genres: [{ id: 27, name: 'Terror' }],
        keywords: ['cult', 'folk horror'],
      }),
      createMockItem({
        tmdb_id: 12,
        title: 'The Thing',
        rating: null,
        rewatch_intent: 'yes',
        director: 'John Carpenter',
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
        genres: [{ id: 35, name: 'Comedia' }],
        keywords: ['slapstick'],
      }),
    ];

    const profile = buildTasteProfile(items);

    assert.equal(profile.topGenres[0]?.name, 'Terror');
    assert.equal(profile.topGenres[0]?.score, 13.5);
    assert.equal(profile.topDirectors[0], 'Ari Aster');
    assert.equal(profile.topKeywords[0], 'cult');
    assert.equal(profile.favoriteMovies.length, 3);
    assert.equal(profile.favoriteMovies[0]?.title, 'Hereditary');
    assert.ok(!profile.topDirectors.includes('Otro Director'));
    assert.ok(!profile.topGenres.some((g) => g.name === 'Comedia'));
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

    assert.deepEqual(Array.from(excluded).sort((a, b) => a - b), [100, 101, 102, 103]);
  });
});

describe('buildFallbackExplanation', () => {
  it('mentions matching genres and favorite movie when available', () => {
    const profile: TasteProfile = {
      topGenres: [
        { id: 27, name: 'Terror', score: 9.5 },
        { id: 53, name: 'Suspense', score: 4.5 },
      ],
      topDirectors: ['Ari Aster'],
      topKeywords: ['cult'],
      favoriteMovies: [
        { tmdb_id: 10, title: 'Hereditary', rating: 5, genres: ['Terror'] },
      ],
    };

    const explanation = buildFallbackExplanation(['Terror', 'Drama'], profile);
    assert.match(explanation, /Terror/);
    assert.match(explanation, /Hereditary/);
  });

  it('falls back to profile genres when candidate genres do not overlap', () => {
    const profile: TasteProfile = {
      topGenres: [{ id: 878, name: 'Ciencia ficción', score: 8 }],
      topDirectors: [],
      topKeywords: [],
      favoriteMovies: [],
    };

    const explanation = buildFallbackExplanation(['Comedia'], profile);
    assert.match(explanation, /Ciencia ficción/);
  });

  it('returns a generic Spanish recommendation when profile is empty', () => {
    const emptyProfile: TasteProfile = {
      topGenres: [],
      topDirectors: [],
      topKeywords: [],
      favoriteMovies: [],
    };

    const explanation = buildFallbackExplanation(['Drama'], emptyProfile);
    assert.ok(explanation.length > 10);
  });
});
