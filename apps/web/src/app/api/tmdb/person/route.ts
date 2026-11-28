import { NextRequest, NextResponse } from 'next/server';
import {
  createTmdbClient,
  TmdbError,
  type TmdbPersonMovieCredit,
} from '@cineshelf/shared';
import { createClient } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: 'No autorizado. Inicia sesión para buscar personas.' },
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
  const rawPersonId = searchParams.get('personId')?.trim() ?? '';

  if (!query && !rawPersonId) {
    return NextResponse.json(
      { error: 'El parámetro "query" o "personId" es obligatorio.' },
      { status: 400 }
    );
  }

  try {
    const tmdb = createTmdbClient({ apiKey });

    if (rawPersonId) {
      const personId = Number.parseInt(rawPersonId, 10);
      if (!Number.isFinite(personId) || personId <= 0) {
        return NextResponse.json(
          { error: 'El parámetro "personId" debe ser un entero positivo.' },
          { status: 400 }
        );
      }

      const credits = await tmdb.getPersonMovieCredits(personId);
      const seenIds = new Set<number>();
      const uniqueCast: TmdbPersonMovieCredit[] = [];

      for (const item of credits.cast ?? []) {
        if (!seenIds.has(item.id)) {
          seenIds.add(item.id);
          uniqueCast.push(item);
        }
      }

      uniqueCast.sort((a, b) => {
        const dateCompare = (b.release_date || '').localeCompare(
          a.release_date || ''
        );
        if (dateCompare !== 0) {
          return dateCompare;
        }
        return (b.vote_average ?? 0) - (a.vote_average ?? 0);
      });

      return NextResponse.json({ cast: uniqueCast });
    }

    const rawPage = searchParams.get('page') ?? '1';
    const parsedPage = Number.parseInt(rawPage, 10);
    const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

    const response = await tmdb.searchPeople(query, page);
    return NextResponse.json({ results: response.results });
  } catch (error) {
    if (error instanceof TmdbError) {
      const status =
        error.status >= 400 && error.status < 600 ? error.status : 502;
      return NextResponse.json(
        {
          error: error.statusMessage
            ? `Error de TMDB: ${error.statusMessage}`
            : 'No se pudo completar la consulta de personas en TMDB.',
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
