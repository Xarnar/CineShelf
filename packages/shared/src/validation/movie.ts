import type {
  DownloadStatus,
  MovieStatus,
  RewatchIntent,
  WatchEventType,
} from '../types/movie';

const MOVIE_STATUSES: readonly MovieStatus[] = [
  'pending',
  'watched',
  'abandoned',
];

const REWATCH_INTENTS: readonly RewatchIntent[] = ['yes', 'neutral', 'no'];

/** Ordered progression of download states. */
export const DOWNLOAD_STATUS_FLOW: readonly DownloadStatus[] = [
  'not_requested',
  'to_download',
  'downloading',
  'downloaded',
];

const WATCH_EVENT_TYPES: readonly WatchEventType[] = [
  'watched',
  'rewatched',
  'abandoned',
];

/** Validates a half-star rating between 0.5 and 5.0 inclusive. */
export function isValidRating(rating: unknown): rating is number {
  if (typeof rating !== 'number' || !Number.isFinite(rating)) {
    return false;
  }
  if (rating < 0.5 || rating > 5.0) {
    return false;
  }
  return Math.round(rating * 2) === rating * 2;
}

/** Type guard for `MovieStatus`. */
export function isValidMovieStatus(status: unknown): status is MovieStatus {
  return (
    typeof status === 'string' &&
    (MOVIE_STATUSES as readonly string[]).includes(status)
  );
}

/** Type guard for `RewatchIntent`. */
export function isValidRewatchIntent(intent: unknown): intent is RewatchIntent {
  return (
    typeof intent === 'string' &&
    (REWATCH_INTENTS as readonly string[]).includes(intent)
  );
}

/** Type guard for `DownloadStatus`. */
export function isValidDownloadStatus(
  status: unknown
): status is DownloadStatus {
  return (
    typeof status === 'string' &&
    (DOWNLOAD_STATUS_FLOW as readonly string[]).includes(status)
  );
}

/** Type guard for `WatchEventType`. */
export function isValidWatchEventType(
  eventType: unknown
): eventType is WatchEventType {
  return (
    typeof eventType === 'string' &&
    (WATCH_EVENT_TYPES as readonly string[]).includes(eventType)
  );
}

/** Returns the next download status in the linear progression, capping at `'downloaded'`. */
export function getNextDownloadStatus(current: DownloadStatus): DownloadStatus {
  const index = DOWNLOAD_STATUS_FLOW.indexOf(current);
  if (index === -1 || index >= DOWNLOAD_STATUS_FLOW.length - 1) {
    return 'downloaded';
  }
  return DOWNLOAD_STATUS_FLOW[index + 1] ?? 'downloaded';
}
