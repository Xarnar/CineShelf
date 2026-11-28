import { NextResponse } from 'next/server';
import { createTmdbClient, mapTmdbDetailsToMovie } from '@cineshelf/shared';
import { createClient } from '@/lib/supabase/server';

const BACKFILL_BATCH_SIZE = 15;

interface BackfillMovieRow {
  tmdb_id: number;
  release_date: string | null;
  cast_members: string[] | null;
}

interface UserMovieBackfillRow {
  movie: BackfillMovieRow | BackfillMovieRow[] | null;
}

function extractMovie(
  movie: UserMovieBackfillRow['movie']
): BackfillMovieRow | null {
  if (!movie) return null;
  return Array.isArray(movie) ? (movie[0] ?? null) : movie;
}

function needsBackfill(movie: BackfillMovieRow): boolean {
  return movie.release_date == null;
}

export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: 'No autorizado. Inicia sesión para sincronizar tu biblioteca.' },
      { status: 401 }
    );
  }

  const apiKey = process.env.TMDB_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          'Falta configurar TMDB_API_KEY en las variables de entorno del servidor.',
      },
      { status: 500 }
    );
  }

  const { data, error: queryError } = await supabase
    .from('user_movies')
    .select('movie:movies(tmdb_id, release_date, cast_members)')
    .eq('user_id', user.id);

  if (queryError) {
    return NextResponse.json(
      {
        error: `No se pudo consultar tu biblioteca: ${queryError.message}`,
      },
      { status: 500 }
    );
  }

  const rows = (data ?? []) as UserMovieBackfillRow[];
  const pendingByTmdbId = new Map<number, BackfillMovieRow>();

  for (const row of rows) {
    const movie = extractMovie(row.movie);
    if (movie && needsBackfill(movie) && !pendingByTmdbId.has(movie.tmdb_id)) {
      pendingByTmdbId.set(movie.tmdb_id, movie);
    }
  }

  const pending = Array.from(pendingByTmdbId.values());
  const batch = pending.slice(0, BACKFILL_BATCH_SIZE);

  if (batch.length === 0) {
    return NextResponse.json({
      updated: 0,
      remaining: 0,
    });
  }

  const tmdb = createTmdbClient({ apiKey });
  let updatedCount = 0;

  for (const item of batch) {
    try {
      const details = await tmdb.getMovieDetails(item.tmdb_id);
      const mapped = mapTmdbDetailsToMovie(details);

      const { error: updateError } = await supabase
        .from('movies')
        .update({
          cast_members: mapped.cast_members ?? [],
          collection_id: mapped.collection_id ?? null,
          collection_name: mapped.collection_name ?? null,
          release_date: mapped.release_date ?? '',
        })
        .eq('tmdb_id', item.tmdb_id);

      if (!updateError) {
        updatedCount += 1;
      }
    } catch {
      // Continuar con el resto del lote si una película falla en TMDB
    }
  }

  return NextResponse.json({
    updated: updatedCount,
    remaining: Math.max(0, pending.length - batch.length),
  });
}
