import { notFound, redirect } from 'next/navigation';
import type { ListItem, MovieList, UserMovieWithDetails } from '@cineshelf/shared';
import {
  ListDetailClient,
  type ListItemWithDetails,
} from '@/components/ListDetailClient';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

interface ListDetailPageProps {
  params: Promise<{ id: string }>;
}

interface RawListItemRow extends ListItem {
  user_movie:
    | (UserMovieWithDetails & { movie: UserMovieWithDetails['movie'] | null })
    | null;
}

export default async function ListDetailPage({ params }: ListDetailPageProps) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const { data: listData, error: listError } = await supabase
    .from('lists')
    .select('*')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();

  if (listError) {
    return (
      <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
        No se pudo cargar la lista. Inténtalo de nuevo.
      </div>
    );
  }

  if (!listData) {
    notFound();
  }

  const [itemsResult, libraryResult] = await Promise.all([
    supabase
      .from('list_items')
      .select('id, list_id, user_movie_id, position, added_at, user_movie:user_movies(*, movie:movies(*))')
      .eq('list_id', id)
      .order('position', { ascending: true })
      .order('added_at', { ascending: true }),
    supabase
      .from('user_movies')
      .select('*, movie:movies(*)')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false }),
  ]);

  const items: ListItemWithDetails[] = (
    (itemsResult.data ?? []) as unknown as RawListItemRow[]
  ).filter(
    (entry): entry is ListItemWithDetails =>
      entry.user_movie !== null && entry.user_movie.movie !== null
  );

  const libraryMovies: UserMovieWithDetails[] = (
    (libraryResult.data ?? []) as Array<
      UserMovieWithDetails & { movie: UserMovieWithDetails['movie'] | null }
    >
  ).filter((entry): entry is UserMovieWithDetails => entry.movie !== null);

  return (
    <ListDetailClient
      userId={user.id}
      initialList={listData as MovieList}
      initialItems={items}
      libraryMovies={libraryMovies}
      loadError={
        itemsResult.error || libraryResult.error
          ? 'Algunos datos de la lista no se pudieron cargar por completo.'
          : null
      }
    />
  );
}
