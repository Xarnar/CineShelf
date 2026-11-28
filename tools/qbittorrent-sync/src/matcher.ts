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

const NUMBER_WORD_MAP: Record<string, string> = {
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  ten: '10',
  ii: '2',
  iii: '3',
  iv: '4',
  vi: '6',
  vii: '7',
  viii: '8',
  ix: '9',
};

function normalizeTitleTokens(text: string): string[] {
  return normalizeText(text)
    .split(' ')
    .filter(Boolean)
    .map((token) => NUMBER_WORD_MAP[token] ?? token);
}

function stripLeadingArticle(tokens: string[]): string[] {
  if (tokens.length > 1 && (tokens[0] === 'the' || tokens[0] === 'a' || tokens[0] === 'an')) {
    return tokens.slice(1);
  }
  return tokens;
}

function titlesMatch(
  torrentTitle: string,
  candidateTitle: string,
  hasMatchingYear: boolean
): boolean {
  const tTokens = normalizeTitleTokens(torrentTitle);
  const cTokens = normalizeTitleTokens(candidateTitle);
  if (tTokens.length === 0 || cTokens.length === 0) {
    return false;
  }

  if (tTokens.join(' ') === cTokens.join(' ')) {
    return true;
  }

  const tNoArticle = stripLeadingArticle(tTokens);
  const cNoArticle = stripLeadingArticle(cTokens);
  if (tNoArticle.join(' ') === cNoArticle.join(' ')) {
    return true;
  }

  // When the release year already matches (±1), allow minor wording/subtitle differences
  // if at least 75% of significant tokens overlap.
  if (hasMatchingYear && tNoArticle.length >= 2 && cNoArticle.length >= 2) {
    const tSet = new Set(tNoArticle);
    const cSet = new Set(cNoArticle);
    let intersection = 0;
    for (const token of tSet) {
      if (cSet.has(token)) {
        intersection += 1;
      }
    }
    const minSize = Math.min(tSet.size, cSet.size);
    const maxSize = Math.max(tSet.size, cSet.size);
    if (intersection >= 2 && intersection / minSize >= 0.8 && intersection / maxSize >= 0.6) {
      return true;
    }
  }

  return false;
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
    const hasMatchingYear =
      year !== null &&
      item.movie.release_year !== null &&
      Math.abs(item.movie.release_year - year) <= 1;

    if (year !== null && !hasMatchingYear) {
      continue;
    }

    if (titlesMatch(title, item.movie.title, hasMatchingYear)) {
      return item;
    }

    if (
      item.movie.original_title &&
      titlesMatch(title, item.movie.original_title, hasMatchingYear)
    ) {
      return item;
    }
  }

  return null;
}
