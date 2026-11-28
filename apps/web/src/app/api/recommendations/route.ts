import { NextResponse } from 'next/server';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import {
  buildFallbackExplanation,
  buildTasteProfile,
  createTmdbClient,
  getExcludedTmdbIds,
  TmdbError,
  type TasteProfile,
  type TmdbMovieSearchResult,
  type UserMovieWithDetails,
} from '@cineshelf/shared';
import { createClient } from '@/lib/supabase/server';

const MAX_CANDIDATES = 10;
const MAX_RECOMMENDATIONS = 6;

const TMDB_GENRE_NAMES_ES: Record<number, string> = {
  28: 'Acción',
  12: 'Aventura',
  16: 'Animación',
  35: 'Comedia',
  80: 'Crimen',
  99: 'Documental',
  18: 'Drama',
  10751: 'Familia',
  14: 'Fantasía',
  36: 'Historia',
  27: 'Terror',
  10402: 'Música',
  9648: 'Misterio',
  10749: 'Romance',
  878: 'Ciencia ficción',
  10770: 'Película de TV',
  53: 'Suspense',
  10752: 'Bélica',
  37: 'Western',
};

export interface RecommendationItem {
  tmdb_id: number;
  title: string;
  release_year: number | null;
  poster_path: string | null;
  overview: string | null;
  vote_average: number | null;
  genres: string[];
  explanation: string;
}

interface CandidateWithGenres {
  movie: TmdbMovieSearchResult;
  genres: string[];
}

interface GeminiRecommendationEntry {
  tmdb_id?: unknown;
  explanation?: unknown;
}

interface GeminiResponsePayload {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
}

function extractReleaseYear(releaseDate: string | null | undefined): number | null {
  if (!releaseDate || releaseDate.length < 4) {
    return null;
  }
  const yearStr = releaseDate.slice(0, 4);
  if (!/^\d{4}$/.test(yearStr)) {
    return null;
  }
  const parsed = Number.parseInt(yearStr, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function resolveCandidateGenres(
  genreIds: number[],
  libraryGenreMap: Map<number, string>
): string[] {
  const names: string[] = [];
  for (const id of genreIds) {
    const name = libraryGenreMap.get(id) ?? TMDB_GENRE_NAMES_ES[id];
    if (name && !names.includes(name)) {
      names.push(name);
    }
  }
  return names;
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }
  return trimmed;
}

async function generateGeminiExplanations(
  apiKey: string,
  profile: TasteProfile,
  candidates: CandidateWithGenres[]
): Promise<Map<number, string> | null> {
  const promptPayload = {
    perfil_usuario: {
      generos_favoritos: profile.topGenres.map((g) => g.name),
      directores_favoritos: profile.topDirectors,
      temas_clave: profile.topKeywords,
      peliculas_mejor_puntuadas: profile.favoriteMovies.slice(0, 5),
    },
    candidatos: candidates.map(({ movie, genres }) => ({
      tmdb_id: movie.id,
      titulo: movie.title,
      anio: extractReleaseYear(movie.release_date),
      generos: genres,
      sinopsis: movie.overview,
      puntuacion_tmdb: movie.vote_average,
    })),
  };

  const prompt = [
    'Eres el curador personal de CineShelf.',
    'A partir del perfil de gustos del usuario y la lista de películas candidatas, selecciona hasta 6 películas que mejor encajen con sus gustos.',
    'Para cada película seleccionada, redacta una explicación breve (1 o 2 frases), natural y cercana en español (ejemplo: "Te recomiendo esta porque combina suspense, comedia negra y el ritmo ágil de Scorsese...").',
    'REGLA ESTRICTA ANTI-SPOILERS: Basa tu explicación ÚNICAMENTE en la premisa inicial (la sinopsis proporcionada), el tono, la atmósfera, el estilo visual, el ritmo o el género. NUNCA reveles giros de trama, finales, identidades ocultas, alucinaciones ni secretos psicológicos que no aparezcan explícitamente en la sinopsis oficial.',
    'Responde únicamente con JSON válido usando exactamente este formato:',
    '{"recommendations":[{"tmdb_id":123,"explanation":"..."}]}',
    '',
    `Datos:\n${JSON.stringify(promptPayload)}`,
  ].join('\n');

  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [{ text: prompt }],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.7,
      },
    }),
  });

  if (!response.ok) {
    console.error(`[recommendations] Gemini (${model}) respondió ${response.status}`);
    return null;
  }

  const data = (await response.json()) as GeminiResponsePayload;
  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonCodeFences(rawText));
  } catch {
    return null;
  }

  const entries = Array.isArray(parsed)
    ? (parsed as GeminiRecommendationEntry[])
    : typeof parsed === 'object' &&
        parsed !== null &&
        'recommendations' in parsed &&
        Array.isArray((parsed as { recommendations?: unknown }).recommendations)
      ? ((parsed as { recommendations: GeminiRecommendationEntry[] })
          .recommendations)
      : null;

  if (!entries) {
    return null;
  }

  const validCandidateIds = new Set(candidates.map((c) => c.movie.id));
  const explanations = new Map<number, string>();

  for (const entry of entries) {
    if (
      typeof entry.tmdb_id === 'number' &&
      validCandidateIds.has(entry.tmdb_id) &&
      typeof entry.explanation === 'string' &&
      entry.explanation.trim().length > 0 &&
      !explanations.has(entry.tmdb_id)
    ) {
      explanations.set(entry.tmdb_id, entry.explanation.trim());
    }
    if (explanations.size >= MAX_RECOMMENDATIONS) {
      break;
    }
  }

  return explanations.size > 0 ? explanations : null;
}

export async function GET(request: Request) {
  const authHeader = request.headers.get('authorization');
  const bearerToken = authHeader?.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : null;

  let supabase;
  let user = null;

  if (bearerToken) {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

    if (!supabaseUrl || !supabaseAnonKey) {
      return NextResponse.json(
        { error: 'Falta configurar Supabase en las variables de entorno del servidor.' },
        { status: 500 }
      );
    }

    supabase = createSupabaseClient(supabaseUrl, supabaseAnonKey, {
      global: {
        headers: {
          Authorization: `Bearer ${bearerToken}`,
        },
      },
    });

    const { data } = await supabase.auth.getUser(bearerToken);
    user = data.user;
  } else {
    supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    user = data.user;
  }

  if (!user) {
    return NextResponse.json(
      { error: 'No autorizado. Inicia sesión para ver tus recomendaciones.' },
      { status: 401 }
    );
  }

  const tmdbApiKey = process.env.TMDB_API_KEY?.trim();
  if (!tmdbApiKey) {
    return NextResponse.json(
      {
        error:
          'Falta configurar TMDB_API_KEY en las variables de entorno del servidor.',
      },
      { status: 500 }
    );
  }

  const { data, error: dbError } = await supabase
    .from('user_movies')
    .select('*, movie:movies(*)')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false });

  if (dbError) {
    return NextResponse.json(
      { error: `No se pudo cargar tu biblioteca: ${dbError.message}` },
      { status: 500 }
    );
  }

  const items = (
    (data ?? []) as Array<
      UserMovieWithDetails & { movie: UserMovieWithDetails['movie'] | null }
    >
  ).filter((entry): entry is UserMovieWithDetails => entry.movie !== null);

  const profile = buildTasteProfile(items);
  const excludedIds = getExcludedTmdbIds(items);

  const libraryGenreMap = new Map<number, string>();
  for (const item of items) {
    for (const genre of item.movie.genres ?? []) {
      if (genre && typeof genre.id === 'number' && genre.name) {
        libraryGenreMap.set(genre.id, genre.name);
      }
    }
  }

  try {
    const tmdb = createTmdbClient({ apiKey: tmdbApiKey });
    const fetchPromises: Array<
      Promise<{ results: TmdbMovieSearchResult[] }>
    > = [];

    if (profile.topGenres.length > 0) {
      const topGenreIds = profile.topGenres
        .slice(0, 2)
        .map((genre) => genre.id)
        .join(',');
      fetchPromises.push(
        tmdb.discoverMovies({
          with_genres: topGenreIds,
          sort_by: 'vote_average.desc',
          'vote_count.gte': 150,
          include_adult: false,
          page: 1,
        })
      );
    }

    if (profile.favoriteMovies.length > 0) {
      fetchPromises.push(
        tmdb.getMovieRecommendations(profile.favoriteMovies[0].tmdb_id, 1)
      );
    }

    if (fetchPromises.length === 0) {
      fetchPromises.push(
        tmdb.discoverMovies({
          sort_by: 'popularity.desc',
          'vote_count.gte': 250,
          include_adult: false,
          page: 1,
        })
      );
    }

    const settled = await Promise.allSettled(fetchPromises);
    const pool = new Map<number, TmdbMovieSearchResult>();

    for (const result of settled) {
      if (result.status !== 'fulfilled') {
        continue;
      }
      for (const movie of result.value.results ?? []) {
        if (
          !movie ||
          movie.adult ||
          excludedIds.has(movie.id) ||
          pool.has(movie.id)
        ) {
          continue;
        }
        pool.set(movie.id, movie);
      }
    }

    // Si los filtros combinados devolvieron muy pocos candidatos, ampliamos con el género principal solo.
    if (pool.size < MAX_RECOMMENDATIONS && profile.topGenres.length > 1) {
      try {
        const fallbackDiscover = await tmdb.discoverMovies({
          with_genres: String(profile.topGenres[0].id),
          sort_by: 'popularity.desc',
          'vote_count.gte': 150,
          include_adult: false,
          page: 1,
        });
        for (const movie of fallbackDiscover.results ?? []) {
          if (
            !movie ||
            movie.adult ||
            excludedIds.has(movie.id) ||
            pool.has(movie.id)
          ) {
            continue;
          }
          pool.set(movie.id, movie);
        }
      } catch {
        // Ignorar fallo secundario si ya tenemos candidatos.
      }
    }

    const candidates: CandidateWithGenres[] = Array.from(pool.values())
      .slice(0, MAX_CANDIDATES)
      .map((movie) => ({
        movie,
        genres: resolveCandidateGenres(movie.genre_ids ?? [], libraryGenreMap),
      }));

    if (candidates.length === 0) {
      return NextResponse.json({
        profile,
        recommendations: [] as RecommendationItem[],
        source: 'heuristic' as const,
      });
    }

    let source: 'gemini' | 'heuristic' = 'heuristic';
    let geminiExplanations: Map<number, string> | null = null;
    const geminiApiKey = process.env.GEMINI_API_KEY?.trim();

    if (geminiApiKey) {
      try {
        geminiExplanations = await generateGeminiExplanations(
          geminiApiKey,
          profile,
          candidates
        );
        if (geminiExplanations && geminiExplanations.size > 0) {
          source = 'gemini';
        }
      } catch {
        geminiExplanations = null;
      }
    }

    const selectedCandidates =
      source === 'gemini' && geminiExplanations
        ? candidates.filter((c) => geminiExplanations!.has(c.movie.id))
        : candidates.slice(0, MAX_RECOMMENDATIONS);

    const recommendations: RecommendationItem[] = selectedCandidates
      .slice(0, MAX_RECOMMENDATIONS)
      .map(({ movie, genres }) => {
        const explanation =
          source === 'gemini' && geminiExplanations
            ? geminiExplanations.get(movie.id) ??
              buildFallbackExplanation(genres, profile)
            : buildFallbackExplanation(genres, profile);

        return {
          tmdb_id: movie.id,
          title: movie.title,
          release_year: extractReleaseYear(movie.release_date),
          poster_path: movie.poster_path ?? null,
          overview: movie.overview || null,
          vote_average:
            typeof movie.vote_average === 'number' &&
            Number.isFinite(movie.vote_average)
              ? Math.round(movie.vote_average * 10) / 10
              : null,
          genres,
          explanation,
        };
      });

    return NextResponse.json({
      profile,
      recommendations,
      source,
    });
  } catch (error) {
    if (error instanceof TmdbError) {
      const status =
        error.status >= 400 && error.status < 600 ? error.status : 502;
      return NextResponse.json(
        {
          error: error.statusMessage
            ? `Error de TMDB: ${error.statusMessage}`
            : 'No se pudieron obtener candidatos desde TMDB.',
        },
        { status }
      );
    }

    return NextResponse.json(
      { error: 'Error interno al generar recomendaciones.' },
      { status: 500 }
    );
  }
}
