import type { DownloadStatus, UserMovieWithDetails } from '@cineshelf/shared';

export interface ParsedTorrentInfo {
  title: string;
  year: number | null;
}

const RELEASE_TAG_PATTERN =
  /\b(2160p|1080p|720p|480p|4k|uhd|bluray|blu-ray|bdrip|brrip|web-dl|webdl|webrip|web|hdrip|dvdrip|remux|x264|x265|h264|h\.?264|h265|h\.?265|hevc|av1|xvid|dts-hd|dts|truehd|atmos|aac|ac3|eac3|flac|ddp5\.?1|dd5\.?1|ddp|10bit|8bit|hdr10\+|hdr10|hdr|dovi|dv|proper|repack|extended|directors\.?cut|unrated|imax|dual|latino|castellano|vose|subtitulada|subs?|esp|eng)\b/gi;

/**
 * Normalizes text for resilient title comparison:
 * lowercase, NFD accent removal, punctuation stripped, spaces collapsed.
 */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts a clean movie title and optional release year from a torrent name.
 */
export function parseTorrentTitleAndYear(torrentName: string): ParsedTorrentInfo {
  const withoutExtension = torrentName
    .trim()
    .replace(/\.(mkv|mp4|avi|mov|m4v|wmv|ts)$/i, '');

  const maxValidYear = new Date().getFullYear() + 1;
  const yearMatches = Array.from(
    withoutExtension.matchAll(/(?<!\d)(19\d{2}|20\d{2})(?!\d)/g)
  ).filter((match) => Number(match[1]) <= maxValidYear);

  const selectedYearMatch = yearMatches.at(-1) ?? null;
  const year = selectedYearMatch ? Number(selectedYearMatch[1]) : null;

  let rawTitle =
    selectedYearMatch && selectedYearMatch.index !== undefined
      ? withoutExtension.slice(0, selectedYearMatch.index)
      : withoutExtension;

  rawTitle = rawTitle
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[._]+/g, ' ')
    .replace(RELEASE_TAG_PATTERN, ' ')
    .replace(/-[a-z0-9]+$/i, ' ')
    .replace(/[()[\]-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    title: rawTitle,
    year,
  };
}

/**
 * Maps a qBittorrent torrent state and progress (0..1) to CineShelf's DownloadStatus.
 */
export function mapQbittorrentStateToDownloadStatus(
  state: string,
  progress: number
): DownloadStatus {
  const normalizedState = state.trim().toLowerCase();

  if (
    progress >= 0.999 ||
    normalizedState === 'uploading' ||
    normalizedState.endsWith('up')
  ) {
    return 'downloaded';
  }

  return 'downloading';
}

/**
 * Finds the matching library movie for a given torrent name.
 * Compares normalized `title` and `original_title`, and validates `release_year` (±1 year)
 * whenever the torrent name includes a year.
 */
export function findMatchingMovie(
  torrentName: string,
  library: UserMovieWithDetails[]
): UserMovieWithDetails | null {
  const { title, year } = parseTorrentTitleAndYear(torrentName);
  const normalizedTorrentTitle = normalizeText(title);

  if (!normalizedTorrentTitle) {
    return null;
  }

  for (const item of library) {
    const normalizedTitle = normalizeText(item.movie.title);
    const normalizedOriginalTitle = item.movie.original_title
      ? normalizeText(item.movie.original_title)
      : '';

    const titleMatches =
      normalizedTitle === normalizedTorrentTitle ||
      (normalizedOriginalTitle !== '' &&
        normalizedOriginalTitle === normalizedTorrentTitle);

    if (!titleMatches) {
      continue;
    }

    if (year !== null) {
      if (
        item.movie.release_year === null ||
        Math.abs(item.movie.release_year - year) > 1
      ) {
        continue;
      }
    }

    return item;
  }

  return null;
}
