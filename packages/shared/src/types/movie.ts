/** Genre metadata cached from TMDB. */
export interface MovieGenre {
  id: number;
  name: string;
}

/** Tracking status of a movie in a user's personal library. */
export type MovieStatus = 'pending' | 'watched' | 'abandoned';

/** Whether the user intends to rewatch a movie. */
export type RewatchIntent = 'yes' | 'neutral' | 'no';

/** Manual or automated download status for a user's movie. */
export type DownloadStatus =
  | 'not_requested'
  | 'to_download'
  | 'downloading'
  | 'downloaded';

/** Event types recorded in chronological watch history. */
export type WatchEventType = 'watched' | 'rewatched' | 'abandoned';

/** Cached TMDB movie metadata stored in the `movies` table. */
export interface Movie {
  tmdb_id: number;
  title: string;
  original_title: string | null;
  overview: string | null;
  poster_path: string | null;
  backdrop_path: string | null;
  release_year: number | null;
  runtime: number | null;
  genres: MovieGenre[];
  keywords: string[];
  director: string | null;
  vote_average: number | null;
  updated_at: string;
  cast_members?: string[] | null;
  collection_id?: number | null;
  collection_name?: string | null;
  release_date?: string | null;
}

/** Personal library and tracking record stored in `user_movies`. */
export interface UserMovie {
  id: string;
  user_id: string;
  tmdb_id: number;
  status: MovieStatus;
  rating: number | null;
  rewatch_intent: RewatchIntent | null;
  download_status: DownloadStatus;
  notes: string | null;
  watched_at: string | null;
  rewatch_count: number;
  created_at: string;
  updated_at: string;
}

/** User library entry joined with its cached TMDB movie metadata. */
export interface UserMovieWithDetails extends UserMovie {
  movie: Movie;
}

/** Chronological watch/rewatch/abandonment event stored in `watch_history`. */
export interface WatchHistoryEntry {
  id: string;
  user_id: string;
  user_movie_id: string;
  tmdb_id: number;
  event_type: WatchEventType;
  rating_at_time: number | null;
  notes: string | null;
  watched_at: string;
  created_at: string;
}

/** Custom user-curated list stored in `lists`. */
export interface MovieList {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  icon: string | null;
  created_at: string;
  updated_at: string;
}

/** Ordered movie reference inside a custom list stored in `list_items`. */
export interface ListItem {
  id: string;
  list_id: string;
  user_movie_id: string;
  position: number;
  added_at: string;
}
