import { NextRequest, NextResponse } from 'next/server';
import {
  createTmdbClient,
  isValidDownloadStatus,
  isValidMovieStatus,
  mapTmdbDetailsToMovie,
  TmdbError,
  type DownloadStatus,
  type MovieStatus,
} from '@cineshelf/shared';
import { createClient } from '@/lib/supabase/server';

interface AddToLibraryBody {
  tmdbId?: unknown;
  status?: unknown;
  downloadStatus?: unknown;
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: 'No autorizado. Inicia sesión para añadir películas.' },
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

  let body: AddToLibraryBody;
  try {
    body = (await request.json()) as AddToLibraryBody;
  } catch {
    return NextResponse.json(
      { error: 'El cuerpo de la petición debe ser JSON válido.' },
      { status: 400 }
    );
  }

  const tmdbId =
    typeof body.tmdbId === 'number' &&
    Number.isInteger(body.tmdbId) &&
    body.tmdbId > 0
      ? body.tmdbId
      : null;

  if (!tmdbId) {
    return NextResponse.json(
      { error: 'El campo "tmdbId" debe ser un entero positivo.' },
      { status: 400 }
    );
  }

  let status: MovieStatus = 'pending';
  if (body.status !== undefined) {
    if (!isValidMovieStatus(body.status)) {
      return NextResponse.json(
        { error: 'El campo "status" no es válido.' },
        { status: 400 }
      );
    }
    status = body.status;
  }

  let downloadStatus: DownloadStatus = 'not_requested';
  if (body.downloadStatus !== undefined) {
    if (!isValidDownloadStatus(body.downloadStatus)) {
      return NextResponse.json(
        { error: 'El campo "downloadStatus" no es válido.' },
        { status: 400 }
      );
    }
    downloadStatus = body.downloadStatus;
  }

  try {
    const tmdb = createTmdbClient({ apiKey });
    const details = await tmdb.getMovieDetails(tmdbId);
    const mappedMovie = mapTmdbDetailsToMovie(details);

    const { data: movie, error: movieUpsertError } = await supabase
      .from('movies')
      .upsert(mappedMovie, { onConflict: 'tmdb_id' })
      .select('*')
      .single();

    if (movieUpsertError) {
      return NextResponse.json(
        {
          error: `No se pudo guardar la caché de la película: ${movieUpsertError.message}`,
        },
        { status: 500 }
      );
    }

    const { data: existingUserMovie, error: existingError } = await supabase
      .from('user_movies')
      .select('*')
      .eq('user_id', user.id)
      .eq('tmdb_id', tmdbId)
      .maybeSingle();

    if (existingError) {
      return NextResponse.json(
        {
          error: `No se pudo verificar tu biblioteca: ${existingError.message}`,
        },
        { status: 500 }
      );
    }

    if (existingUserMovie) {
      return NextResponse.json({
        movie,
        userMovie: existingUserMovie,
        alreadyInLibrary: true,
      });
    }

    const { data: insertedUserMovie, error: insertError } = await supabase
      .from('user_movies')
      .insert({
        user_id: user.id,
        tmdb_id: tmdbId,
        status,
        download_status: downloadStatus,
      })
      .select('*')
      .single();

    if (insertError) {
      return NextResponse.json(
        {
          error: `No se pudo añadir la película a tu biblioteca: ${insertError.message}`,
        },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        movie,
        userMovie: insertedUserMovie,
        alreadyInLibrary: false,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof TmdbError) {
      const errorStatus =
        error.status >= 400 && error.status < 600 ? error.status : 502;
      return NextResponse.json(
        {
          error: error.statusMessage
            ? `Error de TMDB: ${error.statusMessage}`
            : 'No se pudo obtener el detalle de la película en TMDB.',
        },
        { status: errorStatus }
      );
    }

    return NextResponse.json(
      { error: 'Error interno al añadir la película a tu biblioteca.' },
      { status: 500 }
    );
  }
}
