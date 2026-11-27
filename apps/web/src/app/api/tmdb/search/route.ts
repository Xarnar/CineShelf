import { NextRequest, NextResponse } from 'next/server';
import { createTmdbClient, TmdbError } from '@cineshelf/shared';
import { createClient } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: 'No autorizado. Inicia sesión para buscar películas.' },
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
  const query = searchParams.get('query')?.trim() ?? '';
  const rawPage = searchParams.get('page') ?? '1';
  const parsedPage = Number.parseInt(rawPage, 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  if (!query) {
    return NextResponse.json(
      { error: 'El parámetro "query" es obligatorio.' },
      { status: 400 }
    );
  }

  try {
    const tmdb = createTmdbClient({ apiKey });
    const results = await tmdb.searchMovies(query, page);
    return NextResponse.json(results);
  } catch (error) {
    if (error instanceof TmdbError) {
      const status = error.status >= 400 && error.status < 600 ? error.status : 502;
      return NextResponse.json(
        {
          error: error.statusMessage
            ? `Error de TMDB: ${error.statusMessage}`
            : 'No se pudo completar la búsqueda en TMDB.',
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
