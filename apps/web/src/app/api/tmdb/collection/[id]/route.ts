import { NextRequest, NextResponse } from 'next/server';
import { createTmdbClient, TmdbError } from '@cineshelf/shared';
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
      { error: 'No autorizado. Inicia sesión para ver sagas y colecciones.' },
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
  const collectionId = Number.parseInt(id, 10);

  if (
    !Number.isFinite(collectionId) ||
    collectionId <= 0 ||
    String(collectionId) !== id
  ) {
    return NextResponse.json(
      { error: 'El identificador de colección no es válido.' },
      { status: 400 }
    );
  }

  try {
    const tmdb = createTmdbClient({ apiKey });
    const collection = await tmdb.getCollection(collectionId);
    const sortedParts = [...(collection.parts ?? [])].sort((a, b) => {
      const dateA = a.release_date?.trim() || '9999-12-31';
      const dateB = b.release_date?.trim() || '9999-12-31';
      return dateA.localeCompare(dateB);
    });

    return NextResponse.json({
      ...collection,
      parts: sortedParts,
    });
  } catch (error) {
    if (error instanceof TmdbError) {
      const status =
        error.status >= 400 && error.status < 600 ? error.status : 502;
      return NextResponse.json(
        {
          error: error.statusMessage
            ? `Error de TMDB: ${error.statusMessage}`
            : 'No se pudo obtener la colección en TMDB.',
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
