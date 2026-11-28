import type { UserMovieWithDetails } from '@cineshelf/shared';
import { supabase } from './supabase';

/**
 * Fetches the authenticated user's personal library joined with cached TMDB movie metadata.
 */
export async function fetchUserLibrary(
  userId: string
): Promise<UserMovieWithDetails[]> {
  const { data, error } = await supabase
    .from('user_movies')
    .select('*, movie:movies(*)')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  const rows = (data ?? []) as Array<
    Omit<UserMovieWithDetails, 'movie'> & { movie: UserMovieWithDetails['movie'] | null }
  >;

  return rows.filter(
    (row): row is UserMovieWithDetails => row.movie !== null
  );
}

/**
 * Formats a runtime in minutes into a compact Spanish string (e.g. `1h 45m`).
 */
export function formatRuntime(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) {
    return '—';
  }
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours === 0) {
    return `${mins} min`;
  }
  if (mins === 0) {
    return `${hours}h`;
  }
  return `${hours}h ${mins}m`;
}
