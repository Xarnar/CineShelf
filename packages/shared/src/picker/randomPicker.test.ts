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
    collection_id?: number | null;
    release_date?: string | null;
    release_year?: number | null;
  }
): UserMovieWithDetails {
  const {
    tmdb_id,
    title = `Movie ${tmdb_id}`,
    runtime = 110,
    genres = [{ id: 18, name: 'Drama' }],
    collection_id = null,
    release_date = null,
    release_year = 2020,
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
      release_year,
      release_date,
      runtime,
      genres,
      keywords: [],
      director: 'Director Test',
      collection_id,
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

  it('respects saga order by default and excludes sequels when first part is pending', () => {
    const sagaItems: UserMovieWithDetails[] = [
      createMockItem({
        tmdb_id: 102,
        title: 'Saga Parte 2',
        status: 'pending',
        collection_id: 500,
        release_date: '2003-05-15',
        release_year: 2003,
      }),
      createMockItem({
        tmdb_id: 101,
        title: 'Saga Parte 1',
        status: 'pending',
        collection_id: 500,
        release_date: '2001-05-15',
        release_year: 2001,
      }),
      createMockItem({
        tmdb_id: 103,
        title: 'Saga Parte 3',
        status: 'pending',
        collection_id: 500,
        release_date: null,
        release_year: 2005,
      }),
      createMockItem({
        tmdb_id: 200,
        title: 'Película Independiente',
        status: 'pending',
        collection_id: null,
      }),
    ];

    const defaultResult = filterMoviesForPicker(sagaItems, { status: 'pending' });
    assert.deepEqual(
      defaultResult.map((item) => item.tmdb_id),
      [101, 200]
    );

    const explicitTrueResult = filterMoviesForPicker(sagaItems, {
      status: 'pending',
      respectSagaOrder: true,
    });
    assert.deepEqual(
      explicitTrueResult.map((item) => item.tmdb_id),
      [101, 200]
    );
  });

  it('allows sequel when earlier saga part is watched or abandoned', () => {
    const watchedFirstItems: UserMovieWithDetails[] = [
      createMockItem({
        tmdb_id: 101,
        title: 'Saga Parte 1',
        status: 'watched',
        collection_id: 500,
        release_date: '2001-05-15',
      }),
      createMockItem({
        tmdb_id: 102,
        title: 'Saga Parte 2',
        status: 'pending',
        collection_id: 500,
        release_date: '2003-05-15',
      }),
      createMockItem({
        tmdb_id: 103,
        title: 'Saga Parte 3',
        status: 'pending',
        collection_id: 500,
        release_date: '2005-05-15',
      }),
    ];

    const afterWatched = filterMoviesForPicker(watchedFirstItems, {
      status: 'pending',
      respectSagaOrder: true,
    });
    assert.deepEqual(
      afterWatched.map((item) => item.tmdb_id),
      [102]
    );

    const abandonedFirstItems: UserMovieWithDetails[] = [
      createMockItem({
        tmdb_id: 101,
        title: 'Saga Parte 1',
        status: 'abandoned',
        collection_id: 500,
        release_date: '2001-05-15',
      }),
      createMockItem({
        tmdb_id: 102,
        title: 'Saga Parte 2',
        status: 'pending',
        collection_id: 500,
        release_date: '2003-05-15',
      }),
    ];

    const afterAbandoned = filterMoviesForPicker(abandonedFirstItems, {
      status: 'pending',
      respectSagaOrder: true,
    });
    assert.deepEqual(
      afterAbandoned.map((item) => item.tmdb_id),
      [102]
    );
  });

  it('includes all saga parts when respectSagaOrder is false', () => {
    const sagaItems: UserMovieWithDetails[] = [
      createMockItem({
        tmdb_id: 101,
        title: 'Saga Parte 1',
        status: 'pending',
        collection_id: 500,
        release_date: '2001-05-15',
      }),
      createMockItem({
        tmdb_id: 102,
        title: 'Saga Parte 2',
        status: 'pending',
        collection_id: 500,
        release_date: '2003-05-15',
      }),
    ];

    const result = filterMoviesForPicker(sagaItems, {
      status: 'pending',
      respectSagaOrder: false,
    });
    assert.deepEqual(
      result.map((item) => item.tmdb_id),
      [101, 102]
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
