import { redirect } from 'next/navigation';
import {
  HistoryClient,
  type WatchHistoryWithMovie,
} from '@/components/HistoryClient';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function HistoryPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const { data, error } = await supabase
    .from('watch_history')
    .select('*, movie:movies(*)')
    .eq('user_id', user.id)
    .order('watched_at', { ascending: false });

  const entries = (
    (data ?? []) as Array<
      WatchHistoryWithMovie & { movie: WatchHistoryWithMovie['movie'] | null }
    >
  ).filter((entry): entry is WatchHistoryWithMovie => entry.movie !== null);

  return (
    <HistoryClient
      userId={user.id}
      initialEntries={entries}
      loadError={
        error ? 'No se pudo cargar tu historial. Inténtalo de nuevo.' : null
      }
    />
  );
}
