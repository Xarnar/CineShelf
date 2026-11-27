import type {
  DownloadStatus,
  MovieStatus,
  RewatchIntent,
  WatchEventType,
} from '../types/movie';

/** UI display metadata (Spanish label and accent hex color) for enum values. */
export interface LabelMetadata {
  label: string;
  color: string;
}

export const MOVIE_STATUS_LABELS: Record<MovieStatus, LabelMetadata> = {
  pending: { label: 'Pendiente', color: '#F59E0B' },
  watched: { label: 'Vista', color: '#10B981' },
  abandoned: { label: 'Abandonada', color: '#EF4444' },
};

export const REWATCH_INTENT_LABELS: Record<RewatchIntent, LabelMetadata> = {
  yes: { label: 'Sí, la volvería a ver', color: '#10B981' },
  neutral: { label: 'Tal vez', color: '#F59E0B' },
  no: { label: 'No', color: '#EF4444' },
};

export const DOWNLOAD_STATUS_LABELS: Record<DownloadStatus, LabelMetadata> = {
  not_requested: { label: 'No solicitada', color: '#6B7280' },
  to_download: { label: 'Por descargar', color: '#3B82F6' },
  downloading: { label: 'Descargando', color: '#F59E0B' },
  downloaded: { label: 'Descargada', color: '#10B981' },
};

export const WATCH_EVENT_LABELS: Record<WatchEventType, LabelMetadata> = {
  watched: { label: 'Vista', color: '#10B981' },
  rewatched: { label: 'Revisionada', color: '#8B5CF6' },
  abandoned: { label: 'Abandonada', color: '#EF4444' },
};

/** Valid half-star rating increments from 0.5 to 5.0. */
export const RATING_STEPS = [
  0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5,
] as const;
