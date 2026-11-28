import { NextRequest, NextResponse } from 'next/server';
import {
  createTmdbClient,
  mapTmdbDetailsToMovie,
  TmdbError,
} from '@cineshelf/shared';
import { createClient } from '@/lib/supabase/server';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: 'No autorizado. Inicia sesión para ver detalles de películas.' },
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

  const { id } = await context.params;
  const tmdbId = Number.parseInt(id, 10);

  if (!Number.isFinite(tmdbId) || tmdbId <= 0 || String(tmdbId) !== id) {
    return NextResponse.json(
      { error: 'El identificador de película no es válido.' },
      { status: 400 }
    );
  }

  try {
    const tmdb = createTmdbClient({ apiKey });
    const details = await tmdb.getMovieDetails(tmdbId);
    const mappedMovie = mapTmdbDetailsToMovie(details);
    return NextResponse.json(mappedMovie);
  } catch (error) {
    if (error instanceof TmdbError) {
      const status =
        error.status >= 400 && error.status < 600 ? error.status : 502;
      return NextResponse.json(
        {
          error: error.statusMessage
            ? `Error de TMDB: ${error.statusMessage}`
            : 'No se pudo obtener el detalle de la película en TMDB.',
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
