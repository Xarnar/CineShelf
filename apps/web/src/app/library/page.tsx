import { redirect } from 'next/navigation';
import {
  isValidDownloadStatus,
  isValidMovieStatus,
  type DownloadStatus,
  type MovieStatus,
  type UserMovieWithDetails,
} from '@cineshelf/shared';
import { LibraryClient } from '@/components/LibraryClient';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

interface LibraryPageProps {
  searchParams: Promise<{ status?: string; download?: string }>;
}

export default async function LibraryPage({ searchParams }: LibraryPageProps) {
  const params = await searchParams;
  const initialStatus: 'all' | MovieStatus =
    params.status && isValidMovieStatus(params.status) ? params.status : 'all';
  const initialDownloadStatus: 'all' | DownloadStatus =
    params.download && isValidDownloadStatus(params.download)
      ? params.download
      : 'all';

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const { data, error } = await supabase
    .from('user_movies')
    .select('*, movie:movies(*)')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false });

  const items = ((data ?? []) as Array<UserMovieWithDetails & { movie: UserMovieWithDetails['movie'] | null }>)
    .filter((entry): entry is UserMovieWithDetails => entry.movie !== null);

  return (
    <LibraryClient
      userId={user.id}
      initialItems={items}
      initialStatus={initialStatus}
      initialDownloadStatus={initialDownloadStatus}
      loadError={error ? 'No se pudo cargar tu biblioteca. Inténtalo de nuevo.' : null}
    />
  );
}
