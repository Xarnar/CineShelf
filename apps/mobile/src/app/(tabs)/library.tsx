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
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { fetchUserLibrary } from '@/lib/library';
import { colors, radii, sharedStyles, spacing } from '@/lib/theme';
import {
  getLibrary,
  getVlcConfig,
  isVlcConfigReady,
  LIBRARY_TIMEOUT_MS,
} from '@/lib/vlcClient';
import { useAuth } from '@/providers/AuthProvider';

type StatusFilter = MovieStatus | 'all';
type DownloadFilter = DownloadStatus | 'all';

interface FilterDraft {
  status: StatusFilter;
  download: DownloadFilter;
  genre: string;
  onlyUnrated: boolean;
  minRating: number | null;
  maxRating: number | null;
}

const DEFAULT_FILTERS: FilterDraft = {
  status: 'all',
  download: 'all',
  genre: 'all',
  onlyUnrated: false,
  minRating: null,
  maxRating: null,
};

const RATING_STEP = 0.5;
const RATING_MIN_VALUE = 0.5;
const RATING_MAX_VALUE = 5.0;

const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'Todas' },
  { value: 'pending', label: MOVIE_STATUS_LABELS.pending.label },
  { value: 'watched', label: MOVIE_STATUS_LABELS.watched.label },
  { value: 'abandoned', label: MOVIE_STATUS_LABELS.abandoned.label },
];

const DOWNLOAD_FILTERS: Array<{ value: DownloadFilter; label: string }> = [
  { value: 'all', label: 'Todas' },
  { value: 'not_requested', label: DOWNLOAD_STATUS_LABELS.not_requested.label },
  { value: 'to_download', label: DOWNLOAD_STATUS_LABELS.to_download.label },
  { value: 'downloading', label: DOWNLOAD_STATUS_LABELS.downloading.label },
  { value: 'downloaded', label: DOWNLOAD_STATUS_LABELS.downloaded.label },
];

function formatRatingBound(value: number | null): string {
  return value === null ? 'Cualquiera' : `${value.toFixed(1)}★`;
}

export default function LibraryScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<UserMovieWithDetails[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [appliedFilters, setAppliedFilters] = useState<FilterDraft>(DEFAULT_FILTERS);
  const [draftFilters, setDraftFilters] = useState<FilterDraft>(DEFAULT_FILTERS);
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pcTmdbIds, setPcTmdbIds] = useState<Set<number>>(() => new Set());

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

  const loadPcLibrary = useCallback(async (isActive?: () => boolean) => {
    try {
      const config = await getVlcConfig();
      if (isActive && !isActive()) return;
      if (!isVlcConfigReady(config)) {
        setPcTmdbIds(new Set());
        return;
      }
      const matches = await getLibrary(config, { timeoutMs: LIBRARY_TIMEOUT_MS });
      if (isActive && !isActive()) return;
      setPcTmdbIds(new Set(matches.map((match) => match.tmdbId)));
    } catch {
      if (isActive && !isActive()) return;
      setPcTmdbIds(new Set());
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void loadLibrary(false);
      void loadPcLibrary(() => active);
      return () => {
        active = false;
      };
    }, [loadLibrary, loadPcLibrary])
  );

  useRealtimeSync({
    tables: ['user_movies'],
    onSync: () => {
      void loadLibrary(false);
    },
  });

  const availableGenres = useMemo(() => extractAvailableGenres(items), [items]);

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (appliedFilters.status !== 'all') count += 1;
    if (appliedFilters.download !== 'all') count += 1;
    if (appliedFilters.genre !== 'all') count += 1;
    if (
      appliedFilters.onlyUnrated ||
      appliedFilters.minRating !== null ||
      appliedFilters.maxRating !== null
    ) {
      count += 1;
    }
    return count;
  }, [appliedFilters]);

  const openFilterModal = () => {
    setDraftFilters(appliedFilters);
    setIsFilterModalOpen(true);
  };

  const closeFilterModal = () => {
    setIsFilterModalOpen(false);
  };

  const clearAllAppliedFilters = () => {
    setAppliedFilters(DEFAULT_FILTERS);
  };

  const clearDraftFilters = () => {
    setDraftFilters(DEFAULT_FILTERS);
  };

  const applyDraftFilters = () => {
    setAppliedFilters(draftFilters);
    setIsFilterModalOpen(false);
  };

  const stepMinRating = (direction: 'down' | 'up') => {
    setDraftFilters((prev) => {
      let nextMin: number | null;
      if (direction === 'up') {
        if (prev.minRating === null) {
          nextMin = RATING_MIN_VALUE;
        } else if (prev.minRating >= RATING_MAX_VALUE) {
          nextMin = RATING_MAX_VALUE;
        } else {
          nextMin = Math.round((prev.minRating + RATING_STEP) * 10) / 10;
        }
      } else {
        if (prev.minRating === null || prev.minRating <= RATING_MIN_VALUE) {
          nextMin = null;
        } else {
          nextMin = Math.round((prev.minRating - RATING_STEP) * 10) / 10;
        }
      }

      let nextMax = prev.maxRating;
      if (nextMin !== null && nextMax !== null && nextMin > nextMax) {
        nextMax = nextMin;
      }

      return {
        ...prev,
        onlyUnrated: false,
        minRating: nextMin,
        maxRating: nextMax,
      };
    });
  };

  const stepMaxRating = (direction: 'down' | 'up') => {
    setDraftFilters((prev) => {
      let nextMax: number | null;
      if (direction === 'down') {
        if (prev.maxRating === null) {
          nextMax = RATING_MAX_VALUE;
        } else if (prev.maxRating <= RATING_MIN_VALUE) {
          nextMax = RATING_MIN_VALUE;
        } else {
          nextMax = Math.round((prev.maxRating - RATING_STEP) * 10) / 10;
        }
      } else {
        if (prev.maxRating === null || prev.maxRating >= RATING_MAX_VALUE) {
          nextMax = null;
        } else {
          nextMax = Math.round((prev.maxRating + RATING_STEP) * 10) / 10;
        }
      }

      let nextMin = prev.minRating;
      if (nextMax !== null && nextMin !== null && nextMax < nextMin) {
        nextMin = nextMax;
      }

      return {
        ...prev,
        onlyUnrated: false,
        minRating: nextMin,
        maxRating: nextMax,
      };
    });
  };

  const applyQuickRatingPreset = (min: number | null, max: number | null) => {
    setDraftFilters((prev) => ({
      ...prev,
      onlyUnrated: false,
      minRating: min,
      maxRating: max,
    }));
  };

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return items.filter((item) => {
      if (appliedFilters.status !== 'all' && item.status !== appliedFilters.status) {
        return false;
      }
      if (
        appliedFilters.download !== 'all' &&
        item.download_status !== appliedFilters.download
      ) {
        return false;
      }
      if (appliedFilters.genre !== 'all') {
        const hasGenre = (item.movie.genres ?? []).some(
          (g) => g.name.trim() === appliedFilters.genre
        );
        if (!hasGenre) {
          return false;
        }
      }
      if (appliedFilters.onlyUnrated) {
        if (item.rating !== null) {
          return false;
        }
      } else {
        if (
          appliedFilters.minRating !== null &&
          (item.rating === null || item.rating < appliedFilters.minRating)
        ) {
          return false;
        }
        if (
          appliedFilters.maxRating !== null &&
          (item.rating === null || item.rating > appliedFilters.maxRating)
        ) {
          return false;
        }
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
  }, [items, searchQuery, appliedFilters]);

  if (isLoading) {
    return (
      <View style={sharedStyles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const isFourHalfPlusPreset =
    !draftFilters.onlyUnrated &&
    draftFilters.minRating === 4.5 &&
    draftFilters.maxRating === null;
  const isFiveOnlyPreset =
    !draftFilters.onlyUnrated &&
    draftFilters.minRating === 5 &&
    draftFilters.maxRating === 5;

  return (
    <View style={sharedStyles.screen}>
      <View style={styles.controls}>
        <View style={styles.searchRow}>
          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={18} color={colors.textMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Título o director..."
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

          <Pressable
            onPress={openFilterModal}
            style={({ pressed }) => [
              styles.filterButton,
              activeFiltersCount > 0 && styles.filterButtonActive,
              pressed && styles.pressed,
            ]}
            accessibilityLabel="Abrir filtros"
          >
            <Ionicons
              name="options-outline"
              size={18}
              color={activeFiltersCount > 0 ? colors.primaryLight : colors.text}
            />
            <Text
              style={[
                styles.filterButtonText,
                activeFiltersCount > 0 && styles.filterButtonTextActive,
              ]}
            >
              {activeFiltersCount > 0 ? `Filtros (${activeFiltersCount})` : 'Filtros'}
            </Text>
          </Pressable>

          {activeFiltersCount > 0 ? (
            <Pressable
              onPress={clearAllAppliedFilters}
              style={({ pressed }) => [
                styles.clearQuickButton,
                pressed && styles.pressed,
              ]}
              accessibilityLabel="Limpiar filtros activos"
            >
              <Ionicons name="close" size={18} color={colors.textSecondary} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {error ? (
        <Text style={styles.errorText}>{error}</Text>
      ) : null}

      <FlatList
        data={filteredItems}
        extraData={pcTmdbIds}
        keyExtractor={(item) => item.id}
        numColumns={2}
        columnWrapperStyle={styles.gridRow}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => {
              void loadLibrary(true);
              void loadPcLibrary();
            }}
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
            ) : activeFiltersCount > 0 ? (
              <Pressable
                onPress={clearAllAppliedFilters}
                style={styles.emptyCta}
              >
                <Text style={styles.emptyCtaText}>Limpiar filtros</Text>
              </Pressable>
            ) : null}
          </View>
        }
        renderItem={({ item }) => {
          const posterUrl = getTmdbImageUrl(item.movie.poster_path, 'w342');
          const statusMeta = MOVIE_STATUS_LABELS[item.status];
          const downloadMeta = DOWNLOAD_STATUS_LABELS[item.download_status];
          const isOnPc = pcTmdbIds.has(item.tmdb_id);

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
                {isOnPc ? (
                  <View style={styles.pcBadge}>
                    <Ionicons
                      name="tv-outline"
                      size={11}
                      color={colors.primaryLight}
                    />
                    <Text style={styles.pcBadgeText}>En PC</Text>
                  </View>
                ) : null}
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

      <Modal
        visible={isFilterModalOpen}
        animationType="slide"
        transparent
        onRequestClose={closeFilterModal}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalBackdropTap} onPress={closeFilterModal} />
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Filtros</Text>
              <Pressable
                onPress={closeFilterModal}
                style={styles.modalCloseButton}
                accessibilityLabel="Cerrar filtros"
              >
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </Pressable>
            </View>

            <ScrollView
              style={styles.modalScroll}
              contentContainerStyle={styles.modalScrollContent}
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.modalSection}>
                <Text style={styles.sectionTitle}>Estado</Text>
                <View style={styles.chipsWrap}>
                  {STATUS_FILTERS.map((chip) => {
                    const active = draftFilters.status === chip.value;
                    return (
                      <Pressable
                        key={chip.value}
                        onPress={() =>
                          setDraftFilters((prev) => ({ ...prev, status: chip.value }))
                        }
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text
                          style={[styles.chipText, active && styles.chipTextActive]}
                        >
                          {chip.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.modalSection}>
                <Text style={styles.sectionTitle}>Descarga</Text>
                <View style={styles.chipsWrap}>
                  {DOWNLOAD_FILTERS.map((chip) => {
                    const active = draftFilters.download === chip.value;
                    return (
                      <Pressable
                        key={chip.value}
                        onPress={() =>
                          setDraftFilters((prev) => ({ ...prev, download: chip.value }))
                        }
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text
                          style={[styles.chipText, active && styles.chipTextActive]}
                        >
                          {chip.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.modalSection}>
                <Text style={styles.sectionTitle}>Género</Text>
                {availableGenres.length > 0 ? (
                  <View style={styles.chipsWrap}>
                    <Pressable
                      onPress={() =>
                        setDraftFilters((prev) => ({ ...prev, genre: 'all' }))
                      }
                      style={[
                        styles.chip,
                        draftFilters.genre === 'all' && styles.chipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          draftFilters.genre === 'all' && styles.chipTextActive,
                        ]}
                      >
                        Todos
                      </Text>
                    </Pressable>
                    {availableGenres.map((genre) => {
                      const active = draftFilters.genre === genre;
                      return (
                        <Pressable
                          key={genre}
                          onPress={() =>
                            setDraftFilters((prev) => ({ ...prev, genre }))
                          }
                          style={[styles.chip, active && styles.chipActive]}
                        >
                          <Text
                            style={[styles.chipText, active && styles.chipTextActive]}
                          >
                            {genre}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : (
                  <Text style={styles.mutedHint}>No hay géneros disponibles.</Text>
                )}
              </View>

              <View style={styles.modalSection}>
                <Text style={styles.sectionTitle}>Mi calificación</Text>

                <View style={styles.unratedRow}>
                  <Text style={styles.unratedLabel}>Solo sin calificar</Text>
                  <Switch
                    value={draftFilters.onlyUnrated}
                    onValueChange={(value) =>
                      setDraftFilters((prev) => ({
                        ...prev,
                        onlyUnrated: value,
                      }))
                    }
                    trackColor={{
                      false: colors.surfaceElevated,
                      true: colors.primaryBorder,
                    }}
                    thumbColor={
                      draftFilters.onlyUnrated ? colors.primary : colors.textSecondary
                    }
                  />
                </View>

                <View
                  style={[
                    styles.ratingRangeBlock,
                    draftFilters.onlyUnrated && styles.ratingRangeDimmed,
                  ]}
                >
                  <View style={styles.chipsWrap}>
                    <Pressable
                      onPress={() => applyQuickRatingPreset(4.5, null)}
                      style={[
                        styles.chip,
                        isFourHalfPlusPreset && styles.chipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          isFourHalfPlusPreset && styles.chipTextActive,
                        ]}
                      >
                        4.5★+
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => applyQuickRatingPreset(5, 5)}
                      style={[
                        styles.chip,
                        isFiveOnlyPreset && styles.chipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          isFiveOnlyPreset && styles.chipTextActive,
                        ]}
                      >
                        Solo 5★
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.stepperRow}>
                    <Text style={styles.stepperLabel}>Mínima</Text>
                    <View style={styles.stepperControls}>
                      <Pressable
                        onPress={() => stepMinRating('down')}
                        disabled={draftFilters.minRating === null}
                        style={[
                          styles.stepButton,
                          draftFilters.minRating === null && styles.stepButtonDisabled,
                        ]}
                        accessibilityLabel="Disminuir calificación mínima"
                      >
                        <Ionicons
                          name="remove"
                          size={18}
                          color={
                            draftFilters.minRating === null
                              ? colors.textMuted
                              : colors.text
                          }
                        />
                      </Pressable>
                      <Text
                        style={[
                          styles.stepperValue,
                          draftFilters.minRating !== null && styles.stepperValueActive,
                        ]}
                      >
                        {formatRatingBound(draftFilters.minRating)}
                      </Text>
                      <Pressable
                        onPress={() => stepMinRating('up')}
                        disabled={draftFilters.minRating === RATING_MAX_VALUE}
                        style={[
                          styles.stepButton,
                          draftFilters.minRating === RATING_MAX_VALUE &&
                            styles.stepButtonDisabled,
                        ]}
                        accessibilityLabel="Aumentar calificación mínima"
                      >
                        <Ionicons
                          name="add"
                          size={18}
                          color={
                            draftFilters.minRating === RATING_MAX_VALUE
                              ? colors.textMuted
                              : colors.text
                          }
                        />
                      </Pressable>
                    </View>
                  </View>

                  <View style={styles.stepperRow}>
                    <Text style={styles.stepperLabel}>Máxima</Text>
                    <View style={styles.stepperControls}>
                      <Pressable
                        onPress={() => stepMaxRating('down')}
                        disabled={draftFilters.maxRating === RATING_MIN_VALUE}
                        style={[
                          styles.stepButton,
                          draftFilters.maxRating === RATING_MIN_VALUE &&
                            styles.stepButtonDisabled,
                        ]}
                        accessibilityLabel="Disminuir calificación máxima"
                      >
                        <Ionicons
                          name="remove"
                          size={18}
                          color={
                            draftFilters.maxRating === RATING_MIN_VALUE
                              ? colors.textMuted
                              : colors.text
                          }
                        />
                      </Pressable>
                      <Text
                        style={[
                          styles.stepperValue,
                          draftFilters.maxRating !== null && styles.stepperValueActive,
                        ]}
                      >
                        {formatRatingBound(draftFilters.maxRating)}
                      </Text>
                      <Pressable
                        onPress={() => stepMaxRating('up')}
                        disabled={draftFilters.maxRating === null}
                        style={[
                          styles.stepButton,
                          draftFilters.maxRating === null && styles.stepButtonDisabled,
                        ]}
                        accessibilityLabel="Aumentar calificación máxima"
                      >
                        <Ionicons
                          name="add"
                          size={18}
                          color={
                            draftFilters.maxRating === null
                              ? colors.textMuted
                              : colors.text
                          }
                        />
                      </Pressable>
                    </View>
                  </View>
                </View>
              </View>
            </ScrollView>

            <View
              style={[
                styles.modalFooter,
                { paddingBottom: Math.max(insets.bottom, spacing.lg) },
              ]}
            >
              <Pressable
                onPress={clearDraftFilters}
                style={({ pressed }) => [
                  styles.modalClearButton,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.modalClearButtonText}>Limpiar</Text>
              </Pressable>
              <Pressable
                onPress={applyDraftFilters}
                style={({ pressed }) => [
                  styles.modalApplyButton,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.modalApplyButtonText}>Aplicar filtros</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  controls: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  searchBox: {
    flex: 1,
    minWidth: 0,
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
  filterButton: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 42,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
  },
  filterButtonActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  filterButtonText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  filterButtonTextActive: {
    color: colors.primaryLight,
  },
  clearQuickButton: {
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    width: 42,
    height: 42,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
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
  pcBadge: {
    position: 'absolute',
    top: spacing.xs,
    left: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(9, 9, 11, 0.88)',
    borderRadius: radii.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  pcBadgeText: {
    color: colors.primaryLight,
    fontSize: 10,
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'flex-end',
  },
  modalBackdropTap: {
    flex: 1,
  },
  modalSheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.border,
    maxHeight: '88%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '700',
  },
  modalCloseButton: {
    padding: spacing.xs,
  },
  modalScroll: {
    flexGrow: 0,
  },
  modalScrollContent: {
    padding: spacing.lg,
    gap: spacing.xl,
  },
  modalSection: {
    gap: spacing.sm,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  mutedHint: {
    color: colors.textMuted,
    fontSize: 13,
  },
  unratedRow: {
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
  unratedLabel: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  ratingRangeBlock: {
    gap: spacing.sm,
  },
  ratingRangeDimmed: {
    opacity: 0.45,
  },
  stepperRow: {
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
  stepperLabel: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  stepButton: {
    width: 34,
    height: 34,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonDisabled: {
    opacity: 0.45,
  },
  stepperValue: {
    minWidth: 82,
    textAlign: 'center',
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  stepperValueActive: {
    color: colors.primaryLight,
  },
  modalFooter: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.background,
  },
  modalClearButton: {
    flex: 1,
    height: 44,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalClearButtonText: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  modalApplyButton: {
    flex: 2,
    height: 44,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalApplyButtonText: {
    color: colors.primaryText,
    fontSize: 14,
    fontWeight: '700',
  },
});
