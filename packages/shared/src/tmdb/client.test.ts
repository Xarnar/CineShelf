import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createTmdbClient,
  getTmdbImageUrl,
  mapTmdbDetailsToMovie,
  TmdbError,
} from './client.ts';
import type { TmdbMovieDetails } from './types.ts';

interface CapturedRequest {
  url: string;
  headers: Record<string, string>;
}

function createMockFetch(
  responseBody: unknown,
  status = 200
): { fetchImpl: typeof fetch; calls: CapturedRequest[] } {
  const calls: CapturedRequest[] = [];

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url, headers });

    return new Response(JSON.stringify(responseBody), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  return { fetchImpl, calls };
}

describe('createTmdbClient', () => {
  it('uses api_key query param for v3 API keys', async () => {
    const mockPayload = {
      page: 1,
      results: [{ id: 603, title: 'Matrix' }],
      total_pages: 1,
      total_results: 1,
    };
    const { fetchImpl, calls } = createMockFetch(mockPayload);
    const client = createTmdbClient({
      apiKey: 'abc123v3key',
      fetchImpl,
    });

    const result = await client.searchMovies('Matrix', 2);

    assert.equal(result.results[0]?.id, 603);
    assert.equal(calls.length, 1);

    const parsedUrl = new URL(calls[0]!.url);
    assert.equal(parsedUrl.pathname, '/3/search/movie');
    assert.equal(parsedUrl.searchParams.get('api_key'), 'abc123v3key');
    assert.equal(parsedUrl.searchParams.get('query'), 'Matrix');
    assert.equal(parsedUrl.searchParams.get('page'), '2');
    assert.equal(parsedUrl.searchParams.get('language'), 'es-MX');
    assert.equal(parsedUrl.searchParams.get('include_adult'), 'false');
    assert.equal(calls[0]!.headers.Authorization, undefined);
  });

  it('uses Bearer Authorization header for v4 Read Access Tokens', async () => {
    const { fetchImpl, calls } = createMockFetch({
      page: 1,
      results: [],
      total_pages: 0,
      total_results: 0,
    });
    const v4Token = 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJ0ZXN0In0.signature';
    const client = createTmdbClient({
      apiKey: v4Token,
      language: 'es-ES',
      fetchImpl,
    });

    await client.discoverMovies({
      with_genres: '27,53',
      'vote_average.gte': 7,
      page: 1,
    });

    assert.equal(calls.length, 1);
    const parsedUrl = new URL(calls[0]!.url);
    assert.equal(parsedUrl.pathname, '/3/discover/movie');
    assert.equal(parsedUrl.searchParams.get('api_key'), null);
    assert.equal(parsedUrl.searchParams.get('language'), 'es-ES');
    assert.equal(parsedUrl.searchParams.get('with_genres'), '27,53');
    assert.equal(parsedUrl.searchParams.get('vote_average.gte'), '7');
    assert.equal(calls[0]!.headers.Authorization, `Bearer ${v4Token}`);
  });

  it('requests credits and keywords on getMovieDetails and supports recommendations', async () => {
    const { fetchImpl, calls } = createMockFetch({ id: 550, title: 'El club de la lucha' });
    const client = createTmdbClient({ apiKey: 'v3key', fetchImpl });

    await client.getMovieDetails(550);
    await client.getMovieRecommendations(550, 3);

    assert.equal(calls.length, 2);

    const detailsUrl = new URL(calls[0]!.url);
    assert.equal(detailsUrl.pathname, '/3/movie/550');
    assert.equal(detailsUrl.searchParams.get('append_to_response'), 'credits,keywords');

    const recsUrl = new URL(calls[1]!.url);
    assert.equal(recsUrl.pathname, '/3/movie/550/recommendations');
    assert.equal(recsUrl.searchParams.get('page'), '3');
  });

  it('fetches collections, searches people, and fetches person movie credits', async () => {
    const { fetchImpl, calls } = createMockFetch({
      id: 10,
      name: 'Colección Star Wars',
      parts: [],
    });
    const client = createTmdbClient({ apiKey: 'v3key', fetchImpl });

    await client.getCollection(10);
    await client.searchPeople('Keanu Reeves', 2);
    await client.getPersonMovieCredits(6384);

    assert.equal(calls.length, 3);

    const collectionUrl = new URL(calls[0]!.url);
    assert.equal(collectionUrl.pathname, '/3/collection/10');

    const personSearchUrl = new URL(calls[1]!.url);
    assert.equal(personSearchUrl.pathname, '/3/search/person');
    assert.equal(personSearchUrl.searchParams.get('query'), 'Keanu Reeves');
    assert.equal(personSearchUrl.searchParams.get('page'), '2');
    assert.equal(personSearchUrl.searchParams.get('include_adult'), 'false');

    const personCreditsUrl = new URL(calls[2]!.url);
    assert.equal(personCreditsUrl.pathname, '/3/person/6384/movie_credits');
  });

  it('throws TmdbError when TMDB returns a non-OK response', async () => {
    const { fetchImpl } = createMockFetch(
      { status_message: 'Invalid API key: You must be granted a valid key.' },
      401
    );
    const client = createTmdbClient({ apiKey: 'badkey', fetchImpl });

    await assert.rejects(
      () => client.searchMovies('Alien'),
      (err: unknown) => {
        assert.ok(err instanceof TmdbError);
        assert.equal(err.status, 401);
        assert.match(err.message, /Invalid API key/);
        return true;
      }
    );
  });
});

describe('mapTmdbDetailsToMovie', () => {
  it('maps TMDB details into CineShelf Movie', () => {
    const details: TmdbMovieDetails = {
      id: 157336,
      title: 'Interestelar',
      original_title: 'Interstellar',
      overview: 'Un grupo de exploradores viaja a través de un agujero de gusano.',
      poster_path: '/nrSaXF39nDfAAeLKksRCYPs5rGm.jpg',
      backdrop_path: '/xJHokMbljvjADYdit5fK5VQsXEG.jpg',
      release_date: '2014-11-05',
      runtime: 169,
      genres: [
        { id: 12, name: 'Aventura' },
        { id: 878, name: 'Ciencia ficción' },
      ],
      vote_average: 8.432,
      vote_count: 34000,
      belongs_to_collection: {
        id: 999,
        name: 'Colección Interestelar',
        poster_path: '/col.jpg',
        backdrop_path: '/col-bg.jpg',
      },
      credits: {
        cast: [
          { id: 12, name: 'Actor 12', character: 'C12', order: 11, profile_path: null },
          { id: 2, name: 'Anne Hathaway', character: 'Brand', order: 1, profile_path: null },
          { id: 1, name: 'Matthew McConaughey', character: 'Cooper', order: 0, profile_path: null },
          { id: 3, name: 'Jessica Chastain', character: 'Murph', order: 2, profile_path: null },
          { id: 4, name: 'Michael Caine', character: 'Professor Brand', order: 3, profile_path: null },
          { id: 5, name: 'Matt Damon', character: 'Mann', order: 4, profile_path: null },
          { id: 6, name: 'Mackenzie Foy', character: 'Young Murph', order: 5, profile_path: null },
          { id: 7, name: 'Casey Affleck', character: 'Tom', order: 6, profile_path: null },
          { id: 8, name: 'John Lithgow', character: 'Donald', order: 7, profile_path: null },
          { id: 9, name: 'Ellen Burstyn', character: 'Old Murph', order: 8, profile_path: null },
          { id: 10, name: 'Timothée Chalamet', character: 'Young Tom', order: 9, profile_path: null },
          { id: 11, name: 'Topher Grace', character: 'Getty', order: 10, profile_path: null },
        ],
        crew: [
          {
            id: 525,
            name: 'Christopher Nolan',
            job: 'Director',
            department: 'Directing',
            profile_path: null,
          },
          {
            id: 947,
            name: 'Hans Zimmer',
            job: 'Original Music Composer',
            department: 'Sound',
            profile_path: null,
          },
        ],
      },
      keywords: {
        keywords: [
          { id: 1, name: 'space travel' },
          { id: 2, name: 'black hole' },
        ],
      },
    };

    const movie = mapTmdbDetailsToMovie(details);

    assert.equal(movie.tmdb_id, 157336);
    assert.equal(movie.title, 'Interestelar');
    assert.equal(movie.original_title, 'Interstellar');
    assert.equal(movie.release_year, 2014);
    assert.equal(movie.release_date, '2014-11-05');
    assert.equal(movie.runtime, 169);
    assert.equal(movie.director, 'Christopher Nolan');
    assert.deepEqual(movie.cast_members, [
      'Matthew McConaughey',
      'Anne Hathaway',
      'Jessica Chastain',
      'Michael Caine',
      'Matt Damon',
      'Mackenzie Foy',
      'Casey Affleck',
      'John Lithgow',
      'Ellen Burstyn',
      'Timothée Chalamet',
    ]);
    assert.equal(movie.collection_id, 999);
    assert.equal(movie.collection_name, 'Colección Interestelar');
    assert.deepEqual(movie.keywords, ['space travel', 'black hole']);
    assert.deepEqual(movie.genres, [
      { id: 12, name: 'Aventura' },
      { id: 878, name: 'Ciencia ficción' },
    ]);
    assert.equal(movie.vote_average, 8.4);
    assert.ok(!Number.isNaN(Date.parse(movie.updated_at)));
  });
});

describe('getTmdbImageUrl', () => {
  it('returns null when path is null', () => {
    assert.equal(getTmdbImageUrl(null), null);
  });

  it('builds TMDB image URL with default w500 and custom sizes', () => {
    assert.equal(
      getTmdbImageUrl('/abc.jpg'),
      'https://image.tmdb.org/t/p/w500/abc.jpg'
    );
    assert.equal(
      getTmdbImageUrl('abc.jpg', 'original'),
      'https://image.tmdb.org/t/p/original/abc.jpg'
    );
  });
});
