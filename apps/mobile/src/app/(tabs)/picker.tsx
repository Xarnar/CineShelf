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
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Easing,
  Image,
  type LayoutChangeEvent,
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

const ROULETTE_CARD_WIDTH = 104;
const ROULETTE_CARD_GAP = 12;
const ROULETTE_CARD_STEP = ROULETTE_CARD_WIDTH + ROULETTE_CARD_GAP;
const ROULETTE_CARD_HEIGHT = 156;
const ROULETTE_STRIP_LENGTH = 20;
const ROULETTE_TARGET_INDEX = 16;
const ROULETTE_DURATION_MS = 2200;

function buildRouletteStrip(
  candidates: UserMovieWithDetails[],
  picked: UserMovieWithDetails
): UserMovieWithDetails[] {
  const strip: UserMovieWithDetails[] = [];
  for (let i = 0; i < ROULETTE_STRIP_LENGTH; i += 1) {
    if (i === ROULETTE_TARGET_INDEX) {
      strip.push(picked);
      continue;
    }

    const prevId = i > 0 ? strip[i - 1]?.tmdb_id : undefined;
    const isAdjacentToTarget =
      i === ROULETTE_TARGET_INDEX - 1 || i === ROULETTE_TARGET_INDEX + 1;

    const pool = candidates.filter((item) => {
      if (candidates.length > 1 && item.tmdb_id === prevId) {
        return false;
      }
      if (
        candidates.length > 2 &&
        isAdjacentToTarget &&
        item.tmdb_id === picked.tmdb_id
      ) {
        return false;
      }
      if (
        candidates.length === 2 &&
        i === ROULETTE_TARGET_INDEX - 1 &&
        item.tmdb_id === picked.tmdb_id
      ) {
        return false;
      }
      return true;
    });

    const source = pool.length > 0 ? pool : candidates;
    const chosen =
      source[Math.floor(Math.random() * source.length)] ?? picked;
    strip.push(chosen);
  }
  return strip;
}

function getRouletteTranslateX(index: number, viewportWidth: number): number {
  return (
    viewportWidth / 2 - (index * ROULETTE_CARD_STEP + ROULETTE_CARD_WIDTH / 2)
  );
}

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
  const [isSpinning, setIsSpinning] = useState(false);
  const [rouletteStrip, setRouletteStrip] = useState<UserMovieWithDetails[]>([]);
  const [carouselWidth, setCarouselWidth] = useState(0);

  const translateX = useRef(new Animated.Value(0)).current;
  const spinIdRef = useRef(0);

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

  const clearRoulette = useCallback(() => {
    spinIdRef.current += 1;
    translateX.stopAnimation();
    setIsSpinning(false);
    setRouletteStrip([]);
    setPicked(null);
  }, [translateX]);

  useEffect(() => {
    return () => {
      spinIdRef.current += 1;
      translateX.stopAnimation();
    };
  }, [translateX]);

  const handleCarouselLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextWidth = event.nativeEvent.layout.width;
      setCarouselWidth(nextWidth);
      if (!isSpinning && rouletteStrip.length > 0 && nextWidth > 0) {
        translateX.setValue(
          getRouletteTranslateX(ROULETTE_TARGET_INDEX, nextWidth)
        );
      }
    },
    [isSpinning, rouletteStrip.length, translateX]
  );

  const handlePick = useCallback(() => {
    if (isSpinning || matchingMovies.length === 0) {
      return;
    }

    const exclude = picked ? [picked.tmdb_id] : undefined;
    const result = pickRandomMovie(items, filters, exclude);

    if (!result.picked) {
      clearRoulette();
      return;
    }

    const chosen = result.picked;

    if (matchingMovies.length === 1) {
      spinIdRef.current += 1;
      translateX.stopAnimation();
      setRouletteStrip([]);
      setIsSpinning(false);
      setPicked(chosen);
      return;
    }

    const strip = buildRouletteStrip(matchingMovies, chosen);
    const effectiveWidth =
      carouselWidth > 0
        ? carouselWidth
        : Dimensions.get('window').width - spacing.lg * 2;
    const currentSpinId = ++spinIdRef.current;

    setPicked(null);
    setRouletteStrip(strip);
    setIsSpinning(true);

    translateX.stopAnimation();
    translateX.setValue(getRouletteTranslateX(1, effectiveWidth));

    Animated.timing(translateX, {
      toValue: getRouletteTranslateX(ROULETTE_TARGET_INDEX, effectiveWidth),
      duration: ROULETTE_DURATION_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      if (spinIdRef.current !== currentSpinId) {
        return;
      }
      setIsSpinning(false);
      setPicked(chosen);
    });
  }, [
    isSpinning,
    matchingMovies,
    picked,
    items,
    filters,
    clearRoulette,
    translateX,
    carouselWidth,
  ]);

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
                onPress={() => {
                  setStatus(opt.value);
                  clearRoulette();
                }}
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
            onPress={() => {
              setGenre('all');
              clearRoulette();
            }}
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
                onPress={() => {
                  setGenre(genreName);
                  clearRoulette();
                }}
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
                onPress={() => {
                  setDownloadStatus(opt.value);
                  clearRoulette();
                }}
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
                onPress={() => {
                  setMaxRuntime(opt.value);
                  clearRoulette();
                }}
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
            clearRoulette();
          }}
          trackColor={{ false: colors.border, true: colors.primary }}
          thumbColor={colors.text}
        />
      </View>

      <Pressable
        onPress={handlePick}
        disabled={matchingMovies.length === 0 || isSpinning}
        style={({ pressed }) => [
          styles.pickButton,
          (matchingMovies.length === 0 || isSpinning) &&
            styles.pickButtonDisabled,
          pressed && styles.pressed,
        ]}
      >
        <Ionicons name="dice" size={20} color={colors.primaryText} />
        <Text style={styles.pickButtonText}>
          {isSpinning
            ? 'Sorteando...'
            : picked
              ? 'Volver a sortear'
              : 'Sortear película'}
        </Text>
      </Pressable>

      {rouletteStrip.length > 0 ? (
        <View style={styles.rouletteSection}>
          <View style={styles.rouletteHeader}>
            <Text style={styles.rouletteBadge}>
              {isSpinning ? 'Girando ruleta...' : '¡Película seleccionada!'}
            </Text>
            <Text style={styles.rouletteCount}>
              {matchingMovies.length} candidatas
            </Text>
          </View>

          <View
            onLayout={handleCarouselLayout}
            style={styles.rouletteViewport}
          >
            <Animated.View
              style={[
                styles.rouletteTrack,
                { transform: [{ translateX }] },
              ]}
            >
              {rouletteStrip.map((item, index) => {
                const cardPosterUrl = getTmdbImageUrl(
                  item.movie.poster_path,
                  'w342'
                );
                const isWinner =
                  !isSpinning && index === ROULETTE_TARGET_INDEX;
                const isDimmed =
                  !isSpinning && index !== ROULETTE_TARGET_INDEX;

                return (
                  <View
                    key={`${item.tmdb_id}-${index}`}
                    style={[
                      styles.rouletteCard,
                      isWinner && styles.rouletteCardWinner,
                      isDimmed && styles.rouletteCardDimmed,
                    ]}
                  >
                    {cardPosterUrl ? (
                      <Image
                        source={{ uri: cardPosterUrl }}
                        style={styles.roulettePoster}
                      />
                    ) : (
                      <View style={styles.rouletteFallback}>
                        <Ionicons
                          name="film-outline"
                          size={24}
                          color={colors.textMuted}
                        />
                        <Text
                          style={styles.rouletteFallbackTitle}
                          numberOfLines={2}
                        >
                          {item.movie.title}
                        </Text>
                      </View>
                    )}
                  </View>
                );
              })}
            </Animated.View>

            <View pointerEvents="none" style={styles.rouletteOverlay}>
              <View style={styles.rouletteFrame}>
                <View style={styles.roulettePipTop} />
                <View style={styles.roulettePipBottom} />
              </View>
            </View>
          </View>
        </View>
      ) : null}

      {!isSpinning && picked ? (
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
  rouletteSection: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    padding: spacing.md,
    gap: spacing.sm,
  },
  rouletteHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rouletteBadge: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryLight,
    textTransform: 'uppercase',
  },
  rouletteCount: {
    fontSize: 12,
    color: colors.textMuted,
  },
  rouletteViewport: {
    position: 'relative',
    overflow: 'hidden',
    height: ROULETTE_CARD_HEIGHT + 24,
    justifyContent: 'center',
    backgroundColor: colors.background,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rouletteTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ROULETTE_CARD_GAP,
  },
  rouletteCard: {
    width: ROULETTE_CARD_WIDTH,
    height: ROULETTE_CARD_HEIGHT,
    borderRadius: radii.md,
    overflow: 'hidden',
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rouletteCardWinner: {
    borderColor: colors.primary,
    borderWidth: 2,
  },
  rouletteCardDimmed: {
    opacity: 0.4,
  },
  roulettePoster: {
    width: '100%',
    height: '100%',
  },
  rouletteFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xs,
    gap: 6,
  },
  rouletteFallbackTitle: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
    textAlign: 'center',
  },
  rouletteOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rouletteFrame: {
    width: ROULETTE_CARD_WIDTH + 8,
    height: ROULETTE_CARD_HEIGHT + 8,
    borderRadius: radii.md + 2,
    borderWidth: 2.5,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  roulettePipTop: {
    width: 10,
    height: 10,
    backgroundColor: colors.primary,
    transform: [{ translateY: -5 }, { rotate: '45deg' }],
  },
  roulettePipBottom: {
    width: 10,
    height: 10,
    backgroundColor: colors.primary,
    transform: [{ translateY: 5 }, { rotate: '45deg' }],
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
