import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { UserMovieWithDetails } from '../types/movie.ts';
import {
  findMatchingMovie,
  normalizeText,
  parseTorrentTitleAndYear,
} from './matcher.ts';

function createMockLibraryItem(
  overrides: Partial<UserMovieWithDetails> & {
    tmdb_id: number;
    title: string;
    original_title?: string | null;
    release_year?: number | null;
  }
): UserMovieWithDetails {
  const {
    tmdb_id,
    title,
    original_title = null,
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
    download_status: 'to_download',
    notes: null,
    watched_at: null,
    rewatch_count: 0,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...userMovieOverrides,
    movie: {
      tmdb_id,
      title,
      original_title,
      overview: null,
      poster_path: null,
      backdrop_path: null,
      release_year,
      runtime: 120,
      genres: [],
      keywords: [],
      director: null,
      vote_average: 7.5,
      updated_at: '2026-01-01T00:00:00Z',
    },
  };
}

describe('normalizeText', () => {
  it('quita acentos, signos y colapsa espacios en minúsculas', () => {
    assert.equal(
      normalizeText('  Amélie: El Fabuloso Destino!  '),
      'amelie el fabuloso destino'
    );
  });
});

describe('parseTorrentTitleAndYear', () => {
  it('limpia extensión, puntos, tags de calidad y extrae el año', () => {
    assert.deepEqual(
      parseTorrentTitleAndYear(
        'Dune.Part.Two.2024.2160p.WEB-DL.DDP5.1.Atmos.H.265-GRP.mkv'
      ),
      {
        title: 'Dune Part Two',
        year: 2024,
      }
    );
  });

  it('conserva años que forman parte del título como 1917 o 2049', () => {
    assert.deepEqual(parseTorrentTitleAndYear('1917.2019.1080p.BluRay.x264'), {
      title: '1917',
      year: 2019,
    });
    assert.deepEqual(
      parseTorrentTitleAndYear('Blade.Runner.2049.2017.2160p.UHD.HEVC.mkv'),
      {
        title: 'Blade Runner 2049',
        year: 2017,
      }
    );
  });

  it('devuelve year null cuando no hay año en el nombre', () => {
    assert.deepEqual(
      parseTorrentTitleAndYear('Parasite_1080p_BluRay_DTS_x265-RARBG.mp4'),
      {
        title: 'Parasite',
        year: null,
      }
    );
  });
});

describe('findMatchingMovie', () => {
  const library: UserMovieWithDetails[] = [
    createMockLibraryItem({
      tmdb_id: 194,
      title: 'Amélie',
      original_title: "Le Fabuleux Destin d'Amélie Poulain",
      release_year: 2001,
    }),
    createMockLibraryItem({
      tmdb_id: 841,
      title: 'Dune',
      original_title: 'Dune',
      release_year: 1984,
    }),
    createMockLibraryItem({
      tmdb_id: 438631,
      title: 'Dune',
      original_title: 'Dune',
      release_year: 2021,
    }),
    createMockLibraryItem({
      tmdb_id: 496243,
      title: 'Parásitos',
      original_title: 'Gisaengchung',
      release_year: 2019,
    }),
    createMockLibraryItem({
      tmdb_id: 617126,
      title: 'Los 4 Fantásticos: Primeros pasos',
      original_title: 'The Fantastic 4: First Steps',
      release_year: 2025,
    }),
  ];

  it('empareja ignorando acentos, artículos y equivalencias numéricas', () => {
    assert.equal(
      findMatchingMovie('Amelie.2001.1080p.BluRay.mkv', library)?.tmdb_id,
      194
    );
    assert.equal(
      findMatchingMovie(
        'The Fantastic Four First Steps 2025 WEB-DL 2160p.mkv',
        library
      )?.tmdb_id,
      617126
    );
  });

  it('distingue remakes por año con tolerancia de ±1 año', () => {
    assert.equal(
      findMatchingMovie('Dune.1984.1080p.BluRay.mkv', library)?.tmdb_id,
      841
    );
    assert.equal(
      findMatchingMovie('Dune.2022.2160p.WEB-DL.mkv', library)?.tmdb_id,
      438631
    );
    assert.equal(
      findMatchingMovie('Dune.1999.1080p.WEB-DL.mkv', library),
      null
    );
  });

  it('empareja contra original_title y devuelve null si no coincide', () => {
    assert.equal(
      findMatchingMovie('Gisaengchung.2019.1080p.WEBRip.mkv', library)?.tmdb_id,
      496243
    );
    assert.equal(
      findMatchingMovie('Pelicula.Inexistente.2025.mkv', library),
      null
    );
  });
});
