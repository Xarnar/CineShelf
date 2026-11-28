import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { UserMovieWithDetails } from '@cineshelf/shared';
import {
  findMatchingMovie,
  mapQbittorrentStateToDownloadStatus,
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
  it('limpia puntos, tags de calidad, audio y códecs y extrae el año', () => {
    const result = parseTorrentTitleAndYear(
      'Dune.Part.Two.2024.2160p.WEB-DL.DDP5.1.Atmos.H.265-GRP.mkv'
    );
    assert.deepEqual(result, {
      title: 'Dune Part Two',
      year: 2024,
    });
  });

  it('extrae el año entre paréntesis y limpia corchetes', () => {
    const result = parseTorrentTitleAndYear(
      '[YTS.MX] El Laberinto del Fauno (2006) [1080p] [BluRay] [x264]'
    );
    assert.deepEqual(result, {
      title: 'El Laberinto del Fauno',
      year: 2006,
    });
  });

  it('conserva años que forman parte del título como 1917 o 2049', () => {
    assert.deepEqual(parseTorrentTitleAndYear('1917.2019.1080p.BluRay.x264'), {
      title: '1917',
      year: 2019,
    });
    assert.deepEqual(
      parseTorrentTitleAndYear('Blade.Runner.2049.2017.2160p.UHD.HEVC'),
      {
        title: 'Blade Runner 2049',
        year: 2017,
      }
    );
  });

  it('devuelve year null y limpia tags cuando no hay año', () => {
    const result = parseTorrentTitleAndYear(
      'Parasite_1080p_BluRay_DTS_x265-RARBG'
    );
    assert.deepEqual(result, {
      title: 'Parasite',
      year: null,
    });
  });
});

describe('mapQbittorrentStateToDownloadStatus', () => {
  it('devuelve downloaded cuando el progreso llega a 0.999 o más', () => {
    assert.equal(
      mapQbittorrentStateToDownloadStatus('downloading', 0.9995),
      'downloaded'
    );
    assert.equal(
      mapQbittorrentStateToDownloadStatus('stalledDL', 1),
      'downloaded'
    );
  });

  it('devuelve downloaded en estados de subida (*UP o uploading)', () => {
    assert.equal(
      mapQbittorrentStateToDownloadStatus('uploading', 0.5),
      'downloaded'
    );
    assert.equal(
      mapQbittorrentStateToDownloadStatus('stalledUP', 0.8),
      'downloaded'
    );
    assert.equal(
      mapQbittorrentStateToDownloadStatus('pausedUP', 0.9),
      'downloaded'
    );
  });

  it('devuelve downloading en estados activos o pausados con progreso menor a 0.999', () => {
    assert.equal(
      mapQbittorrentStateToDownloadStatus('downloading', 0.45),
      'downloading'
    );
    assert.equal(
      mapQbittorrentStateToDownloadStatus('pausedDL', 0.12),
      'downloading'
    );
    assert.equal(
      mapQbittorrentStateToDownloadStatus('stalledDL', 0),
      'downloading'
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
  ];

  it('empareja ignorando acentos y puntuación', () => {
    const match = findMatchingMovie('Amelie.2001.1080p.BluRay.x264', library);
    assert.equal(match?.tmdb_id, 194);
  });

  it('distingue remakes usando el año con tolerancia ±1 año', () => {
    const match1984 = findMatchingMovie('Dune.1984.1080p.BluRay', library);
    const match2021 = findMatchingMovie('Dune.2022.2160p.WEB-DL', library);
    const noMatch = findMatchingMovie('Dune.1999.1080p.WEB-DL', library);

    assert.equal(match1984?.tmdb_id, 841);
    assert.equal(match2021?.tmdb_id, 438631);
    assert.equal(noMatch, null);
  });

  it('empareja usando original_title cuando el título localizado difiere', () => {
    const match = findMatchingMovie(
      'Gisaengchung.2019.1080p.WEBRip.HEVC',
      library
    );
    assert.equal(match?.tmdb_id, 496243);
  });

  it('devuelve null si no hay coincidencia', () => {
    const match = findMatchingMovie(
      'Pelicula.Inexistente.2025.1080p.WEB-DL',
      library
    );
    assert.equal(match, null);
  });

  it('empareja equivalencias de números y artículos como Four <-> 4', () => {
    const fantasticLibrary: UserMovieWithDetails[] = [
      createMockLibraryItem({
        tmdb_id: 617126,
        title: 'Los 4 Fantásticos: Primeros pasos',
        original_title: 'The Fantastic 4: First Steps',
        release_year: 2025,
      }),
    ];

    const match = findMatchingMovie(
      'The Fantastic Four First Steps 2025 WEB-DL 2160p HDR10+ DV HEVC DDP Atmos 5.1 x265-E',
      fantasticLibrary
    );
    assert.equal(match?.movie.tmdb_id, 617126);
  });
});
