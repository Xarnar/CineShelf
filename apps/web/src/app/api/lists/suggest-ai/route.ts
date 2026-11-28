import { NextResponse } from 'next/server';
import type { SuggestedList, UserMovieWithDetails } from '@cineshelf/shared';
import { createClient } from '@/lib/supabase/server';

const MAX_MOVIES_FOR_PROMPT = 40;
const MAX_AI_SUGGESTIONS = 3;
const MIN_MOVIES_PER_LIST = 2;

interface GeminiResponsePayload {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
}

interface GeminiListEntry {
  name?: unknown;
  description?: unknown;
  icon?: unknown;
  user_movie_ids?: unknown;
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

function prioritizeMoviesForPrompt(
  items: UserMovieWithDetails[]
): UserMovieWithDetails[] {
  const scoreItem = (item: UserMovieWithDetails): number => {
    if (item.status === 'pending') {
      return item.download_status === 'downloaded' ? 4 : 3;
    }
    if (
      item.status === 'watched' &&
      ((item.rating != null && item.rating >= 4.5) ||
        item.rewatch_intent === 'yes')
    ) {
      return 2;
    }
    if (item.status === 'watched' && item.rating != null && item.rating >= 3.5) {
      return 1;
    }
    return 0;
  };

  return [...items]
    .sort((a, b) => scoreItem(b) - scoreItem(a))
    .slice(0, MAX_MOVIES_FOR_PROMPT);
}

export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: 'No autorizado. Inicia sesión para generar sugerencias.' },
      { status: 401 }
    );
  }

  const { data, error: dbError } = await supabase
    .from('user_movies')
    .select('*, movie:movies(*)')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false });

  if (dbError) {
    return NextResponse.json({
      suggestions: [] as SuggestedList[],
      message: 'No se pudo cargar tu biblioteca para generar sugerencias.',
    });
  }

  const items = (
    (data ?? []) as Array<
      UserMovieWithDetails & { movie: UserMovieWithDetails['movie'] | null }
    >
  ).filter((entry): entry is UserMovieWithDetails => entry.movie !== null);

  if (items.length < MIN_MOVIES_PER_LIST) {
    return NextResponse.json({
      suggestions: [] as SuggestedList[],
      message:
        'Añade al menos 2 películas a tu biblioteca para generar listas con IA.',
    });
  }

  const geminiApiKey = process.env.GEMINI_API_KEY?.trim();
  if (!geminiApiKey) {
    return NextResponse.json({
      suggestions: [] as SuggestedList[],
      message:
        'Las sugerencias con IA no están disponibles porque falta GEMINI_API_KEY.',
    });
  }

  const selectedItems = prioritizeMoviesForPrompt(items);
  const itemsById = new Map<string, UserMovieWithDetails>(
    selectedItems.map((item) => [item.id, item])
  );

  const catalog = selectedItems.map((item) => ({
    user_movie_id: item.id,
    titulo: item.movie.title,
    anio: item.movie.release_year,
    generos: (item.movie.genres ?? []).map((g) => g.name),
    director: item.movie.director,
    estado: item.status,
  }));

  const prompt = [
    'Eres el curador personal de CineShelf.',
    'A partir de las películas de la biblioteca del usuario, crea entre 2 y 3 listas temáticas creativas, útiles y originales en español (por ejemplo: maratones por atmósfera, época, estilo visual, temática o estado de ánimo).',
    'REGLAS ESTRICTAS:',
    '1. Usa ÚNICAMENTE los `user_movie_id` proporcionados en el catálogo.',
    '2. Cada lista debe incluir al menos 2 películas y no repetir IDs dentro de la misma lista.',
    '3. Nombres y descripciones breves, naturales, en español y SIN SPOILERS de trama ni finales.',
    '4. Incluye un emoji representativo en `icon`.',
    'Responde únicamente con JSON válido usando exactamente este formato:',
    '{"lists":[{"name":"...","description":"...","icon":"🎬","user_movie_ids":["id1","id2"]}]}',
    '',
    `Catálogo:\n${JSON.stringify(catalog)}`,
  ].join('\n');

  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(geminiApiKey)}`;

  try {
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
          temperature: 0.8,
        },
      }),
    });

    if (!response.ok) {
      console.error(
        `[lists/suggest-ai] Gemini (${model}) respondió ${response.status}`
      );
      return NextResponse.json({
        suggestions: [] as SuggestedList[],
        message: 'No se pudieron generar sugerencias con IA en este momento.',
      });
    }

    const payload = (await response.json()) as GeminiResponsePayload;
    const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      return NextResponse.json({
        suggestions: [] as SuggestedList[],
        message: 'La IA no devolvió sugerencias válidas.',
      });
    }

    const parsed = JSON.parse(stripJsonCodeFences(rawText)) as unknown;
    const entries: GeminiListEntry[] | null = Array.isArray(parsed)
      ? (parsed as GeminiListEntry[])
      : typeof parsed === 'object' &&
          parsed !== null &&
          'lists' in parsed &&
          Array.isArray((parsed as { lists?: unknown }).lists)
        ? ((parsed as { lists: GeminiListEntry[] }).lists)
        : null;

    if (!entries) {
      return NextResponse.json({
        suggestions: [] as SuggestedList[],
        message: 'No se pudo interpretar la respuesta de la IA.',
      });
    }

    const suggestions: SuggestedList[] = [];

    for (let index = 0; index < entries.length; index += 1) {
      if (suggestions.length >= MAX_AI_SUGGESTIONS) {
        break;
      }

      const entry = entries[index];
      if (!entry || typeof entry.name !== 'string' || !entry.name.trim()) {
        continue;
      }

      const rawIds = Array.isArray(entry.user_movie_ids)
        ? entry.user_movie_ids
        : [];
      const uniqueValidIds: string[] = [];
      const seenIds = new Set<string>();

      for (const id of rawIds) {
        if (typeof id === 'string' && itemsById.has(id) && !seenIds.has(id)) {
          seenIds.add(id);
          uniqueValidIds.push(id);
        }
      }

      if (uniqueValidIds.length < MIN_MOVIES_PER_LIST) {
        continue;
      }

      const name = entry.name.trim().slice(0, 80);
      const description =
        typeof entry.description === 'string' && entry.description.trim()
          ? entry.description.trim().slice(0, 280)
          : 'Lista temática sugerida por IA según tu biblioteca.';
      const icon =
        typeof entry.icon === 'string' && entry.icon.trim()
          ? entry.icon.trim().slice(0, 8)
          : '✨';

      suggestions.push({
        key: `gemini-${index}-${Date.now()}`,
        name,
        description,
        icon,
        userMovieIds: uniqueValidIds,
        movieTitles: uniqueValidIds
          .map((id) => itemsById.get(id)?.movie.title)
          .filter((title): title is string => Boolean(title)),
        source: 'gemini',
      });
    }

    return NextResponse.json({
      suggestions,
      ...(suggestions.length === 0
        ? {
            message:
              'La IA no encontró suficientes conexiones temáticas en tu biblioteca.',
          }
        : {}),
    });
  } catch (error) {
    console.error('[lists/suggest-ai] Error generando sugerencias:', error);
    return NextResponse.json({
      suggestions: [] as SuggestedList[],
      message: 'Ocurrió un error al consultar la IA.',
    });
  }
}
