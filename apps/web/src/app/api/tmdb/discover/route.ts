import { NextRequest, NextResponse } from 'next/server';
import {
  createTmdbClient,
  TmdbError,
  type TmdbDiscoverParams,
} from '@cineshelf/shared';
import { createClient } from '@/lib/supabase/server';

function parseOptionalVote(value: string | null): number | undefined {
  if (!value) {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  const parsed = Number.parseFloat(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10) {
    return undefined;
  }
  return parsed;
}

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: 'No autorizado. Inicia sesión para explorar películas.' },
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

  const { searchParams } = new URL(request.url);
  const rawGenreId = searchParams.get('genreId')?.trim();
  const minVote = parseOptionalVote(searchParams.get('minVote'));
  const maxVote = parseOptionalVote(searchParams.get('maxVote'));
  const rawPage = searchParams.get('page') ?? '1';
  const parsedPage = Number.parseInt(rawPage, 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  const discoverParams: TmdbDiscoverParams = {
    sort_by: 'popularity.desc',
    'vote_count.gte': 50,
    page,
  };

  if (rawGenreId && rawGenreId !== 'all') {
    discoverParams.with_genres = rawGenreId;
  }

  if (minVote !== undefined) {
    discoverParams['vote_average.gte'] = minVote;
  }

  if (maxVote !== undefined) {
    discoverParams['vote_average.lte'] = maxVote;
  }

  try {
    const tmdb = createTmdbClient({ apiKey });
    const results = await tmdb.discoverMovies(discoverParams);
    return NextResponse.json(results);
  } catch (error) {
    if (error instanceof TmdbError) {
      const status =
        error.status >= 400 && error.status < 600 ? error.status : 502;
      return NextResponse.json(
        {
          error: error.statusMessage
            ? `Error de TMDB: ${error.statusMessage}`
            : 'No se pudo completar la exploración en TMDB.',
        },
        { status }
      );
    }

    return NextResponse.json(
      { error: 'Error interno al consultar TMDB.' },
      { status: 500 }
    );
  }
}
