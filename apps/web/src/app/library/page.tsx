import { redirect } from 'next/navigation';
import type { UserMovieWithDetails } from '@cineshelf/shared';
import { LibraryClient } from '@/components/LibraryClient';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function LibraryPage() {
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
      initialItems={items}
      loadError={error ? 'No se pudo cargar tu biblioteca. Inténtalo de nuevo.' : null}
    />
  );
}
