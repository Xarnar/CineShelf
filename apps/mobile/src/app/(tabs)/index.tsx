import {
  computeDashboardStats,
  getTmdbImageUrl,
  type UserMovieWithDetails,
} from '@cineshelf/shared';
import { Ionicons } from '@expo/vector-icons';
import { type Href, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { fetchUserLibrary, formatRuntime } from '@/lib/library';
import { colors, radii, sharedStyles, spacing } from '@/lib/theme';
import { useAuth } from '@/providers/AuthProvider';

export default function DashboardScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<UserMovieWithDetails[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(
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
            : 'No se pudo cargar tu biblioteca.'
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
      void loadData(false);
    }, [loadData])
  );

  useRealtimeSync({
    tables: ['user_movies'],
    onSync: () => {
      void loadData(false);
    },
  });

  const stats = useMemo(() => computeDashboardStats(items), [items]);

  if (isLoading) {
    return (
      <View style={sharedStyles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={sharedStyles.screen}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={() => void loadData(true)}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
    >
      <View style={styles.headerRow}>
        <View style={styles.headerTextWrap}>
          <Text style={styles.greeting}>Tu CineShelf</Text>
          <Text style={styles.subtitle}>
            {stats.totalMovies === 0
              ? 'Empieza añadiendo películas desde Buscar'
              : `${stats.totalMovies} películas en tu biblioteca`}
          </Text>
        </View>
      </View>

      {error ? (
        <View style={styles.errorBanner}>
          <Ionicons name="alert-circle-outline" size={18} color={colors.dangerText} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      <Pressable
        onPress={() => router.push('/(tabs)/picker')}
        style={({ pressed }) => [
          styles.pickerCta,
          pressed && styles.pressed,
        ]}
      >
        <View style={styles.pickerCtaLeft}>
          <Text style={styles.pickerCtaTitle}>🎲 ¿Qué veo hoy?</Text>
          <Text style={styles.pickerCtaSubtitle}>
            Sortea una película según tus filtros
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={22} color={colors.primaryText} />
      </Pressable>

      <Pressable
        onPress={() => router.push('/recommendations' as Href)}
        style={({ pressed }) => [
          styles.aiCta,
          pressed && styles.pressed,
        ]}
      >
        <View style={styles.aiCtaLeft}>
          <Text style={styles.aiCtaTitle}>✨ Recomendaciones IA</Text>
          <Text style={styles.aiCtaSubtitle}>
            Sugerencias personalizadas sin spoilers
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={colors.primaryLight} />
      </Pressable>

      <View style={styles.metricsGrid}>
        <View style={styles.metricCard}>
          <Text style={styles.metricValue}>{stats.pendingCount}</Text>
          <Text style={styles.metricLabel}>Pendientes</Text>
        </View>
        <View style={styles.metricCard}>
          <Text style={[styles.metricValue, { color: colors.successText }]}>
            {stats.watchedCount}
          </Text>
          <Text style={styles.metricLabel}>Vistas</Text>
        </View>
        <View style={styles.metricCard}>
          <Text style={[styles.metricValue, { color: colors.primaryLight }]}>
            {stats.toDownloadCount}
          </Text>
          <Text style={styles.metricLabel}>Por descargar</Text>
        </View>
      </View>

      <View style={styles.insightsRow}>
        <View style={styles.insightCard}>
          <Text style={styles.insightLabel}>Género más visto</Text>
          <Text style={styles.insightValue} numberOfLines={1}>
            {stats.mostWatchedGenre ? stats.mostWatchedGenre.name : '—'}
          </Text>
          <Text style={styles.insightMeta}>
            {stats.mostWatchedGenre
              ? `${stats.mostWatchedGenre.count} ${
                  stats.mostWatchedGenre.count === 1 ? 'película' : 'películas'
                }`
              : 'Sin datos aún'}
          </Text>
        </View>

        <View style={styles.insightCard}>
          <Text style={styles.insightLabel}>Género mejor puntuado</Text>
          <Text style={styles.insightValue} numberOfLines={1}>
            {stats.topRatedGenre ? stats.topRatedGenre.name : '—'}
          </Text>
          <Text style={styles.insightMeta}>
            {stats.topRatedGenre
              ? `${stats.topRatedGenre.averageRating.toFixed(1)} ★ promedio`
              : 'Sin puntuaciones'}
          </Text>
        </View>
      </View>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Últimas vistas</Text>
        {stats.recentlyWatched.length > 0 ? (
          <Pressable onPress={() => router.push('/(tabs)/library')}>
            <Text style={styles.sectionLink}>Ver biblioteca</Text>
          </Pressable>
        ) : null}
      </View>

      {stats.recentlyWatched.length === 0 ? (
        <View style={styles.emptyCard}>
          <Ionicons name="film-outline" size={28} color={colors.textMuted} />
          <Text style={styles.emptyText}>
            Aún no has marcado películas como vistas.
          </Text>
          <Pressable
            onPress={() => router.push('/(tabs)/search')}
            style={({ pressed }) => [
              styles.secondaryButton,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.secondaryButtonText}>Buscar en TMDB</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.recentList}>
          {stats.recentlyWatched.map((item) => {
            const posterUrl = getTmdbImageUrl(item.movie.poster_path, 'w185');
            return (
              <Pressable
                key={item.id}
                onPress={() => router.push(`/movie/${item.tmdb_id}`)}
                style={({ pressed }) => [
                  styles.recentItem,
                  pressed && styles.pressed,
                ]}
              >
                {posterUrl ? (
                  <Image source={{ uri: posterUrl }} style={styles.recentPoster} />
                ) : (
                  <View style={[styles.recentPoster, styles.posterFallback]}>
                    <Ionicons name="film-outline" size={20} color={colors.textMuted} />
                  </View>
                )}
                <View style={styles.recentInfo}>
                  <Text style={styles.recentTitle} numberOfLines={1}>
                    {item.movie.title}
                  </Text>
                  <Text style={styles.recentMeta}>
                    {item.movie.release_year ?? '—'} · {formatRuntime(item.movie.runtime)}
                  </Text>
                  {item.rating !== null ? (
                    <Text style={styles.recentRating}>
                      ★ {item.rating.toFixed(1)}
                    </Text>
                  ) : null}
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </Pressable>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTextWrap: {
    flex: 1,
  },
  greeting: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.text,
  },
  subtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.dangerSoft,
    borderColor: colors.dangerBorder,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  errorText: {
    color: colors.dangerText,
    fontSize: 13,
    flex: 1,
  },
  pickerCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.primary,
    borderRadius: radii.lg,
    padding: spacing.lg,
  },
  pickerCtaLeft: {
    flex: 1,
    gap: 2,
  },
  pickerCtaTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.primaryText,
  },
  pickerCtaSubtitle: {
    fontSize: 13,
    color: colors.primaryText,
    opacity: 0.85,
  },
  aiCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
    borderWidth: 1,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  aiCtaLeft: {
    flex: 1,
    gap: 2,
  },
  aiCtaTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.primaryLight,
  },
  aiCtaSubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  metricsGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  metricCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    alignItems: 'center',
  },
  metricValue: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.text,
  },
  metricLabel: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
    textAlign: 'center',
  },
  insightsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  insightCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 4,
  },
  insightLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
    textTransform: 'uppercase',
  },
  insightValue: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  insightMeta: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
  },
  sectionLink: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primaryLight,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.sm,
  },
  emptyText: {
    color: colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
  },
  secondaryButton: {
    marginTop: spacing.xs,
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
    borderWidth: 1,
    borderRadius: radii.full,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  secondaryButtonText: {
    color: colors.primaryLight,
    fontSize: 13,
    fontWeight: '700',
  },
  recentList: {
    gap: spacing.sm,
  },
  recentItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm,
  },
  recentPoster: {
    width: 48,
    height: 72,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceElevated,
  },
  posterFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  recentInfo: {
    flex: 1,
    gap: 2,
  },
  recentTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  recentMeta: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  recentRating: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryLight,
    marginTop: 2,
  },
  pressed: {
    opacity: 0.78,
  },
});
