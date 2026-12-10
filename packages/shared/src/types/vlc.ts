/** Audio or subtitle track exposed by VLC's HTTP interface. */
export interface VlcTrack {
  id: number;
  name: string;
  language?: string | null;
  selected: boolean;
}

/** VLC playback transport state. */
export type VlcPlaybackState = 'playing' | 'paused' | 'stopped';

/** Live playback status reported by the local VLC remote agent. */
export interface VlcPlaybackStatus {
  connected: boolean;
  vlcRunning: boolean;
  state: VlcPlaybackState;
  title: string | null;
  filename: string | null;
  timeSeconds: number;
  durationSeconds: number;
  /** Normalized playback progress between 0 and 1. */
  position: number;
  /** Volume percentage between 0 and 200 (100 = standard, up to 200% boost). */
  volume: number;
  muted: boolean;
  fullscreen: boolean;
  /** Playback speed multiplier (e.g. 1.0, 1.25, 1.5). */
  rate: number;
  /** Audio synchronization delay in seconds. */
  audioDelaySeconds: number;
  /** Subtitle synchronization delay in seconds. */
  subtitleDelaySeconds: number;
  audioTracks: VlcTrack[];
  subtitleTracks: VlcTrack[];
  matchedTmdbId?: number | null;
}

/** Local video or subtitle file discovered on the host PC. */
export interface LocalMediaFile {
  id: string;
  name: string;
  path: string;
  relativePath: string;
  directory: string;
  extension: string;
  sizeBytes: number;
  modifiedAt: string;
  subtitleFiles?: string[];
}

/** A local media file matched to a movie in the user's CineShelf library. */
export interface MatchedMovieMedia {
  tmdbId: number;
  userMovieId?: string | null;
  title: string;
  originalTitle?: string | null;
  releaseYear?: number | null;
  posterPath?: string | null;
  file: LocalMediaFile;
}

/** Subdirectory entry inside a local media directory listing. */
export interface LocalDirectoryEntry {
  name: string;
  path: string;
}

/** Directory browser response returned by the local VLC remote agent. */
export interface LocalDirectoryListing {
  currentPath: string;
  parentPath: string | null;
  roots: string[];
  directories: LocalDirectoryEntry[];
  files: LocalMediaFile[];
  subtitles?: LocalMediaFile[];
}

/** Supported command payloads sent to the local VLC remote agent. */
export type VlcCommandRequest =
  | { action: 'play_file'; path: string; fullscreen?: boolean }
  | { action: 'play' }
  | { action: 'pause' }
  | { action: 'toggle_pause' }
  | { action: 'stop' }
  | { action: 'close_vlc' }
  | { action: 'seek'; seconds: number; relative?: boolean }
  | { action: 'seek_position'; position: number }
  | { action: 'set_volume'; volume: number }
  | { action: 'toggle_mute' }
  | { action: 'set_mute'; muted: boolean }
  | { action: 'toggle_fullscreen' }
  | { action: 'set_fullscreen'; fullscreen: boolean }
  | { action: 'set_rate'; rate: number }
  | { action: 'set_audio_track'; trackId: number }
  | { action: 'set_subtitle_track'; trackId: number }
  | { action: 'add_subtitle'; path: string }
  | { action: 'set_audio_delay'; seconds: number }
  | { action: 'set_subtitle_delay'; seconds: number };

/** Windows display projection modes mapped to `displayswitch.exe`. */
export type WindowsDisplayMode = 'external' | 'extend' | 'internal' | 'clone';

/** Windows power management actions exposed by the local remote agent. */
export type WindowsPowerAction = 'suspend' | 'shutdown' | 'abort_shutdown';

/** Request payload for switching Windows display mode. */
export interface WindowsDisplayRequest {
  mode: WindowsDisplayMode;
}

/** Request payload for triggering or cancelling a Windows power action. */
export interface WindowsPowerRequest {
  action: WindowsPowerAction;
  delaySeconds?: number;
}

/** Live qBittorrent download item exposed by the local VLC remote agent. */
export interface TorrentProgressItem {
  hash: string;
  name: string;
  state: string;
  /** Normalized download progress between 0 and 1. */
  progress: number;
  sizeBytes: number;
  downloadSpeedBytesPerSec: number;
  etaSeconds: number;
  matchedTmdbId?: number | null;
  matchedTitle?: string | null;
}

/** Response payload for `GET /torrents` on the local VLC remote agent. */
export interface TorrentsStatusResponse {
  enabled: boolean;
  torrents: TorrentProgressItem[];
  error?: string | null;
}
