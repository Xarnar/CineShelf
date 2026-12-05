import type { DownloadStatus, TorrentProgressItem } from '@cineshelf/shared';
import { findMatchingMovie } from '@cineshelf/shared/media/matcher';
import type { MediaLibraryService } from './media.ts';

export interface QbittorrentTorrent {
  hash: string;
  name: string;
  state: string;
  progress: number;
  size: number;
  dlspeed: number;
  eta: number;
  category?: string;
  save_path?: string;
}

export interface QbittorrentClientConfig {
  baseUrl: string;
  username: string;
  password: string;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 4000;

const ACTIVE_DOWNLOADING_STATES = new Set([
  'downloading',
  'forceddl',
  'metadl',
  'forcedmetadl',
]);

const PENDING_DOWNLOAD_STATES = new Set([
  'stalleddl',
  'queueddl',
  'checkingdl',
  'allocating',
]);

const PAUSED_OR_MOVING_STATES = new Set([
  'pauseddl',
  'stoppeddl',
  'moving',
  'checkingresumedata',
]);

const COMPLETED_OR_SEEDING_STATES = new Set([
  'uploading',
  'forcedup',
  'stalledup',
  'queuedup',
  'pausedup',
  'stoppedup',
  'checkingup',
]);

function getTorrentSortPriority(item: TorrentProgressItem): number {
  const normalized = item.state.trim().toLowerCase();
  if (ACTIVE_DOWNLOADING_STATES.has(normalized)) {
    return 0;
  }
  if (PENDING_DOWNLOAD_STATES.has(normalized)) {
    return 1;
  }
  if (PAUSED_OR_MOVING_STATES.has(normalized)) {
    return 2;
  }
  if (COMPLETED_OR_SEEDING_STATES.has(normalized) || item.progress >= 1) {
    return 4;
  }
  return 3;
}

/**
 * Sorts torrent items prioritizing actively downloading torrents first,
 * then queued/stalled downloads, paused downloads, and completed/seeding ones.
 */
export function sortTorrentProgressItems(
  items: TorrentProgressItem[]
): TorrentProgressItem[] {
  return [...items].sort((a, b) => {
    const priorityDiff =
      getTorrentSortPriority(a) - getTorrentSortPriority(b);
    if (priorityDiff !== 0) {
      return priorityDiff;
    }

    if (b.downloadSpeedBytesPerSec !== a.downloadSpeedBytesPerSec) {
      return b.downloadSpeedBytesPerSec - a.downloadSpeedBytesPerSec;
    }

    if (a.progress < 1 && b.progress < 1 && b.progress !== a.progress) {
      return b.progress - a.progress;
    }

    return a.name.localeCompare(b.name, 'es');
  });
}

/**
 * Maps a raw qBittorrent API torrent record to a normalized `TorrentProgressItem`.
 */
export function mapQbittorrentTorrent(
  torrent: QbittorrentTorrent,
  matched?: { tmdbId: number; title: string } | null
): TorrentProgressItem {
  const safeProgress = Number.isFinite(torrent.progress)
    ? Math.max(0, Math.min(1, torrent.progress))
    : 0;
  const safeSize = Number.isFinite(torrent.size) ? Math.max(0, torrent.size) : 0;
  const safeSpeed = Number.isFinite(torrent.dlspeed)
    ? Math.max(0, torrent.dlspeed)
    : 0;
  const safeEta = Number.isFinite(torrent.eta) ? torrent.eta : 8640000;

  return {
    hash: torrent.hash,
    name: torrent.name,
    state: torrent.state,
    progress: safeProgress,
    sizeBytes: safeSize,
    downloadSpeedBytesPerSec: safeSpeed,
    etaSeconds: safeEta,
    matchedTmdbId: matched?.tmdbId ?? null,
    matchedTitle: matched?.title ?? null,
  };
}

/**
 * Minimal HTTP client for qBittorrent WebUI API v2 (compatible with v5.2+).
 */
export class QbittorrentClient {
  private readonly baseUrl: string;
  private readonly username: string;
  private readonly password: string;
  private readonly timeoutMs: number;
  private sessionCookie: string | null = null;
  private authBypassed = false;

  constructor(config: QbittorrentClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.username = config.username;
    this.password = config.password;
    this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  /**
   * Authenticates against `/api/v2/auth/login` and stores the session cookie
   * (`SID` on <=5.1 or `QBT_SID_<port>` on >=5.2).
   */
  async login(): Promise<void> {
    this.sessionCookie = null;
    this.authBypassed = false;

    const body = new URLSearchParams({
      username: this.username,
      password: this.password,
    });

    const response = await fetch(`${this.baseUrl}/api/v2/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: this.baseUrl,
        Origin: this.baseUrl,
      },
      body: body.toString(),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    const text = (await response.text()).trim();
    const isSuccess =
      response.status === 204 || (response.ok && text === 'Ok.');

    if (!isSuccess) {
      throw new Error(
        `Error al iniciar sesión en qBittorrent (HTTP ${response.status}): ${text || 'respuesta vacía'}`
      );
    }

    const setCookies =
      typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : [response.headers.get('set-cookie') ?? ''];

    for (const cookieHeader of setCookies) {
      const match = cookieHeader.match(/((?:QBT_)?SID(?:_[^=]+)?=[^;]+)/i);
      if (match?.[1]) {
        this.sessionCookie = match[1];
        return;
      }
    }

    // Si devolvió 204 sin cookie, puede estar en modo bypass para localhost
    if (response.status === 204) {
      this.authBypassed = true;
    }
  }

  /**
   * Fetches torrents from `/api/v2/torrents/info`, re-authenticating once on HTTP 403.
   */
  async getTorrents(): Promise<QbittorrentTorrent[]> {
    if (!this.sessionCookie && !this.authBypassed) {
      await this.login();
    }

    let response = await this.fetchTorrentsInfo();

    if (response.status === 403) {
      await this.login();
      response = await this.fetchTorrentsInfo();
    }

    if (!response.ok) {
      throw new Error(
        `Error al consultar torrents en qBittorrent (HTTP ${response.status})`
      );
    }

    return (await response.json()) as QbittorrentTorrent[];
  }

  private async fetchTorrentsInfo(): Promise<Response> {
    const headers: Record<string, string> = {
      Referer: this.baseUrl,
      Origin: this.baseUrl,
    };
    if (this.sessionCookie) {
      headers.Cookie = this.sessionCookie;
    }

    return fetch(`${this.baseUrl}/api/v2/torrents/info`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
  }
}

const QBITTORRENT_COMPLETED_STATES = new Set([
  'uploading',
  'stalledup',
  'queuedup',
  'pausedup',
  'forcedup',
  'checkingup',
]);

export function mapQbittorrentStateToDownloadStatus(
  torrent: Pick<QbittorrentTorrent, 'state' | 'progress'>
): DownloadStatus {
  const normalized = torrent.state.trim().toLowerCase();
  if (torrent.progress >= 0.999 || QBITTORRENT_COMPLETED_STATES.has(normalized)) {
    return 'downloaded';
  }
  return 'downloading';
}

/**
 * Syncs qBittorrent torrent states (`downloading` / `downloaded`) to CineShelf's
 * `user_movies.download_status` in Supabase without downgrading already downloaded items.
 */
export async function syncQbittorrentToSupabase(
  qbClient: QbittorrentClient,
  mediaService: MediaLibraryService
): Promise<number> {
  if (!mediaService.hasSupabaseAuth()) {
    return 0;
  }

  const [torrents, library] = await Promise.all([
    qbClient.getTorrents(),
    mediaService.refreshSupabaseLibrary(),
  ]);

  if (library.length === 0 || torrents.length === 0) {
    return 0;
  }

  const targetByMovieId = new Map<
    string,
    { title: string; current: DownloadStatus; next: DownloadStatus }
  >();

  for (const torrent of torrents) {
    const matched = findMatchingMovie(torrent.name, library);
    if (!matched) {
      continue;
    }

    const nextStatus = mapQbittorrentStateToDownloadStatus(torrent);
    const existing = targetByMovieId.get(matched.id);

    if (existing) {
      if (nextStatus === 'downloaded') {
        existing.next = 'downloaded';
      }
      continue;
    }

    targetByMovieId.set(matched.id, {
      title: matched.movie.title,
      current: matched.download_status,
      next: nextStatus,
    });
  }

  let updatedCount = 0;
  for (const [userMovieId, change] of targetByMovieId.entries()) {
    if (change.current === 'downloaded' && change.next === 'downloading') {
      continue;
    }
    if (change.current === change.next) {
      continue;
    }

    await mediaService.updateMovieDownloadStatus(userMovieId, change.next);
    updatedCount += 1;
    console.log(
      `[qBittorrent Sync] "${change.title}": ${change.current} -> ${change.next}`
    );
  }

  return updatedCount;
}
