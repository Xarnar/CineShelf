import {
  createTmdbClient,
  DOWNLOAD_STATUS_FLOW,
  DOWNLOAD_STATUS_LABELS,
  getTmdbImageUrl,
  mapTmdbDetailsToMovie,
  MOVIE_STATUS_LABELS,
  RATING_STEPS,
  REWATCH_INTENT_LABELS,
  type DownloadStatus,
  type MatchedMovieMedia,
  type Movie,
  type MovieStatus,
  type RewatchIntent,
  type TmdbCollection,
  type UserMovieWithDetails,
} from '@cineshelf/shared';
import { Ionicons } from '@expo/vector-icons';
import {
  Stack,
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
  type Href,
} from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ConfirmModal } from '@/components/ConfirmModal';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { formatRuntime } from '@/lib/library';
import { supabase } from '@/lib/supabase';
import { colors, radii, sharedStyles, spacing } from '@/lib/theme';
import {
  getLibraryMatch,
  getVlcConfig,
  isVlcConfigReady,
  LIBRARY_TIMEOUT_MS,
  playTmdbMovie,
  type VlcConnectionConfig,
} from '@/lib/vlcClient';
import { useAuth } from '@/providers/AuthProvider';

interface ModalState {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string | null;
  destructive?: boolean;
  onConfirm?: () => Promise<void> | void;
}

const MOVIE_STATUS_OPTIONS: MovieStatus[] = ['pending', 'watched', 'abandoned'];
const REWATCH_OPTIONS: RewatchIntent[] = ['yes', 'neutral', 'no'];

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 ** 3) {
    return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  }
  if (bytes >= 1024 ** 2) {
    return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function MovieDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const router = useRouter();
  const tmdbId = Number.parseInt(id ?? '', 10);

  const [entry, setEntry] = useState<UserMovieWithDetails | null>(null);
  const [previewMovie, setPreviewMovie] = useState<Movie | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAdding, setIsAdding] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isRewatching, setIsRewatching] = useState(false);
  const [isModalLoading, setIsModalLoading] = useState(false);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [collection, setCollection] = useState<TmdbCollection | null>(null);
  const [isLoadingCollection, setIsLoadingCollection] = useState(false);
  const [vlcConfig, setVlcConfig] = useState<VlcConnectionConfig | null>(null);
  const [vlcMatch, setVlcMatch] = useState<MatchedMovieMedia | null>(null);
  const [isLaunchingVlc, setIsLaunchingVlc] = useState(false);

  // Editable state
  const [status, setStatus] = useState<MovieStatus>('pending');
  const [rating, setRating] = useState<number | null>(null);
  const [rewatchIntent, setRewatchIntent] = useState<RewatchIntent | null>(null);
  const [downloadStatus, setDownloadStatus] =
    useState<DownloadStatus>('not_requested');
  const [notes, setNotes] = useState('');

  const loadMovie = useCallback(async (silent = false) => {
    if (!user || !Number.isFinite(tmdbId)) {
      setIsLoading(false);
      setError('Película no válida.');
      return;
    }

    if (!silent) {
      setIsLoading(true);
    }
    setError(null);

    try {
      const { data, error: fetchError } = await supabase
        .from('user_movies')
        .select('*, movie:movies(*)')
        .eq('user_id', user.id)
        .eq('tmdb_id', tmdbId)
        .maybeSingle();

      if (fetchError) {
        throw new Error(fetchError.message);
      }

      const row = data as
        | (Omit<UserMovieWithDetails, 'movie'> & {
            movie: UserMovieWithDetails['movie'] | null;
          })
        | null;

      if (!row || !row.movie) {
        setEntry(null);
        const tmdbApiKey = process.env.EXPO_PUBLIC_TMDB_API_KEY?.trim() ?? '';
        if (!tmdbApiKey) {
          setPreviewMovie(null);
          setError('Esta película no está en tu biblioteca y falta configurar TMDB.');
          return;
        }

        const tmdbClient = createTmdbClient({
          apiKey: tmdbApiKey,
          language: 'es-MX',
        });
        const details = await tmdbClient.getMovieDetails(tmdbId);
        const mapped = mapTmdbDetailsToMovie(details);
        setPreviewMovie({
          ...mapped,
          updated_at: new Date().toISOString(),
        });
        return;
      }

      const loaded: UserMovieWithDetails = {
        ...row,
        movie: row.movie,
      };
      setPreviewMovie(null);
      setEntry(loaded);
      setStatus(loaded.status);
      setRating(loaded.rating);
      setRewatchIntent(loaded.rewatch_intent);
      setDownloadStatus(loaded.download_status);
      setNotes(loaded.notes ?? '');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Error al cargar la película.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [user, tmdbId]);

  useRealtimeSync({
    tables: ['user_movies'],
    enabled: Number.isFinite(tmdbId) && !isSaving && !isAdding && !isRewatching,
    onSync: () => {
      void loadMovie(true);
    },
  });

  const checkVlcMatch = useCallback(
    async (isActive?: () => boolean, refresh = false) => {
      if (!Number.isFinite(tmdbId)) {
        if (!isActive || isActive()) {
          setVlcMatch(null);
          setVlcConfig(null);
        }
        return;
      }

      try {
        const savedConfig = await getVlcConfig();
        if (isActive && !isActive()) return;
        if (!isVlcConfigReady(savedConfig)) {
          setVlcConfig(null);
          setVlcMatch(null);
          return;
        }
        setVlcConfig(savedConfig);
        const match = await getLibraryMatch(savedConfig, tmdbId, {
          refresh,
          timeoutMs: LIBRARY_TIMEOUT_MS,
        });
        if (isActive && !isActive()) return;
        setVlcMatch(match);
      } catch {
        if (isActive && !isActive()) return;
        setVlcMatch(null);
      }
    },
    [tmdbId]
  );

  const handleAddToLibrary = useCallback(async () => {
    if (!user || !previewMovie || isAdding) return;

    setIsAdding(true);
    try {
      const moviePayload = {
        tmdb_id: previewMovie.tmdb_id,
        title: previewMovie.title,
        original_title: previewMovie.original_title,
        overview: previewMovie.overview,
        poster_path: previewMovie.poster_path,
        backdrop_path: previewMovie.backdrop_path,
        release_year: previewMovie.release_year,
        runtime: previewMovie.runtime,
        genres: previewMovie.genres,
        keywords: previewMovie.keywords,
        director: previewMovie.director,
        vote_average: previewMovie.vote_average,
      };

      const { error: movieError } = await supabase
        .from('movies')
        .upsert(moviePayload, { onConflict: 'tmdb_id' });

      if (movieError) {
        throw new Error(movieError.message);
      }

      const { data: insertedRow, error: userMovieError } = await supabase
        .from('user_movies')
        .insert({
          user_id: user.id,
          tmdb_id: previewMovie.tmdb_id,
          status: 'pending',
          download_status: 'not_requested',
        })
        .select('*, movie:movies(*)')
        .single();

      if (userMovieError) {
        throw new Error(userMovieError.message);
      }

      const loaded = insertedRow as UserMovieWithDetails;
      setPreviewMovie(null);
      setEntry(loaded);
      setStatus(loaded.status);
      setRating(loaded.rating);
      setRewatchIntent(loaded.rewatch_intent);
      setDownloadStatus(loaded.download_status);
      setNotes(loaded.notes ?? '');
      void checkVlcMatch(undefined, true);
    } catch (err) {
      setModal({
        title: 'No se pudo añadir',
        message:
          err instanceof Error ? err.message : 'Ocurrió un error inesperado.',
        cancelText: null,
      });
    } finally {
      setIsAdding(false);
    }
  }, [user, previewMovie, isAdding, checkVlcMatch]);

  useEffect(() => {
    void loadMovie();
  }, [loadMovie]);

  useEffect(() => {
    setVlcMatch(null);
  }, [tmdbId]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void checkVlcMatch(() => active);
      return () => {
        active = false;
      };
    }, [checkVlcMatch])
  );

  const handleWatchInVlc = useCallback(async () => {
    if (!vlcMatch || isLaunchingVlc) return;

    setIsLaunchingVlc(true);
    try {
      const activeConfig = vlcConfig ?? (await getVlcConfig());
      if (!isVlcConfigReady(activeConfig)) {
        setModal({
          title: 'Control remoto sin configurar',
          message:
            'Configura la conexión con tu PC en la pestaña Remoto antes de reproducir en VLC.',
          cancelText: null,
        });
        return;
      }
      await playTmdbMovie(activeConfig, vlcMatch.tmdbId, true);
      router.push('/(tabs)/remote' as Href);
    } catch (err) {
      setModal({
        title: 'No se pudo reproducir en VLC',
        message:
          err instanceof Error
            ? err.message
            : 'Verifica que el PC esté encendido, en la misma red Wi-Fi y con el agente VLC activo.',
        cancelText: null,
      });
    } finally {
      setIsLaunchingVlc(false);
    }
  }, [isLaunchingVlc, router, vlcConfig, vlcMatch]);

  const activeCollectionId = (entry?.movie ?? previewMovie)?.collection_id ?? null;

  useEffect(() => {
    const tmdbApiKey = process.env.EXPO_PUBLIC_TMDB_API_KEY?.trim() ?? '';
    if (!activeCollectionId || !tmdbApiKey) {
      setCollection(null);
      setIsLoadingCollection(false);
      return;
    }

    let cancelled = false;
    setIsLoadingCollection(true);

    const tmdbClient = createTmdbClient({
      apiKey: tmdbApiKey,
      language: 'es-MX',
    });

    tmdbClient
      .getCollection(activeCollectionId)
      .then((data) => {
        if (cancelled) return;
        const sortedParts = [...(data.parts ?? [])].sort((a, b) =>
          (a.release_date || '9999').localeCompare(b.release_date || '9999')
        );
        setCollection({ ...data, parts: sortedParts });
      })
      .catch(() => {
        if (!cancelled) {
          setCollection(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingCollection(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeCollectionId]);

  const handleSave = useCallback(async () => {
    if (!user || !entry) return;

    setIsSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const statusChanged = entry.status !== status;
      const shouldRecordHistory =
        statusChanged && (status === 'watched' || status === 'abandoned');
      const nextWatchedAt =
        status === 'watched'
          ? entry.watched_at ?? nowIso
          : status === 'pending'
          ? null
          : entry.watched_at;

      const { error: updateError } = await supabase
        .from('user_movies')
        .update({
          status,
          rating,
          rewatch_intent: rewatchIntent,
          download_status: downloadStatus,
          notes: notes.trim() || null,
          watched_at: nextWatchedAt,
        })
        .eq('id', entry.id)
        .eq('user_id', user.id);

      if (updateError) {
        throw new Error(updateError.message);
      }

      if (shouldRecordHistory) {
        const { error: historyError } = await supabase
          .from('watch_history')
          .insert({
            user_id: user.id,
            user_movie_id: entry.id,
            tmdb_id: entry.tmdb_id,
            event_type: status === 'watched' ? 'watched' : 'abandoned',
            rating_at_time: rating,
            notes: notes.trim() || null,
            watched_at: nowIso,
          });

        if (historyError) {
          throw new Error(historyError.message);
        }
      }

      setEntry((prev) =>
        prev
          ? {
              ...prev,
              status,
              rating,
              rewatch_intent: rewatchIntent,
              download_status: downloadStatus,
              notes: notes.trim() || null,
              watched_at: nextWatchedAt,
            }
          : null
      );

      setModal({
        title: 'Guardado',
        message: 'Los cambios se guardaron correctamente.',
        cancelText: null,
      });
    } catch (err) {
      setModal({
        title: 'Error al guardar',
        message:
          err instanceof Error ? err.message : 'Ocurrió un error inesperado.',
        cancelText: null,
      });
    } finally {
      setIsSaving(false);
    }
  }, [user, entry, status, rating, rewatchIntent, downloadStatus, notes]);

  const handleRegisterRewatch = useCallback(async () => {
    if (!user || !entry) return;

    setIsRewatching(true);
    try {
      const nowIso = new Date().toISOString();
      const nextRewatchCount = entry.rewatch_count + 1;

      const { error: updateError } = await supabase
        .from('user_movies')
        .update({
          status: 'watched',
          rewatch_count: nextRewatchCount,
          watched_at: nowIso,
        })
        .eq('id', entry.id)
        .eq('user_id', user.id);

      if (updateError) {
        throw new Error(updateError.message);
      }

      const { error: historyError } = await supabase
        .from('watch_history')
        .insert({
          user_id: user.id,
          user_movie_id: entry.id,
          tmdb_id: entry.tmdb_id,
          event_type: 'rewatched',
          rating_at_time: rating,
          notes: notes.trim() || null,
          watched_at: nowIso,
        });

      if (historyError) {
        throw new Error(historyError.message);
      }

      setStatus('watched');
      setEntry((prev) =>
        prev
          ? {
              ...prev,
              status: 'watched',
              rewatch_count: nextRewatchCount,
              watched_at: nowIso,
            }
          : null
      );

      setModal({
        title: 'Revisionado registrado',
        message: `Total de revisionados: ${nextRewatchCount}`,
        cancelText: null,
      });
    } catch (err) {
      setModal({
        title: 'Error',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo registrar el revisionado.',
        cancelText: null,
      });
    } finally {
      setIsRewatching(false);
    }
  }, [user, entry, rating, notes]);

  const handleDelete = useCallback(() => {
    if (!user || !entry) return;

    setModal({
      title: 'Eliminar de mi biblioteca',
      message: `¿Seguro que deseas eliminar "${entry.movie.title}" de tu biblioteca?`,
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
      destructive: true,
      onConfirm: async () => {
        setIsModalLoading(true);
        try {
          const { error: deleteError } = await supabase
            .from('user_movies')
            .delete()
            .eq('id', entry.id)
            .eq('user_id', user.id);

          if (deleteError) {
            setModal({
              title: 'Error',
              message: deleteError.message,
              cancelText: null,
            });
            return;
          }
          setModal(null);
          router.back();
        } finally {
          setIsModalLoading(false);
        }
      },
    });
  }, [user, entry, router]);

  if (isLoading) {
    return (
      <View style={sharedStyles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const movie = entry?.movie ?? previewMovie;

  if (error || !movie) {
    return (
      <View style={sharedStyles.centered}>
        <Text style={styles.errorStateText}>
          {error ?? 'Película no encontrada.'}
        </Text>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Text style={styles.backButtonText}>Volver</Text>
        </Pressable>
      </View>
    );
  }

  const posterUrl = getTmdbImageUrl(movie.poster_path, 'w342');

  return (
    <>
      <ScrollView
        style={sharedStyles.screen}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
      <Stack.Screen options={{ title: movie.title }} />

      <View style={styles.heroRow}>
        {posterUrl ? (
          <Image source={{ uri: posterUrl }} style={styles.poster} />
        ) : (
          <View style={[styles.poster, styles.posterFallback]}>
            <Ionicons name="film-outline" size={30} color={colors.textMuted} />
          </View>
        )}

        <View style={styles.heroInfo}>
          <Text style={styles.title}>{movie.title}</Text>
          {movie.original_title && movie.original_title !== movie.title ? (
            <Text style={styles.originalTitle}>{movie.original_title}</Text>
          ) : null}

          <Text style={styles.metaLine}>
            {movie.release_year ?? '—'} · {formatRuntime(movie.runtime)}
          </Text>

          {movie.director ? (
            <Text style={styles.directorText}>Dir. {movie.director}</Text>
          ) : null}

          {typeof movie.vote_average === 'number' && movie.vote_average > 0 ? (
            <Text style={styles.voteBadgeText}>
              ★ TMDB {movie.vote_average.toFixed(1)}
            </Text>
          ) : null}

          {entry && entry.rewatch_count > 0 ? (
            <Text style={styles.rewatchCountText}>
              Revisionados: {entry.rewatch_count}
            </Text>
          ) : null}
        </View>
      </View>

      {vlcMatch ? (
        <Pressable
          onPress={() => void handleWatchInVlc()}
          disabled={isLaunchingVlc}
          style={({ pressed }) => [
            styles.vlcPlayButton,
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.vlcPlayRow}>
            {isLaunchingVlc ? (
              <ActivityIndicator size="small" color={colors.primaryText} />
            ) : (
              <Ionicons name="tv-outline" size={18} color={colors.primaryText} />
            )}
            <Text style={styles.vlcPlayTitle}>
              {isLaunchingVlc ? 'Abriendo en VLC...' : '▶ Ver en VLC'}
            </Text>
          </View>
          <Text style={styles.vlcPlayMeta} numberOfLines={1}>
            {vlcMatch.file.name}
            {vlcMatch.file.sizeBytes > 0
              ? ` · ${formatFileSize(vlcMatch.file.sizeBytes)}`
              : ''}
          </Text>
        </Pressable>
      ) : null}

      {movie.genres.length > 0 ? (
        <View style={styles.genresWrap}>
          {movie.genres.map((genre) => (
            <View key={genre.id} style={styles.genreChip}>
              <Text style={styles.genreChipText}>{genre.name}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {movie.overview ? (
        <View style={styles.sectionCard}>
          <Text style={styles.sectionLabel}>Sinopsis</Text>
          <Text style={styles.overviewText}>{movie.overview}</Text>
        </View>
      ) : null}

      {movie.keywords && movie.keywords.length > 0 ? (
        <View style={styles.sectionCard}>
          <Text style={styles.sectionLabel}>Palabras clave</Text>
          <View style={styles.keywordsWrap}>
            {movie.keywords.slice(0, 12).map((kw) => (
              <View key={kw} style={styles.keywordChip}>
                <Text style={styles.keywordChipText}>#{kw}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {movie.cast_members && movie.cast_members.length > 0 ? (
        <View style={styles.sectionCard}>
          <Text style={styles.sectionLabel}>Reparto principal</Text>
          <View style={styles.castWrap}>
            {movie.cast_members.map((actor) => (
              <View key={actor} style={styles.castChip}>
                <Text style={styles.castChipText}>{actor}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {movie.collection_id &&
      (isLoadingCollection || (collection && collection.parts.length > 0)) ? (
        <View style={styles.sectionCard}>
          <View style={styles.sagaHeaderRow}>
            <Text style={styles.sectionLabel}>
              Parte de la saga:{' '}
              {collection?.name ?? movie.collection_name ?? 'Colección'}
            </Text>
            {isLoadingCollection ? (
              <ActivityIndicator size="small" color={colors.primaryLight} />
            ) : null}
          </View>
          {collection && collection.parts.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.sagaList}
            >
              {collection.parts.map((part) => {
                const partPosterUrl = getTmdbImageUrl(part.poster_path, 'w185');
                const partYear =
                  part.release_date && part.release_date.length >= 4
                    ? part.release_date.slice(0, 4)
                    : null;
                const isCurrent = part.id === movie.tmdb_id;

                return (
                  <Pressable
                    key={part.id}
                    onPress={() => router.push(`/movie/${part.id}`)}
                    style={({ pressed }) => [
                      styles.sagaCard,
                      isCurrent && styles.sagaCardCurrent,
                      pressed && styles.pressed,
                    ]}
                  >
                    {partPosterUrl ? (
                      <Image
                        source={{ uri: partPosterUrl }}
                        style={styles.sagaPoster}
                      />
                    ) : (
                      <View style={[styles.sagaPoster, styles.posterFallback]}>
                        <Ionicons
                          name="film-outline"
                          size={20}
                          color={colors.textMuted}
                        />
                      </View>
                    )}
                    {isCurrent ? (
                      <View style={styles.currentBadge}>
                        <Text style={styles.currentBadgeText}>Actual</Text>
                      </View>
                    ) : null}
                    <Text style={styles.sagaTitle} numberOfLines={2}>
                      {part.title}
                    </Text>
                    {partYear ? (
                      <Text style={styles.sagaYear}>{partYear}</Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
        </View>
      ) : null}

      {!entry ? (
        <View style={styles.sectionCard}>
          <Text style={styles.sectionLabel}>Vista previa de TMDB</Text>
          <Text style={styles.previewHintText}>
            Esta película aún no está en tu biblioteca personal. Añádela para
            registrar su estado, calificación, descarga y notas.
          </Text>
          <Pressable
            onPress={() => void handleAddToLibrary()}
            disabled={isAdding}
            style={({ pressed }) => [
              styles.addLibraryButton,
              pressed && styles.pressed,
            ]}
          >
            {isAdding ? (
              <ActivityIndicator size="small" color={colors.primaryText} />
            ) : (
              <>
                <Ionicons
                  name="add-circle-outline"
                  size={18}
                  color={colors.primaryText}
                />
                <Text style={styles.addLibraryButtonText}>
                  Añadir a mi biblioteca
                </Text>
              </>
            )}
          </Pressable>
        </View>
      ) : (
        <>

      <View style={styles.sectionCard}>
        <Text style={styles.sectionLabel}>Estado</Text>
        <View style={styles.optionsWrap}>
          {MOVIE_STATUS_OPTIONS.map((opt) => {
            const active = status === opt;
            const meta = MOVIE_STATUS_LABELS[opt];
            return (
              <Pressable
                key={opt}
                onPress={() => setStatus(opt)}
                style={[
                  styles.optionChip,
                  active && {
                    backgroundColor: colors.primarySoft,
                    borderColor: meta.color,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.optionChipText,
                    active && { color: meta.color },
                  ]}
                >
                  {meta.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.sectionCard}>
        <View style={styles.ratingHeader}>
          <Text style={styles.sectionLabel}>
            Calificación {rating !== null ? `(${rating.toFixed(1)} ★)` : ''}
          </Text>
          {rating !== null ? (
            <Pressable onPress={() => setRating(null)}>
              <Text style={styles.clearText}>Limpiar</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={styles.ratingGrid}>
          {RATING_STEPS.map((step) => {
            const active = rating === step;
            return (
              <Pressable
                key={step}
                onPress={() => setRating(step)}
                style={[
                  styles.ratingButton,
                  active && styles.ratingButtonActive,
                ]}
              >
                <Text
                  style={[
                    styles.ratingButtonText,
                    active && styles.ratingButtonTextActive,
                  ]}
                >
                  {step % 1 === 0 ? `${step}.0` : String(step)} ★
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.sectionCard}>
        <Text style={styles.sectionLabel}>¿La volvería a ver?</Text>
        <View style={styles.optionsWrap}>
          {REWATCH_OPTIONS.map((opt) => {
            const active = rewatchIntent === opt;
            const meta = REWATCH_INTENT_LABELS[opt];
            return (
              <Pressable
                key={opt}
                onPress={() => setRewatchIntent(active ? null : opt)}
                style={[
                  styles.optionChip,
                  active && {
                    backgroundColor: colors.primarySoft,
                    borderColor: meta.color,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.optionChipText,
                    active && { color: meta.color },
                  ]}
                >
                  {meta.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.sectionCard}>
        <Text style={styles.sectionLabel}>Estado de descarga</Text>
        <View style={styles.optionsWrap}>
          {DOWNLOAD_STATUS_FLOW.map((opt) => {
            const active = downloadStatus === opt;
            const meta = DOWNLOAD_STATUS_LABELS[opt];
            return (
              <Pressable
                key={opt}
                onPress={() => setDownloadStatus(opt)}
                style={[
                  styles.optionChip,
                  active && {
                    backgroundColor: colors.primarySoft,
                    borderColor: meta.color,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.optionChipText,
                    active && { color: meta.color },
                  ]}
                >
                  {meta.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.sectionCard}>
        <Text style={styles.sectionLabel}>Notas personales</Text>
        <TextInput
          style={styles.notesInput}
          placeholder="Escribe tus impresiones o notas..."
          placeholderTextColor={colors.textMuted}
          value={notes}
          onChangeText={setNotes}
          multiline
        />
      </View>

      <Pressable
        onPress={() => void handleSave()}
        disabled={isSaving}
        style={({ pressed }) => [
          styles.saveButton,
          pressed && styles.pressed,
        ]}
      >
        {isSaving ? (
          <ActivityIndicator size="small" color={colors.primaryText} />
        ) : (
          <Text style={styles.saveButtonText}>Guardar cambios</Text>
        )}
      </Pressable>

      <Pressable
        onPress={() => void handleRegisterRewatch()}
        disabled={isRewatching}
        style={({ pressed }) => [
          styles.rewatchButton,
          pressed && styles.pressed,
        ]}
      >
        {isRewatching ? (
          <ActivityIndicator size="small" color={colors.primaryLight} />
        ) : (
          <Text style={styles.rewatchButtonText}>+ Registrar revisionado</Text>
        )}
      </Pressable>

      <Pressable
        onPress={handleDelete}
        style={({ pressed }) => [
          styles.deleteButton,
          pressed && styles.pressed,
        ]}
      >
        <Ionicons name="trash-outline" size={16} color={colors.dangerText} />
        <Text style={styles.deleteButtonText}>Eliminar de mi biblioteca</Text>
      </Pressable>
        </>
      )}
      </ScrollView>

      <ConfirmModal
        visible={modal !== null}
        title={modal?.title ?? ''}
        message={modal?.message ?? ''}
        confirmText={modal?.confirmText}
        cancelText={modal?.cancelText}
        destructive={modal?.destructive}
        isLoading={isModalLoading}
        onCancel={() => {
          if (!isModalLoading) {
            setModal(null);
          }
        }}
        onConfirm={() => {
          if (modal?.onConfirm) {
            void modal.onConfirm();
          } else {
            setModal(null);
          }
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl * 2,
    gap: spacing.md,
  },
  errorStateText: {
    color: colors.textSecondary,
    fontSize: 15,
    textAlign: 'center',
    marginBottom: spacing.md,
  },
  backButton: {
    backgroundColor: colors.primary,
    borderRadius: radii.full,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  backButtonText: {
    color: colors.primaryText,
    fontWeight: '700',
  },
  heroRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  poster: {
    width: 112,
    height: 168,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceElevated,
  },
  posterFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroInfo: {
    flex: 1,
    gap: 4,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.text,
  },
  originalTitle: {
    fontSize: 13,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  metaLine: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
  },
  directorText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  voteBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryLight,
    marginTop: 2,
  },
  rewatchCountText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryLight,
    marginTop: 4,
  },
  vlcPlayButton: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
    gap: 4,
  },
  vlcPlayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  vlcPlayTitle: {
    color: colors.primaryText,
    fontSize: 15,
    fontWeight: '800',
  },
  vlcPlayMeta: {
    color: colors.primaryText,
    fontSize: 11,
    fontWeight: '600',
    opacity: 0.8,
    maxWidth: '100%',
  },
  keywordsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  keywordChip: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  keywordChipText: {
    fontSize: 11,
    color: colors.textMuted,
  },
  castWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  castChip: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.full,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
  },
  castChipText: {
    fontSize: 12,
    color: colors.text,
    fontWeight: '600',
  },
  sagaHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  sagaList: {
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  sagaCard: {
    width: 104,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.xs,
    gap: 4,
  },
  sagaCardCurrent: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  sagaPoster: {
    width: '100%',
    height: 136,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceElevated,
  },
  currentBadge: {
    position: 'absolute',
    top: spacing.sm,
    left: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radii.full,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  currentBadgeText: {
    color: colors.primaryText,
    fontSize: 10,
    fontWeight: '800',
  },
  sagaTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },
  sagaYear: {
    fontSize: 11,
    color: colors.textMuted,
  },
  previewHintText: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 19,
  },
  addLibraryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 14,
    marginTop: spacing.xs,
  },
  addLibraryButtonText: {
    color: colors.primaryText,
    fontSize: 15,
    fontWeight: '800',
  },
  genresWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  genreChip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.full,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
  },
  genreChipText: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
  },
  overviewText: {
    fontSize: 14,
    color: colors.textSecondary,
    lineHeight: 20,
  },
  optionsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  optionChip: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.full,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
  },
  optionChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  ratingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  clearText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primaryLight,
  },
  ratingGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  ratingButton: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    minWidth: 56,
    alignItems: 'center',
  },
  ratingButtonActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  ratingButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  ratingButtonTextActive: {
    color: colors.primaryLight,
  },
  notesInput: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    padding: spacing.md,
    color: colors.text,
    fontSize: 14,
    minHeight: 84,
    textAlignVertical: 'top',
  },
  saveButton: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  saveButtonText: {
    color: colors.primaryText,
    fontSize: 15,
    fontWeight: '800',
  },
  rewatchButton: {
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: radii.md,
    paddingVertical: 12,
    alignItems: 'center',
  },
  rewatchButtonText: {
    color: colors.primaryLight,
    fontSize: 14,
    fontWeight: '700',
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: radii.md,
    paddingVertical: 12,
  },
  deleteButtonText: {
    color: colors.dangerText,
    fontSize: 14,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
  },
});
