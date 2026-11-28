import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Film, Library, Search } from 'lucide-react';
import {
  createTmdbClient,
  mapTmdbDetailsToMovie,
  type Movie,
  type UserMovieWithDetails,
  type WatchHistoryEntry,
} from '@cineshelf/shared';
import { MovieDetailClient } from '@/components/MovieDetailClient';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

interface MoviePageProps {
  params: Promise<{ id: string }>;
}

function NotInLibraryView() {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-16 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/20">
        <Film className="h-7 w-7" />
      </div>
      <h1 className="mt-4 text-xl font-bold text-zinc-100">
        Esta película no está en tu biblioteca
      </h1>
      <p className="mt-2 max-w-md text-sm text-zinc-400">
        No encontramos esta película en tu colección personal. Búscala en TMDB
        para añadirla o vuelve a tu biblioteca.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/search"
          className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400"
        >
          <Search className="h-4 w-4" />
          <span>Buscar en TMDB</span>
        </Link>
        <Link
          href="/library"
          className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-5 py-2.5 text-sm font-medium text-zinc-200 transition-colors hover:border-amber-500/40 hover:text-amber-300"
        >
          <Library className="h-4 w-4" />
          <span>Ir a mi biblioteca</span>
        </Link>
      </div>
    </div>
  );
}

export default async function MovieDetailPage({ params }: MoviePageProps) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const { id } = await params;
  const tmdbId = Number.parseInt(id, 10);

  if (!Number.isFinite(tmdbId) || tmdbId <= 0 || String(tmdbId) !== id) {
    return <NotInLibraryView />;
  }

  const { data: userMovieData } = await supabase
    .from('user_movies')
    .select('*, movie:movies(*)')
    .eq('user_id', user.id)
    .eq('tmdb_id', tmdbId)
    .maybeSingle();

  const typedUserMovie = userMovieData as
    | (UserMovieWithDetails & { movie: UserMovieWithDetails['movie'] | null })
    | null;

  if (!typedUserMovie || !typedUserMovie.movie) {
    const apiKey = process.env.TMDB_API_KEY?.trim();
    if (!apiKey) {
      return <NotInLibraryView />;
    }

    try {
      const tmdb = createTmdbClient({ apiKey });
      const details = await tmdb.getMovieDetails(tmdbId);
      const previewMovie: Movie = {
        ...mapTmdbDetailsToMovie(details),
        updated_at: new Date().toISOString(),
      };

      return (
        <MovieDetailClient
          initialUserMovie={null}
          previewMovie={previewMovie}
          initialHistory={[]}
        />
      );
    } catch {
      return <NotInLibraryView />;
    }
  }

  const { data: historyData } = await supabase
    .from('watch_history')
    .select('*')
    .eq('user_id', user.id)
    .eq('tmdb_id', tmdbId)
    .order('watched_at', { ascending: false })
    .order('created_at', { ascending: false });

  return (
    <MovieDetailClient
      initialUserMovie={typedUserMovie}
      initialHistory={(historyData ?? []) as WatchHistoryEntry[]}
    />
  );
}
