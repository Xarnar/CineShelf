import {
  DOWNLOAD_STATUS_LABELS,
  extractAvailableGenres,
  filterMoviesForPicker,
  getTmdbImageUrl,
  MOVIE_STATUS_LABELS,
  pickRandomMovie,
  type DownloadStatus,
  type MovieStatus,
  type RandomPickerFilters,
  type UserMovieWithDetails,
} from '@cineshelf/shared';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { fetchUserLibrary, formatRuntime } from '@/lib/library';
import { colors, radii, sharedStyles, spacing } from '@/lib/theme';
import { useAuth } from '@/providers/AuthProvider';

const STATUS_OPTIONS: Array<{ value: MovieStatus | 'all'; label: string }> = [
  { value: 'pending', label: MOVIE_STATUS_LABELS.pending.label },
  { value: 'all', label: 'Todas' },
  { value: 'watched', label: MOVIE_STATUS_LABELS.watched.label },
  { value: 'abandoned', label: MOVIE_STATUS_LABELS.abandoned.label },
];

const DOWNLOAD_OPTIONS: Array<{ value: DownloadStatus | 'all'; label: string }> = [
  { value: 'all', label: 'Cualquiera' },
  { value: 'downloaded', label: DOWNLOAD_STATUS_LABELS.downloaded.label },
  { value: 'to_download', label: DOWNLOAD_STATUS_LABELS.to_download.label },
  { value: 'downloading', label: DOWNLOAD_STATUS_LABELS.downloading.label },
  { value: 'not_requested', label: DOWNLOAD_STATUS_LABELS.not_requested.label },
];

const RUNTIME_OPTIONS: Array<{ value: number | null; label: string }> = [
  { value: null, label: 'Cualquiera' },
  { value: 90, label: '≤ 90 min' },
  { value: 120, label: '≤ 120 min' },
  { value: 150, label: '≤ 150 min' },
];

export default function PickerScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<UserMovieWithDetails[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [status, setStatus] = useState<MovieStatus | 'all'>('pending');
  const [genre, setGenre] = useState<string>('all');
  const [downloadStatus, setDownloadStatus] = useState<DownloadStatus | 'all'>('all');
  const [maxRuntime, setMaxRuntime] = useState<number | null>(null);
  const [respectSagaOrder, setRespectSagaOrder] = useState(true);
  const [picked, setPicked] = useState<UserMovieWithDetails | null>(null);

  const loadLibrary = useCallback(
    async (refresh = false) => {
      if (!user) {
        setItems([]);
        setIsLoading(false);
        return;
      }

      if (refresh) {
        setIsRefreshing(true);
      }

      try {
        const data = await fetchUserLibrary(user.id);
        setItems(data);
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [user]
  );

  useFocusEffect(
    useCallback(() => {
      void loadLibrary(false);
    }, [loadLibrary])
  );

  const availableGenres = useMemo(() => extractAvailableGenres(items), [items]);

  const filters: RandomPickerFilters = useMemo(
    () => ({
      status,
      genre,
      downloadStatus,
      maxRuntime,
      respectSagaOrder,
    }),
    [status, genre, downloadStatus, maxRuntime, respectSagaOrder]
  );

  const matchingMovies = useMemo(
    () => filterMoviesForPicker(items, filters),
    [items, filters]
  );

  const handlePick = useCallback(() => {
    const exclude = picked ? [picked.tmdb_id] : undefined;
    const result = pickRandomMovie(items, filters, exclude);
    setPicked(result.picked);
  }, [items, filters, picked]);

  if (isLoading) {
    return (
      <View style={sharedStyles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const pickedPosterUrl = picked
    ? getTmdbImageUrl(picked.movie.poster_path, 'w342')
    : null;

  return (
    <ScrollView
      style={sharedStyles.screen}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={() => void loadLibrary(true)}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
    >
      <Text style={styles.heading}>🎲 ¿Qué veo hoy?</Text>
      <Text style={styles.subheading}>
        {matchingMovies.length}{' '}
        {matchingMovies.length === 1
          ? 'película coincide'
          : 'películas coinciden'}{' '}
        con tus filtros
      </Text>

      <View style={styles.filterGroup}>
        <Text style={styles.filterLabel}>Estado</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
          {STATUS_OPTIONS.map((opt) => {
            const active = status === opt.value;
            return (
              <Pressable
                key={opt.value}
                onPress={() => setStatus(opt.value)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.filterGroup}>
        <Text style={styles.filterLabel}>Género</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
          <Pressable
            onPress={() => setGenre('all')}
            style={[styles.chip, genre === 'all' && styles.chipActive]}
          >
            <Text style={[styles.chipText, genre === 'all' && styles.chipTextActive]}>
              Todos
            </Text>
          </Pressable>
          {availableGenres.map((genreName) => {
            const active = genre === genreName;
            return (
              <Pressable
                key={genreName}
                onPress={() => setGenre(genreName)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {genreName}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.filterGroup}>
        <Text style={styles.filterLabel}>Descarga</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
          {DOWNLOAD_OPTIONS.map((opt) => {
            const active = downloadStatus === opt.value;
            return (
              <Pressable
                key={opt.value}
                onPress={() => setDownloadStatus(opt.value)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.filterGroup}>
        <Text style={styles.filterLabel}>Duración máxima</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
          {RUNTIME_OPTIONS.map((opt) => {
            const active = maxRuntime === opt.value;
            return (
              <Pressable
                key={String(opt.value)}
                onPress={() => setMaxRuntime(opt.value)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.switchRow}>
        <Text style={styles.switchLabel}>Respetar orden de sagas</Text>
        <Switch
          value={respectSagaOrder}
          onValueChange={(value) => {
            setRespectSagaOrder(value);
            setPicked(null);
          }}
          trackColor={{ false: colors.border, true: colors.primary }}
          thumbColor={colors.text}
        />
      </View>

      <Pressable
        onPress={handlePick}
        disabled={matchingMovies.length === 0}
        style={({ pressed }) => [
          styles.pickButton,
          matchingMovies.length === 0 && styles.pickButtonDisabled,
          pressed && styles.pressed,
        ]}
      >
        <Ionicons name="dice" size={20} color={colors.primaryText} />
        <Text style={styles.pickButtonText}>
          {picked ? 'Volver a sortear' : 'Sortear película'}
        </Text>
      </Pressable>

      {picked ? (
        <View style={styles.resultCard}>
          <View style={styles.resultTop}>
            {pickedPosterUrl ? (
              <Image source={{ uri: pickedPosterUrl }} style={styles.resultPoster} />
            ) : (
              <View style={[styles.resultPoster, styles.posterFallback]}>
                <Ionicons name="film-outline" size={28} color={colors.textMuted} />
              </View>
            )}
            <View style={styles.resultInfo}>
              <Text style={styles.resultBadge}>Tu elección de hoy</Text>
              <Text style={styles.resultTitle}>{picked.movie.title}</Text>
              <Text style={styles.resultMeta}>
                {picked.movie.release_year ?? '—'} ·{' '}
                {formatRuntime(picked.movie.runtime)}
              </Text>
              {picked.movie.genres.length > 0 ? (
                <Text style={styles.resultGenres} numberOfLines={2}>
                  {picked.movie.genres.map((g) => g.name).join(', ')}
                </Text>
              ) : null}
              <Text style={styles.resultStatus}>
                {MOVIE_STATUS_LABELS[picked.status].label} ·{' '}
                {DOWNLOAD_STATUS_LABELS[picked.download_status].label}
              </Text>
            </View>
          </View>

          {picked.movie.overview ? (
            <Text style={styles.resultOverview} numberOfLines={3}>
              {picked.movie.overview}
            </Text>
          ) : null}

          <View style={styles.resultActions}>
            <Pressable
              onPress={() => router.push(`/movie/${picked.tmdb_id}`)}
              style={({ pressed }) => [
                styles.openButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.openButtonText}>Abrir ficha</Text>
              <Ionicons name="arrow-forward" size={16} color={colors.primaryText} />
            </Pressable>
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  heading: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.text,
  },
  subheading: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: -spacing.sm,
  },
  filterGroup: {
    gap: spacing.xs,
  },
  filterLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
  },
  chipsRow: {
    gap: spacing.xs,
  },
  chip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.full,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
  },
  chipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  chipTextActive: {
    color: colors.primaryLight,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  switchLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  pickButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radii.lg,
    paddingVertical: 14,
  },
  pickButtonDisabled: {
    opacity: 0.45,
  },
  pickButtonText: {
    color: colors.primaryText,
    fontSize: 16,
    fontWeight: '800',
  },
  resultCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    padding: spacing.lg,
    gap: spacing.md,
  },
  resultTop: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  resultPoster: {
    width: 96,
    height: 144,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceElevated,
  },
  posterFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultInfo: {
    flex: 1,
    gap: 4,
  },
  resultBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryLight,
    textTransform: 'uppercase',
  },
  resultTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  resultMeta: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  resultGenres: {
    fontSize: 12,
    color: colors.textMuted,
  },
  resultStatus: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 4,
  },
  resultOverview: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 19,
  },
  resultActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  openButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.primary,
    borderRadius: radii.full,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  openButtonText: {
    color: colors.primaryText,
    fontSize: 13,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.8,
  },
});
