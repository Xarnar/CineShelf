import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { UserMovieWithDetails } from '../types/movie.ts';
import { computeDashboardStats } from './dashboardStats.ts';

function createMockItem(
  overrides: Partial<UserMovieWithDetails> & {
    tmdb_id: number;
    title?: string;
    vote_average?: number | null;
    genres?: Array<{ id: number; name: string }>;
  }
): UserMovieWithDetails {
  const {
    tmdb_id,
    title = `Movie ${tmdb_id}`,
    vote_average = 7.5,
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
      runtime: 110,
      genres,
      keywords: [],
      director: 'Director Test',
      vote_average,
      updated_at: '2026-01-01T00:00:00Z',
    },
  };
}

describe('computeDashboardStats', () => {
  it('returns zeroed and null metrics for an empty library', () => {
    const stats = computeDashboardStats([]);

    assert.equal(stats.totalMovies, 0);
    assert.equal(stats.pendingCount, 0);
    assert.equal(stats.watchedCount, 0);
    assert.equal(stats.abandonedCount, 0);
    assert.equal(stats.toDownloadCount, 0);
    assert.equal(stats.downloadingCount, 0);
    assert.equal(stats.downloadedCount, 0);
    assert.deepEqual(stats.recentlyWatched, []);
    assert.equal(stats.mostWatchedGenre, null);
    assert.equal(stats.topRatedGenre, null);
    assert.equal(stats.featuredPending, null);
  });

  it('computes status and download counts accurately', () => {
    const items: UserMovieWithDetails[] = [
      createMockItem({ tmdb_id: 1, status: 'pending', download_status: 'to_download' }),
      createMockItem({ tmdb_id: 2, status: 'pending', download_status: 'downloading' }),
      createMockItem({ tmdb_id: 3, status: 'watched', download_status: 'downloaded' }),
      createMockItem({ tmdb_id: 4, status: 'watched', download_status: 'downloaded' }),
      createMockItem({ tmdb_id: 5, status: 'abandoned', download_status: 'not_requested' }),
    ];

    const stats = computeDashboardStats(items);

    assert.equal(stats.totalMovies, 5);
    assert.equal(stats.pendingCount, 2);
    assert.equal(stats.watchedCount, 2);
    assert.equal(stats.abandonedCount, 1);
    assert.equal(stats.toDownloadCount, 1);
    assert.equal(stats.downloadingCount, 1);
    assert.equal(stats.downloadedCount, 2);
  });

  it('returns up to 5 recently watched movies sorted by watched_at desc then updated_at desc', () => {
    const items: UserMovieWithDetails[] = [
      createMockItem({
        tmdb_id: 1,
        status: 'watched',
        watched_at: '2026-02-01T10:00:00Z',
        updated_at: '2026-02-01T10:00:00Z',
      }),
      createMockItem({
        tmdb_id: 2,
        status: 'watched',
        watched_at: null,
        updated_at: '2026-02-10T10:00:00Z',
      }),
      createMockItem({
        tmdb_id: 3,
        status: 'watched',
        watched_at: '2026-02-05T10:00:00Z',
        updated_at: '2026-02-05T10:00:00Z',
      }),
      createMockItem({
        tmdb_id: 4,
        status: 'watched',
        watched_at: '2026-02-05T10:00:00Z',
        updated_at: '2026-02-06T10:00:00Z',
      }),
      createMockItem({
        tmdb_id: 5,
        status: 'watched',
        watched_at: '2026-02-03T10:00:00Z',
        updated_at: '2026-02-03T10:00:00Z',
      }),
      createMockItem({
        tmdb_id: 6,
        status: 'watched',
        watched_at: '2026-02-08T10:00:00Z',
        updated_at: '2026-02-08T10:00:00Z',
      }),
      createMockItem({
        tmdb_id: 7,
        status: 'pending',
        watched_at: '2026-03-01T10:00:00Z',
      }),
    ];

    const stats = computeDashboardStats(items);

    assert.deepEqual(
      stats.recentlyWatched.map((item) => item.tmdb_id),
      [6, 4, 3, 5, 1]
    );
  });

  it('computes mostWatchedGenre and topRatedGenre', () => {
    const items: UserMovieWithDetails[] = [
      createMockItem({
        tmdb_id: 1,
        status: 'watched',
        rating: 4.5,
        genres: [
          { id: 27, name: 'Terror' },
          { id: 53, name: 'Suspense' },
        ],
      }),
      createMockItem({
        tmdb_id: 2,
        status: 'watched',
        rating: 4.5,
        genres: [{ id: 27, name: 'Terror' }],
      }),
      createMockItem({
        tmdb_id: 3,
        status: 'watched',
        rating: 2.0,
        genres: [{ id: 18, name: 'Drama' }],
      }),
      createMockItem({
        tmdb_id: 4,
        status: 'pending',
        rating: null,
        genres: [{ id: 35, name: 'Comedia' }],
      }),
    ];

    const stats = computeDashboardStats(items);

    assert.deepEqual(stats.mostWatchedGenre, { name: 'Terror', count: 2 });
    assert.deepEqual(stats.topRatedGenre, {
      name: 'Terror',
      averageRating: 4.5,
      count: 2,
    });
  });

  it('selects the pending movie with highest TMDB vote_average as featuredPending', () => {
    const items: UserMovieWithDetails[] = [
      createMockItem({
        tmdb_id: 1,
        status: 'watched',
        vote_average: 9.5,
      }),
      createMockItem({
        tmdb_id: 2,
        status: 'pending',
        vote_average: 7.2,
      }),
      createMockItem({
        tmdb_id: 3,
        status: 'pending',
        vote_average: 8.8,
      }),
      createMockItem({
        tmdb_id: 4,
        status: 'pending',
        vote_average: null,
      }),
    ];

    const stats = computeDashboardStats(items);

    assert.equal(stats.featuredPending?.tmdb_id, 3);
  });
});
