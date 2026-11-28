import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { UserMovieWithDetails } from '../types/movie.ts';
import { buildSuggestedLists } from './suggestedLists.ts';

function createMockItem(
  overrides: Partial<UserMovieWithDetails> & {
    tmdb_id: number;
    title?: string;
    runtime?: number | null;
    genres?: Array<{ id: number; name: string }>;
    release_year?: number | null;
    collection_id?: number | null;
    collection_name?: string | null;
  }
): UserMovieWithDetails {
  const {
    tmdb_id,
    title = `Movie ${tmdb_id}`,
    runtime = 115,
    genres = [{ id: 18, name: 'Drama' }],
    release_year = 2020,
    collection_id = null,
    collection_name = null,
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
      runtime,
      genres,
      keywords: [],
      director: 'Director Test',
      vote_average: 7.5,
      updated_at: '2026-01-01T00:00:00Z',
      collection_id,
      collection_name,
    },
  };
}

describe('buildSuggestedLists', () => {
  it('returns an empty array when the library is empty or has fewer than 2 matching items', () => {
    assert.deepEqual(buildSuggestedLists([]), []);

    const singleItem = [
      createMockItem({
        tmdb_id: 1,
        runtime: 85,
        download_status: 'downloaded',
        collection_id: 100,
      }),
    ];
    assert.deepEqual(buildSuggestedLists(singleItem), []);
  });

  it('builds quick-watch suggestion for pending movies with runtime between 1 and 100', () => {
    const items = [
      createMockItem({ tmdb_id: 1, title: 'Rápida 1', runtime: 90 }),
      createMockItem({ tmdb_id: 2, title: 'Rápida 2', runtime: 100 }),
      createMockItem({ tmdb_id: 3, title: 'Larga', runtime: 120 }),
      createMockItem({ tmdb_id: 4, title: 'Sin runtime', runtime: 0 }),
      createMockItem({
        tmdb_id: 5,
        title: 'Vista rápida',
        status: 'watched',
        runtime: 80,
      }),
    ];

    const lists = buildSuggestedLists(items);
    const quick = lists.find((list) => list.key === 'quick-watch');

    assert.ok(quick);
    assert.equal(quick.name, 'Noche rápida (< 100 min)');
    assert.equal(quick.icon, '⏱️');
    assert.equal(quick.source, 'heuristic');
    assert.deepEqual(quick.userMovieIds, ['um-1', 'um-2']);
    assert.deepEqual(quick.movieTitles, ['Rápida 1', 'Rápida 2']);
  });

  it('builds rewatch-gems suggestion for watched movies with rating >= 4.5 or rewatch_intent === yes', () => {
    const items = [
      createMockItem({
        tmdb_id: 10,
        title: 'Obra maestra',
        status: 'watched',
        rating: 4.5,
        rewatch_intent: 'neutral',
      }),
      createMockItem({
        tmdb_id: 11,
        title: 'Para repetir',
        status: 'watched',
        rating: 3.5,
        rewatch_intent: 'yes',
      }),
      createMockItem({
        tmdb_id: 12,
        title: 'Normal',
        status: 'watched',
        rating: 4.0,
        rewatch_intent: 'no',
      }),
      createMockItem({
        tmdb_id: 13,
        title: 'Pendiente',
        status: 'pending',
        rating: 5.0,
      }),
    ];

    const lists = buildSuggestedLists(items);
    const gems = lists.find((list) => list.key === 'rewatch-gems');

    assert.ok(gems);
    assert.equal(gems.name, 'Joyas para volver a ver');
    assert.equal(gems.icon, '⭐');
    assert.deepEqual(gems.userMovieIds, ['um-10', 'um-11']);
  });

  it('builds downloaded-pending suggestion for pending downloaded movies', () => {
    const items = [
      createMockItem({
        tmdb_id: 20,
        title: 'Descargada 1',
        download_status: 'downloaded',
      }),
      createMockItem({
        tmdb_id: 21,
        title: 'Descargada 2',
        download_status: 'downloaded',
      }),
      createMockItem({
        tmdb_id: 22,
        title: 'En progreso',
        download_status: 'downloading',
      }),
      createMockItem({
        tmdb_id: 23,
        title: 'Vista descargada',
        status: 'watched',
        download_status: 'downloaded',
      }),
    ];

    const lists = buildSuggestedLists(items);
    const downloaded = lists.find((list) => list.key === 'downloaded-pending');

    assert.ok(downloaded);
    assert.equal(downloaded.name, 'Listas para ver (Descargadas)');
    assert.equal(downloaded.icon, '📥');
    assert.deepEqual(downloaded.userMovieIds, ['um-20', 'um-21']);
  });

  it('builds top 2 pending genres sorted by count', () => {
    const items = [
      createMockItem({
        tmdb_id: 30,
        genres: [
          { id: 27, name: 'Terror' },
          { id: 53, name: 'Suspense' },
        ],
      }),
      createMockItem({
        tmdb_id: 31,
        genres: [{ id: 27, name: 'Terror' }],
      }),
      createMockItem({
        tmdb_id: 32,
        genres: [{ id: 27, name: 'Terror' }],
      }),
      createMockItem({
        tmdb_id: 33,
        genres: [
          { id: 878, name: 'Ciencia ficción' },
          { id: 53, name: 'Suspense' },
        ],
      }),
      createMockItem({
        tmdb_id: 34,
        genres: [{ id: 878, name: 'Ciencia ficción' }],
      }),
      createMockItem({
        tmdb_id: 35,
        genres: [{ id: 878, name: 'Ciencia ficción' }],
      }),
      createMockItem({
        tmdb_id: 36,
        genres: [{ id: 53, name: 'Suspense' }],
        status: 'watched',
      }),
    ];

    const lists = buildSuggestedLists(items);
    const genreLists = lists.filter((list) =>
      list.key.startsWith('genre-pending-')
    );

    assert.equal(genreLists.length, 2);
    assert.equal(genreLists[0]?.name, 'Pendientes de Ciencia ficción');
    assert.equal(genreLists[0]?.icon, '🎬');
    assert.equal(genreLists[1]?.name, 'Pendientes de Terror');
    assert.equal(genreLists[1]?.userMovieIds.length, 3);
  });

  it('builds sagas-to-start for pending movies in collections with 2+ pending movies', () => {
    const items = [
      createMockItem({
        tmdb_id: 40,
        title: 'Dune 2',
        release_year: 2024,
        collection_id: 500,
        collection_name: 'Dune',
      }),
      createMockItem({
        tmdb_id: 41,
        title: 'Dune 1',
        release_year: 2021,
        collection_id: 500,
        collection_name: 'Dune',
      }),
      createMockItem({
        tmdb_id: 42,
        title: 'Saga suelta',
        release_year: 2019,
        collection_id: 999,
        collection_name: 'Otra Saga',
      }),
    ];

    const lists = buildSuggestedLists(items);
    const sagas = lists.find((list) => list.key === 'sagas-to-start');

    assert.ok(sagas);
    assert.equal(sagas.name, 'Sagas por empezar');
    assert.equal(sagas.icon, '🎞️');
    assert.deepEqual(sagas.userMovieIds, ['um-41', 'um-40']);
    assert.deepEqual(sagas.movieTitles, ['Dune 1', 'Dune 2']);
  });
});
