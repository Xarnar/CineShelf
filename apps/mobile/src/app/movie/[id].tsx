import {
  DOWNLOAD_STATUS_FLOW,
  DOWNLOAD_STATUS_LABELS,
  getTmdbImageUrl,
  MOVIE_STATUS_LABELS,
  RATING_STEPS,
  REWATCH_INTENT_LABELS,
  type DownloadStatus,
  type MovieStatus,
  type RewatchIntent,
  type UserMovieWithDetails,
} from '@cineshelf/shared';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { formatRuntime } from '@/lib/library';
import { supabase } from '@/lib/supabase';
import { colors, radii, sharedStyles, spacing } from '@/lib/theme';
import { useAuth } from '@/providers/AuthProvider';

const MOVIE_STATUS_OPTIONS: MovieStatus[] = ['pending', 'watched', 'abandoned'];
const REWATCH_OPTIONS: RewatchIntent[] = ['yes', 'neutral', 'no'];

export default function MovieDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const router = useRouter();
  const tmdbId = Number.parseInt(id ?? '', 10);

  const [entry, setEntry] = useState<UserMovieWithDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isRewatching, setIsRewatching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Editable state
  const [status, setStatus] = useState<MovieStatus>('pending');
  const [rating, setRating] = useState<number | null>(null);
  const [rewatchIntent, setRewatchIntent] = useState<RewatchIntent | null>(null);
  const [downloadStatus, setDownloadStatus] =
    useState<DownloadStatus>('not_requested');
  const [notes, setNotes] = useState('');

  const loadMovie = useCallback(async () => {
    if (!user || !Number.isFinite(tmdbId)) {
      setIsLoading(false);
      setError('Película no válida.');
      return;
    }

    setIsLoading(true);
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
        setError('Esta película no está en tu biblioteca.');
        return;
      }

      const loaded: UserMovieWithDetails = {
        ...row,
        movie: row.movie,
      };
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

  useEffect(() => {
    void loadMovie();
  }, [loadMovie]);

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

      Alert.alert('Guardado', 'Los cambios se guardaron correctamente.');
    } catch (err) {
      Alert.alert(
        'Error al guardar',
        err instanceof Error ? err.message : 'Ocurrió un error inesperado.'
      );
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

      Alert.alert(
        'Revisionado registrado',
        `Total de revisionados: ${nextRewatchCount}`
      );
    } catch (err) {
      Alert.alert(
        'Error',
        err instanceof Error ? err.message : 'No se pudo registrar el revisionado.'
      );
    } finally {
      setIsRewatching(false);
    }
  }, [user, entry, rating, notes]);

  const handleDelete = useCallback(() => {
    if (!user || !entry) return;

    Alert.alert(
      'Eliminar de mi biblioteca',
      `¿Seguro que deseas eliminar "${entry.movie.title}" de tu biblioteca?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              const { error: deleteError } = await supabase
                .from('user_movies')
                .delete()
                .eq('id', entry.id)
                .eq('user_id', user.id);

              if (deleteError) {
                Alert.alert('Error', deleteError.message);
                return;
              }
              router.back();
            })();
          },
        },
      ]
    );
  }, [user, entry, router]);

  if (isLoading) {
    return (
      <View style={sharedStyles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (error || !entry) {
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

  const posterUrl = getTmdbImageUrl(entry.movie.poster_path, 'w342');

  return (
    <ScrollView
      style={sharedStyles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <Stack.Screen options={{ title: entry.movie.title }} />

      <View style={styles.heroRow}>
        {posterUrl ? (
          <Image source={{ uri: posterUrl }} style={styles.poster} />
        ) : (
          <View style={[styles.poster, styles.posterFallback]}>
            <Ionicons name="film-outline" size={30} color={colors.textMuted} />
          </View>
        )}

        <View style={styles.heroInfo}>
          <Text style={styles.title}>{entry.movie.title}</Text>
          {entry.movie.original_title &&
          entry.movie.original_title !== entry.movie.title ? (
            <Text style={styles.originalTitle}>
              {entry.movie.original_title}
            </Text>
          ) : null}

          <Text style={styles.metaLine}>
            {entry.movie.release_year ?? '—'} ·{' '}
            {formatRuntime(entry.movie.runtime)}
          </Text>

          {entry.movie.director ? (
            <Text style={styles.directorText}>
              Dir. {entry.movie.director}
            </Text>
          ) : null}

          {entry.rewatch_count > 0 ? (
            <Text style={styles.rewatchCountText}>
              Revisionados: {entry.rewatch_count}
            </Text>
          ) : null}
        </View>
      </View>

      {entry.movie.genres.length > 0 ? (
        <View style={styles.genresWrap}>
          {entry.movie.genres.map((genre) => (
            <View key={genre.id} style={styles.genreChip}>
              <Text style={styles.genreChipText}>{genre.name}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {entry.movie.overview ? (
        <View style={styles.sectionCard}>
          <Text style={styles.sectionLabel}>Sinopsis</Text>
          <Text style={styles.overviewText}>{entry.movie.overview}</Text>
        </View>
      ) : null}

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
    </ScrollView>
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
  rewatchCountText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryLight,
    marginTop: 4,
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
