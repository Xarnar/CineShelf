import { redirect } from 'next/navigation';
import { Search } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { SearchMoviesClient } from '@/components/SearchMoviesClient';

export const dynamic = 'force-dynamic';

export default async function SearchPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const { data: userMovies } = await supabase
    .from('user_movies')
    .select('tmdb_id')
    .eq('user_id', user.id);

  const initialLibraryTmdbIds = (userMovies ?? []).map(
    (entry: { tmdb_id: number }) => entry.tmdb_id
  );

  return (
    <div className="space-y-6 py-2">
      <header className="space-y-2">
        <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
          <Search className="h-3.5 w-3.5" />
          <span>Catálogo TMDB</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
          Buscar películas
        </h1>
        <p className="text-sm text-zinc-400">
          Encuentra cualquier película en TMDB y añádela a tu biblioteca para
          hacer seguimiento, puntuarla o gestionar su descarga.
        </p>
      </header>

      <SearchMoviesClient initialLibraryTmdbIds={initialLibraryTmdbIds} />
    </div>
  );
}
