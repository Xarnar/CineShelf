import { redirect } from 'next/navigation';
import type { MovieList, UserMovieWithDetails } from '@cineshelf/shared';
import { ListsClient, type MovieListWithCount } from '@/components/ListsClient';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

interface RawListRow extends MovieList {
  list_items?: Array<{ count: number | null }> | null;
}

export default async function ListsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const [listsResult, libraryResult] = await Promise.all([
    supabase
      .from('lists')
      .select('*, list_items(count)')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false }),
    supabase
      .from('user_movies')
      .select('*, movie:movies(*)')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false }),
  ]);

  const lists: MovieListWithCount[] = (
    (listsResult.data ?? []) as RawListRow[]
  ).map(({ list_items, ...list }) => ({
    ...list,
    item_count: list_items?.[0]?.count ?? 0,
  }));

  const libraryMovies: UserMovieWithDetails[] = (
    (libraryResult.data ?? []) as Array<
      UserMovieWithDetails & { movie: UserMovieWithDetails['movie'] | null }
    >
  ).filter((entry): entry is UserMovieWithDetails => entry.movie !== null);

  return (
    <ListsClient
      userId={user.id}
      initialLists={lists}
      libraryMovies={libraryMovies}
      loadError={
        listsResult.error
          ? 'No se pudieron cargar tus listas. Inténtalo de nuevo.'
          : null
      }
    />
  );
}
