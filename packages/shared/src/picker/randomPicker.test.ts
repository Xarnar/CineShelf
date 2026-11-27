import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { UserMovieWithDetails } from '../types/movie.ts';
import {
  extractAvailableGenres,
  filterMoviesForPicker,
  pickRandomMovie,
} from './randomPicker.ts';

function createMockItem(
  overrides: Partial<UserMovieWithDetails> & {
    tmdb_id: number;
    title?: string;
    runtime?: number | null;
    genres?: Array<{ id: number; name: string }>;
  }
): UserMovieWithDetails {
  const {
    tmdb_id,
    title = `Movie ${tmdb_id}`,
    runtime = 110,
    genres = [{ id: 18, name: 'Drama' }],
    ...userMovieOverrides
  } = overrides;

  return {
    id: `um-${tmdb_id}`,
    user_id: 'user-1',
    tmdb_id,
    status: 'pending',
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
      release_year: 2020,
      runtime,
      genres,
      keywords: [],
      director: 'Director Test',
      vote_average: 7.5,
      updated_at: '2026-01-01T00:00:00Z',
    },
  };
}

const SAMPLE_ITEMS: UserMovieWithDetails[] = [
  createMockItem({
    tmdb_id: 1,
    title: 'Corto Pendiente',
    status: 'pending',
    download_status: 'downloaded',
    runtime: 85,
    rating: null,
    genres: [
      { id: 35, name: 'Comedia' },
      { id: 18, name: 'Drama' },
    ],
  }),
  createMockItem({
    tmdb_id: 2,
    title: 'Thriller Largo',
    status: 'pending',
    download_status: 'to_download',
    runtime: 145,
    rating: null,
    genres: [{ id: 53, name: 'Suspense' }],
  }),
  createMockItem({
    tmdb_id: 3,
    title: 'Favorita Vista',
    status: 'watched',
    download_status: 'downloaded',
    runtime: 118,
    rating: 4.5,
    genres: [
      { id: 878, name: 'Ciencia ficción' },
      { id: 28, name: 'Acción' },
    ],
  }),
  createMockItem({
    tmdb_id: 4,
    title: 'Regular Vista',
    status: 'watched',
    download_status: 'not_requested',
    runtime: 95,
    rating: 2.5,
    genres: [{ id: 18, name: 'Drama' }],
  }),
  createMockItem({
    tmdb_id: 5,
    title: 'Abandonada Sin Duración',
    status: 'abandoned',
    download_status: 'downloading',
    runtime: null,
    rating: 1.5,
    genres: [{ id: 27, name: 'Terror' }],
  }),
];

describe('filterMoviesForPicker', () => {
  it('filters by status', () => {
    const pending = filterMoviesForPicker(SAMPLE_ITEMS, { status: 'pending' });
    assert.deepEqual(
      pending.map((item) => item.tmdb_id),
      [1, 2]
    );

    const all = filterMoviesForPicker(SAMPLE_ITEMS, { status: 'all' });
    assert.equal(all.length, SAMPLE_ITEMS.length);
  });

  it('filters by genre', () => {
    const dramas = filterMoviesForPicker(SAMPLE_ITEMS, { genre: 'Drama' });
    assert.deepEqual(
      dramas.map((item) => item.tmdb_id),
      [1, 4]
    );
  });

  it('filters by downloadStatus', () => {
    const downloaded = filterMoviesForPicker(SAMPLE_ITEMS, {
      downloadStatus: 'downloaded',
    });
    assert.deepEqual(
      downloaded.map((item) => item.tmdb_id),
      [1, 3]
    );
  });

  it('filters by maxRuntime and excludes null runtimes', () => {
    const under120 = filterMoviesForPicker(SAMPLE_ITEMS, { maxRuntime: 120 });
    assert.deepEqual(
      under120.map((item) => item.tmdb_id),
      [1, 3, 4]
    );
  });

  it('filters by minRating and excludes unrated movies', () => {
    const highRated = filterMoviesForPicker(SAMPLE_ITEMS, { minRating: 4 });
    assert.deepEqual(
      highRated.map((item) => item.tmdb_id),
      [3]
    );
  });

  it('combines multiple filters together', () => {
    const result = filterMoviesForPicker(SAMPLE_ITEMS, {
      status: 'pending',
      downloadStatus: 'downloaded',
      genre: 'Comedia',
      maxRuntime: 90,
    });
    assert.deepEqual(
      result.map((item) => item.tmdb_id),
      [1]
    );
  });
});

describe('pickRandomMovie', () => {
  it('returns null when no movies match filters', () => {
    const result = pickRandomMovie(SAMPLE_ITEMS, {
      status: 'pending',
      minRating: 4,
    });
    assert.equal(result.picked, null);
    assert.equal(result.totalMatching, 0);
  });

  it('avoids excluded tmdb_ids when other candidates exist', () => {
    for (let i = 0; i < 15; i += 1) {
      const result = pickRandomMovie(SAMPLE_ITEMS, { status: 'pending' }, [1]);
      assert.equal(result.totalMatching, 2);
      assert.equal(result.picked?.tmdb_id, 2);
    }
  });

  it('falls back to all matching items when excludeTmdbIds removes every candidate', () => {
    const result = pickRandomMovie(SAMPLE_ITEMS, { status: 'pending' }, [1, 2]);
    assert.equal(result.totalMatching, 2);
    assert.ok(result.picked !== null);
    assert.ok(result.picked.tmdb_id === 1 || result.picked.tmdb_id === 2);
  });
});

describe('extractAvailableGenres', () => {
  it('returns unique genres sorted alphabetically', () => {
    const genres = extractAvailableGenres(SAMPLE_ITEMS);
    assert.deepEqual(genres, [
      'Acción',
      'Ciencia ficción',
      'Comedia',
      'Drama',
      'Suspense',
      'Terror',
    ]);
  });
});
