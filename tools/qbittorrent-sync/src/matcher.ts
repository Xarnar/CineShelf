import type { DownloadStatus } from '@cineshelf/shared';

export {
  findMatchingMovie,
  normalizeText,
  parseTorrentTitleAndYear,
} from '@cineshelf/shared/media/matcher';
export type { ParsedTorrentInfo } from '@cineshelf/shared/media/matcher';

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
