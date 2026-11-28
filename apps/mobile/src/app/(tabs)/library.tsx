import {
  DOWNLOAD_STATUS_LABELS,
  extractAvailableGenres,
  getTmdbImageUrl,
  MOVIE_STATUS_LABELS,
  type DownloadStatus,
  type MovieStatus,
  type UserMovieWithDetails,
} from '@cineshelf/shared';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { fetchUserLibrary } from '@/lib/library';
import { colors, radii, sharedStyles, spacing } from '@/lib/theme';
import { useAuth } from '@/providers/AuthProvider';

type StatusFilter = MovieStatus | 'all';
type DownloadFilter = DownloadStatus | 'all';
type RatingFilter = 'all' | '4_plus' | '3_plus' | 'unrated';

const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'Todas' },
  { value: 'pending', label: MOVIE_STATUS_LABELS.pending.label },
  { value: 'watched', label: MOVIE_STATUS_LABELS.watched.label },
  { value: 'abandoned', label: MOVIE_STATUS_LABELS.abandoned.label },
];

const DOWNLOAD_FILTERS: Array<{ value: DownloadFilter; label: string }> = [
  { value: 'all', label: 'Descarga: Todas' },
  { value: 'to_download', label: DOWNLOAD_STATUS_LABELS.to_download.label },
  { value: 'downloading', label: DOWNLOAD_STATUS_LABELS.downloading.label },
  { value: 'downloaded', label: DOWNLOAD_STATUS_LABELS.downloaded.label },
  { value: 'not_requested', label: DOWNLOAD_STATUS_LABELS.not_requested.label },
];

const RATING_FILTERS: Array<{ value: RatingFilter; label: string }> = [
  { value: 'all', label: 'Todas' },
  { value: '4_plus', label: '4★+' },
  { value: '3_plus', label: '3★+' },
  { value: 'unrated', label: 'Sin calificar' },
];

export default function LibraryScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<UserMovieWithDetails[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [downloadFilter, setDownloadFilter] = useState<DownloadFilter>('all');
  const [genreFilter, setGenreFilter] = useState<string>('all');
  const [ratingFilter, setRatingFilter] = useState<RatingFilter>('all');
  const [error, setError] = useState<string | null>(null);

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
      setError(null);

      try {
        const data = await fetchUserLibrary(user.id);
        setItems(data);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'No se pudo cargar la biblioteca.'
        );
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

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }
      if (downloadFilter !== 'all' && item.download_status !== downloadFilter) {
        return false;
      }
      if (genreFilter !== 'all') {
        const hasGenre = (item.movie.genres ?? []).some(
          (g) => g.name.trim() === genreFilter
        );
        if (!hasGenre) {
          return false;
        }
      }
      if (ratingFilter === '4_plus' && (item.rating === null || item.rating < 4)) {
        return false;
      }
      if (ratingFilter === '3_plus' && (item.rating === null || item.rating < 3)) {
        return false;
      }
      if (ratingFilter === 'unrated' && item.rating !== null) {
        return false;
      }
      if (query) {
        const titleMatch = item.movie.title.toLowerCase().includes(query);
        const originalMatch =
          item.movie.original_title?.toLowerCase().includes(query) ?? false;
        const directorMatch =
          item.movie.director?.toLowerCase().includes(query) ?? false;
        if (!titleMatch && !originalMatch && !directorMatch) {
          return false;
        }
      }
      return true;
    });
  }, [items, searchQuery, statusFilter, downloadFilter, genreFilter, ratingFilter]);

  if (isLoading) {
    return (
      <View style={sharedStyles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={sharedStyles.screen}>
      <View style={styles.controls}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Filtrar por título o director..."
            placeholderTextColor={colors.textMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
            returnKeyType="search"
          />
          {searchQuery ? (
            <Pressable onPress={() => setSearchQuery('')}>
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
        >
          {STATUS_FILTERS.map((chip) => {
            const active = statusFilter === chip.value;
            return (
              <Pressable
                key={chip.value}
                onPress={() => setStatusFilter(chip.value)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {chip.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
        >
          {DOWNLOAD_FILTERS.map((chip) => {
            const active = downloadFilter === chip.value;
            return (
              <Pressable
                key={chip.value}
                onPress={() => setDownloadFilter(chip.value)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {chip.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
        >
          {RATING_FILTERS.map((chip) => {
            const active = ratingFilter === chip.value;
            return (
              <Pressable
                key={chip.value}
                onPress={() => setRatingFilter(chip.value)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {chip.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {availableGenres.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsRow}
          >
            <Pressable
              onPress={() => setGenreFilter('all')}
              style={[styles.chip, genreFilter === 'all' && styles.chipActive]}
            >
              <Text
                style={[
                  styles.chipText,
                  genreFilter === 'all' && styles.chipTextActive,
                ]}
              >
                Todos los géneros
              </Text>
            </Pressable>
            {availableGenres.map((genre) => {
              const active = genreFilter === genre;
              return (
                <Pressable
                  key={genre}
                  onPress={() => setGenreFilter(genre)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {genre}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
      </View>

      {error ? (
        <Text style={styles.errorText}>{error}</Text>
      ) : null}

      <FlatList
        data={filteredItems}
        keyExtractor={(item) => item.id}
        numColumns={2}
        columnWrapperStyle={styles.gridRow}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void loadLibrary(true)}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Ionicons name="film-outline" size={34} color={colors.textMuted} />
            <Text style={styles.emptyTitle}>
              {items.length === 0
                ? 'Tu biblioteca está vacía'
                : 'No hay películas con estos filtros'}
            </Text>
            {items.length === 0 ? (
              <Pressable
                onPress={() => router.push('/(tabs)/search')}
                style={styles.emptyCta}
              >
                <Text style={styles.emptyCtaText}>Buscar películas</Text>
              </Pressable>
            ) : null}
          </View>
        }
        renderItem={({ item }) => {
          const posterUrl = getTmdbImageUrl(item.movie.poster_path, 'w342');
          const statusMeta = MOVIE_STATUS_LABELS[item.status];
          const downloadMeta = DOWNLOAD_STATUS_LABELS[item.download_status];

          return (
            <Pressable
              onPress={() => router.push(`/movie/${item.tmdb_id}`)}
              style={({ pressed }) => [
                styles.card,
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.posterContainer}>
                {posterUrl ? (
                  <Image source={{ uri: posterUrl }} style={styles.poster} />
                ) : (
                  <View style={[styles.poster, styles.posterFallback]}>
                    <Ionicons name="film-outline" size={28} color={colors.textMuted} />
                  </View>
                )}
                {item.rating !== null ? (
                  <View style={styles.ratingBadge}>
                    <Text style={styles.ratingBadgeText}>
                      ★ {item.rating.toFixed(1)}
                    </Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.cardBody}>
                <Text style={styles.cardTitle} numberOfLines={2}>
                  {item.movie.title}
                </Text>
                <Text style={styles.cardYear}>
                  {item.movie.release_year ?? '—'}
                </Text>
                <View style={styles.badgesRow}>
                  <View
                    style={[
                      styles.badge,
                      { borderColor: statusMeta.color },
                    ]}
                  >
                    <Text style={[styles.badgeText, { color: statusMeta.color }]}>
                      {statusMeta.label}
                    </Text>
                  </View>
                  {item.download_status !== 'not_requested' ? (
                    <View
                      style={[
                        styles.badge,
                        { borderColor: downloadMeta.color },
                      ]}
                    >
                      <Text
                        style={[styles.badgeText, { color: downloadMeta.color }]}
                        numberOfLines={1}
                      >
                        {downloadMeta.label}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  controls: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    height: 42,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
  },
  chipsRow: {
    gap: spacing.xs,
    paddingVertical: 2,
  },
  chip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.full,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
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
  errorText: {
    color: colors.dangerText,
    fontSize: 13,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  listContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  gridRow: {
    gap: spacing.md,
  },
  card: {
    flex: 1,
    maxWidth: '48.5%',
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  posterContainer: {
    position: 'relative',
    aspectRatio: 2 / 3,
    backgroundColor: colors.surfaceElevated,
  },
  poster: {
    width: '100%',
    height: '100%',
  },
  posterFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  ratingBadge: {
    position: 'absolute',
    top: spacing.xs,
    right: spacing.xs,
    backgroundColor: 'rgba(9, 9, 11, 0.85)',
    borderRadius: radii.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  ratingBadgeText: {
    color: colors.primaryLight,
    fontSize: 11,
    fontWeight: '700',
  },
  cardBody: {
    padding: spacing.sm,
    gap: 4,
  },
  cardTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  cardYear: {
    fontSize: 11,
    color: colors.textMuted,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 2,
  },
  badge: {
    borderWidth: 1,
    borderRadius: radii.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxl * 2,
    gap: spacing.md,
  },
  emptyTitle: {
    color: colors.textSecondary,
    fontSize: 15,
    textAlign: 'center',
  },
  emptyCta: {
    backgroundColor: colors.primary,
    borderRadius: radii.full,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  emptyCtaText: {
    color: colors.primaryText,
    fontWeight: '700',
    fontSize: 13,
  },
  pressed: {
    opacity: 0.8,
  },
});
