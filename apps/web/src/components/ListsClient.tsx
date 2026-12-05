'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ChevronRight,
  Film,
  ListVideo,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildSuggestedLists,
  type MovieList,
  type SuggestedList,
  type UserMovieWithDetails,
} from '@cineshelf/shared';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { createClient } from '@/lib/supabase/client';

export interface MovieListWithCount extends MovieList {
  item_count: number;
}

interface ListsClientProps {
  userId: string;
  initialLists: MovieListWithCount[];
  libraryMovies?: UserMovieWithDetails[];
  loadError?: string | null;
}

const SUGGESTED_ICONS = ['🎬', '⭐', '🎃', '👻', '🍿', '❤️', '🔥', '🛸', '🧠', '🏆'];

export function ListsClient({
  userId,
  initialLists,
  libraryMovies = [],
  loadError,
}: ListsClientProps) {
  const router = useRouter();
  const [lists, setLists] = useState<MovieListWithCount[]>(initialLists);

  useEffect(() => {
    setLists(initialLists);
  }, [initialLists]);

  useRealtimeSync({
    userId,
    tables: ['user_movies', 'lists'],
    onSync: () => router.refresh(),
  });
  const [showCreateForm, setShowCreateForm] = useState(false);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState('🎬');

  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    loadError ?? null
  );

  const [aiSuggestions, setAiSuggestions] = useState<SuggestedList[]>([]);
  const [loadingAi, setLoadingAi] = useState(false);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [creatingSuggestionKey, setCreatingSuggestionKey] = useState<
    string | null
  >(null);

  const heuristicSuggestions = useMemo(
    () => buildSuggestedLists(libraryMovies),
    [libraryMovies]
  );

  const allSuggestions = useMemo(
    () => [...aiSuggestions, ...heuristicSuggestions],
    [aiSuggestions, heuristicSuggestions]
  );

  async function handleCreateList(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMessage('Escribe un nombre para la lista.');
      return;
    }

    setCreating(true);
    setErrorMessage(null);

    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from('lists')
        .insert({
          user_id: userId,
          name: trimmedName,
          description: description.trim() || null,
          icon: icon.trim() || null,
        })
        .select('*')
        .single();

      if (error || !data) {
        setErrorMessage('No se pudo crear la lista. Inténtalo de nuevo.');
        return;
      }

      const created: MovieListWithCount = {
        ...(data as MovieList),
        item_count: 0,
      };

      setLists((prev) => [created, ...prev]);
      setName('');
      setDescription('');
      setIcon('🎬');
      setShowCreateForm(false);
      router.refresh();
    } catch {
      setErrorMessage('Ocurrió un error al crear la lista.');
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteList(listId: string) {
    setDeletingId(listId);
    setErrorMessage(null);

    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('lists')
        .delete()
        .eq('id', listId)
        .eq('user_id', userId);

      if (error) {
        setErrorMessage('No se pudo eliminar la lista. Inténtalo de nuevo.');
        return;
      }

      setLists((prev) => prev.filter((item) => item.id !== listId));
      setConfirmDeleteId(null);
      router.refresh();
    } catch {
      setErrorMessage('Ocurrió un error al eliminar la lista.');
    } finally {
      setDeletingId(null);
    }
  }

  async function handleSuggestWithAi() {
    setLoadingAi(true);
    setAiMessage(null);
    setErrorMessage(null);

    try {
      const response = await fetch('/api/lists/suggest-ai', {
        method: 'POST',
      });

      const payload = (await response.json()) as {
        suggestions?: SuggestedList[];
        message?: string;
        error?: string;
      };

      if (!response.ok) {
        setAiMessage(
          payload.error ?? 'No se pudieron generar sugerencias con IA.'
        );
        return;
      }

      const nextSuggestions = payload.suggestions ?? [];
      setAiSuggestions(nextSuggestions);
      setAiMessage(payload.message ?? null);
    } catch {
      setAiMessage('Ocurrió un error de conexión al consultar la IA.');
    } finally {
      setLoadingAi(false);
    }
  }

  async function handleCreateFromSuggestion(suggestion: SuggestedList) {
    setCreatingSuggestionKey(suggestion.key);
    setErrorMessage(null);

    try {
      const supabase = createClient();
      const { data: listData, error: listError } = await supabase
        .from('lists')
        .insert({
          user_id: userId,
          name: suggestion.name,
          description: suggestion.description || null,
          icon: suggestion.icon || null,
        })
        .select('*')
        .single();

      if (listError || !listData) {
        setErrorMessage('No se pudo crear la lista sugerida. Inténtalo de nuevo.');
        return;
      }

      const createdList = listData as MovieList;

      if (suggestion.userMovieIds.length > 0) {
        const itemsPayload = suggestion.userMovieIds.map(
          (userMovieId, index) => ({
            list_id: createdList.id,
            user_movie_id: userMovieId,
            position: index,
          })
        );

        const { error: itemsError } = await supabase
          .from('list_items')
          .insert(itemsPayload);

        if (itemsError) {
          setErrorMessage(
            'Se creó la lista, pero no se pudieron añadir todas las películas.'
          );
          setLists((prev) => [{ ...createdList, item_count: 0 }, ...prev]);
          router.refresh();
          return;
        }
      }

      setLists((prev) => [
        { ...createdList, item_count: suggestion.userMovieIds.length },
        ...prev,
      ]);
      router.push(`/lists/${createdList.id}`);
      router.refresh();
    } catch {
      setErrorMessage('Ocurrió un error al crear la lista sugerida.');
    } finally {
      setCreatingSuggestionKey(null);
    }
  }

  return (
    <div className="space-y-8">
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-amber-400">
            Colecciones personales
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-zinc-100">
            Mis listas
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Organiza tus películas por temática, maratones, sagas o estado de ánimo.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowCreateForm((prev) => !prev);
            setErrorMessage(null);
          }}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400"
        >
          {showCreateForm ? (
            <>
              <X className="h-4 w-4" />
              <span>Cancelar</span>
            </>
          ) : (
            <>
              <Plus className="h-4 w-4" />
              <span>Nueva lista</span>
            </>
          )}
        </button>
      </section>

      {errorMessage ? (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300"
        >
          {errorMessage}
        </div>
      ) : null}

      {showCreateForm ? (
        <section className="rounded-2xl border border-amber-500/30 bg-zinc-900/60 p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-zinc-100">
            Crear nueva lista
          </h2>
          <form onSubmit={handleCreateList} className="mt-4 space-y-4">
            <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
              <div>
                <label
                  htmlFor="new-list-name"
                  className="mb-1.5 block text-xs font-medium text-zinc-400"
                >
                  Nombre de la lista *
                </label>
                <input
                  id="new-list-name"
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej. Maratón de Halloween, Clásicos pendientes..."
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="new-list-icon"
                  className="mb-1.5 block text-xs font-medium text-zinc-400"
                >
                  Ícono (emoji)
                </label>
                <input
                  id="new-list-icon"
                  type="text"
                  maxLength={8}
                  value={icon}
                  onChange={(e) => setIcon(e.target.value)}
                  placeholder="🎬"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-center text-lg text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:outline-none focus:ring-2 focus:ring-amber-500/20 sm:w-28"
                />
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-medium text-zinc-400">
                Emojis rápidos
              </span>
              <div className="flex flex-wrap gap-1.5">
                {SUGGESTED_ICONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => setIcon(emoji)}
                    className={`flex h-9 w-9 items-center justify-center rounded-lg border text-base transition-colors ${
                      icon === emoji
                        ? 'border-amber-500/60 bg-amber-500/15'
                        : 'border-zinc-800 bg-zinc-950 hover:border-zinc-700 hover:bg-zinc-900'
                    }`}
                  >
                    {emoji}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setIcon('')}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
                >
                  Sin ícono
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="new-list-description"
                className="mb-1.5 block text-xs font-medium text-zinc-400"
              >
                Descripción (opcional)
              </label>
              <textarea
                id="new-list-description"
                rows={2}
                maxLength={280}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="¿Qué tienen en común las películas de esta lista?"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2 text-sm font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-100"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={creating}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:opacity-60"
              >
                <Plus className="h-4 w-4" />
                <span>{creating ? 'Creando...' : 'Crear lista'}</span>
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {lists.length === 0 ? (
        <section className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/20">
            <ListVideo className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-zinc-100">
            Aún no tienes listas personalizadas
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-zinc-400">
            Crea tu primera lista para agrupar películas de tu biblioteca en
            colecciones ordenadas.
          </p>
          <button
            type="button"
            onClick={() => setShowCreateForm(true)}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400"
          >
            <Plus className="h-4 w-4" />
            <span>Crear mi primera lista</span>
          </button>
        </section>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {lists.map((list) => {
            const isConfirming = confirmDeleteId === list.id;
            const isDeleting = deletingId === list.id;

            return (
              <article
                key={list.id}
                className="group flex flex-col justify-between rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-5 transition-colors hover:border-amber-500/40 hover:bg-zinc-900/80"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <Link
                      href={`/lists/${list.id}`}
                      className="flex min-w-0 flex-1 items-center gap-3"
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-xl">
                        {list.icon ? (
                          list.icon
                        ) : (
                          <Film className="h-5 w-5 text-amber-400" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <h2 className="truncate text-base font-semibold text-zinc-100 transition-colors group-hover:text-amber-300">
                          {list.name}
                        </h2>
                        <p className="text-xs text-zinc-400">
                          {list.item_count}{' '}
                          {list.item_count === 1 ? 'película' : 'películas'}
                        </p>
                      </div>
                    </Link>

                    {!isConfirming ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(list.id)}
                        aria-label={`Eliminar lista ${list.name}`}
                        className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-red-500/10 hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>

                  {list.description ? (
                    <p className="mt-3 line-clamp-2 text-sm text-zinc-400">
                      {list.description}
                    </p>
                  ) : (
                    <p className="mt-3 text-sm italic text-zinc-600">
                      Sin descripción
                    </p>
                  )}
                </div>

                <div className="mt-5 border-t border-zinc-800/80 pt-3">
                  {isConfirming ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-red-300">
                        ¿Eliminar lista?
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          disabled={isDeleting}
                          className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-300 transition-colors hover:bg-zinc-800"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteList(list.id)}
                          disabled={isDeleting}
                          className="rounded-lg bg-red-500/20 px-2.5 py-1 text-xs font-semibold text-red-300 ring-1 ring-red-500/40 transition-colors hover:bg-red-500/30 disabled:opacity-50"
                        >
                          {isDeleting ? 'Eliminando...' : 'Eliminar'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <Link
                      href={`/lists/${list.id}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 transition-colors hover:text-amber-300"
                    >
                      <span>Ver y ordenar películas</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}

      {libraryMovies.length >= 2 ? (
        <section className="space-y-4 rounded-2xl border border-zinc-800/90 bg-zinc-900/35 p-5 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-zinc-100">
                Ideas de listas para tu biblioteca
              </h2>
              <p className="mt-0.5 text-sm text-zinc-400">
                Colecciones automáticas basadas en tus películas guardadas o
                generadas con inteligencia artificial.
              </p>
            </div>

            <button
              type="button"
              onClick={handleSuggestWithAi}
              disabled={loadingAi}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2 text-sm font-semibold text-amber-300 transition-colors hover:bg-amber-500/25 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" />
              <span>
                {loadingAi ? 'Generando ideas...' : '✨ Sugerir con IA'}
              </span>
            </button>
          </div>

          {aiMessage ? (
            <p className="rounded-xl border border-zinc-800 bg-zinc-950/70 px-3.5 py-2.5 text-xs text-zinc-300">
              {aiMessage}
            </p>
          ) : null}

          {allSuggestions.length === 0 ? (
            <p className="text-sm text-zinc-400">
              Aún no hay suficientes coincidencias para sugerencias automáticas.
              Prueba a pulsar <strong className="text-zinc-200">✨ Sugerir con IA</strong>.
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {allSuggestions.map((suggestion) => {
                const isCreating = creatingSuggestionKey === suggestion.key;
                const previewTitles = suggestion.movieTitles.slice(0, 4);
                const remainingCount =
                  suggestion.movieTitles.length - previewTitles.length;

                return (
                  <article
                    key={suggestion.key}
                    className="flex flex-col justify-between rounded-2xl border border-zinc-800/90 bg-zinc-950/70 p-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-lg">
                            {suggestion.icon}
                          </span>
                          <h3 className="text-sm font-semibold text-zinc-100">
                            {suggestion.name}
                          </h3>
                        </div>
                        {suggestion.source === 'gemini' ? (
                          <span className="shrink-0 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-300">
                            IA
                          </span>
                        ) : null}
                      </div>

                      <p className="mt-2.5 text-xs leading-relaxed text-zinc-400">
                        {suggestion.description}
                      </p>

                      {previewTitles.length > 0 ? (
                        <p className="mt-2.5 text-xs text-zinc-500">
                          {previewTitles.join(' · ')}
                          {remainingCount > 0 ? ` · +${remainingCount} más` : ''}
                        </p>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCreateFromSuggestion(suggestion)}
                      disabled={creatingSuggestionKey !== null}
                      className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-100 transition-colors hover:bg-amber-500 hover:text-zinc-950 disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>
                        {isCreating
                          ? 'Creando lista...'
                          : `Crear lista (${suggestion.userMovieIds.length} películas)`}
                      </span>
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
