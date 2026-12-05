export type {
  DownloadStatus,
  ListItem,
  Movie,
  MovieGenre,
  MovieList,
  MovieStatus,
  RewatchIntent,
  UserMovie,
  UserMovieWithDetails,
  WatchEventType,
  WatchHistoryEntry,
} from './types/movie';

export {
  DOWNLOAD_STATUS_LABELS,
  MOVIE_STATUS_LABELS,
  RATING_STEPS,
  REWATCH_INTENT_LABELS,
  WATCH_EVENT_LABELS,
} from './constants/labels';
export type { LabelMetadata } from './constants/labels';

export {
  DOWNLOAD_STATUS_FLOW,
  getNextDownloadStatus,
  isValidDownloadStatus,
  isValidMovieStatus,
  isValidRating,
  isValidRewatchIntent,
  isValidWatchEventType,
} from './validation/movie';

export {
  createTmdbClient,
  getTmdbImageUrl,
  mapTmdbDetailsToMovie,
  TmdbError,
} from './tmdb';

export type {
  TmdbCastMember,
  TmdbClient,
  TmdbClientConfig,
  TmdbCollection,
  TmdbCollectionPart,
  TmdbCredits,
  TmdbCrewMember,
  TmdbDiscoverParams,
  TmdbImageSize,
  TmdbKeyword,
  TmdbKeywordsResponse,
  TmdbMovieDetails,
  TmdbMovieSearchResult,
  TmdbPaginatedResponse,
  TmdbPersonMovieCredit,
  TmdbPersonMovieCredits,
  TmdbPersonSearchResult,
} from './tmdb';

export {
  extractAvailableGenres,
  filterMoviesForPicker,
  pickRandomMovie,
} from './picker';
export type { RandomPickResult, RandomPickerFilters } from './picker';

export { computeDashboardStats } from './stats';
export type {
  DashboardStats,
  GenreCountStat,
  GenreRatingStat,
} from './stats';

export {
  buildFallbackExplanation,
  buildTasteProfile,
  getExcludedTmdbIds,
} from './recommendations';
export type { TasteProfile } from './recommendations';

export { buildSuggestedLists } from './lists';
export type { SuggestedList } from './lists';

export type {
  LocalDirectoryEntry,
  LocalDirectoryListing,
  LocalMediaFile,
  MatchedMovieMedia,
  TorrentProgressItem,
  TorrentsStatusResponse,
  VlcCommandRequest,
  VlcPlaybackState,
  VlcPlaybackStatus,
  VlcTrack,
  WindowsDisplayMode,
  WindowsDisplayRequest,
  WindowsPowerAction,
  WindowsPowerRequest,
} from './types/vlc';

export {
  findMatchingMovie,
  normalizeText,
  parseTorrentTitleAndYear,
} from './media/matcher';
export type { ParsedTorrentInfo } from './media/matcher';
