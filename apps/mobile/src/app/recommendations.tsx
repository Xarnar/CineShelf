import {
  createTmdbClient,
  getTmdbImageUrl,
  mapTmdbDetailsToMovie,
  type TasteProfile,
} from '@cineshelf/shared';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { supabase } from '@/lib/supabase';
import { colors, radii, sharedStyles, spacing } from '@/lib/theme';
import { useAuth } from '@/providers/AuthProvider';

interface RecommendationItem {
  tmdb_id: number;
  title: string;
  release_year: number | null;
  poster_path: string | null;
  overview: string | null;
  vote_average: number | null;
  genres: string[];
  explanation: string;
}

interface RecommendationsApiResponse {
  profile: TasteProfile;
  recommendations: RecommendationItem[];
  source: 'gemini' | 'heuristic';
  error?: string;
}

export default function RecommendationsScreen() {
  const { user } = useAuth();
  const router = useRouter();

  const webApiUrl =
    process.env.EXPO_PUBLIC_WEB_API_URL?.trim().replace(/\/$/, '') ?? '';
  const tmdbApiKey = process.env.EXPO_PUBLIC_TMDB_API_KEY?.trim() ?? '';

  const tmdbClient = useMemo(
    () =>
      tmdbApiKey
        ? createTmdbClient({ apiKey: tmdbApiKey, language: 'es-MX' })
        : null,
    [tmdbApiKey]
  );

  const [profile, setProfile] = useState<TasteProfile | null>(null);
  const [recommendations, setRecommendations] = useState<RecommendationItem[]>(
    []
  );
  const [source, setSource] = useState<'gemini' | 'heuristic' | null>(null);
  const [libraryIds, setLibraryIds] = useState<Set<number>>(new Set());
  const [isLoading, setIsLoading] = useState(Boolean(webApiUrl));
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [addingId, setAddingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadLibraryIds = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase
      .from('user_movies')
      .select('tmdb_id')
      .eq('user_id', user.id);

    if (data) {
      setLibraryIds(new Set(data.map((row) => row.tmdb_id as number)));
    }
  }, [user]);

  const fetchRecommendations = useCallback(
    async (refresh = false) => {
      if (!webApiUrl) {
        setIsLoading(false);
        return;
      }

      if (refresh) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setError(null);

      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        const accessToken = session?.access_token;
        if (!accessToken) {
          throw new Error(
            'No hay sesión activa. Vuelve a iniciar sesión para ver tus recomendaciones.'
          );
        }

        const response = await fetch(`${webApiUrl}/api/recommendations`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        });

        const data = (await response.json()) as RecommendationsApiResponse;
        if (!response.ok) {
          throw new Error(
            data.error || 'No se pudieron generar tus recomendaciones.'
          );
        }

        setProfile(data.profile);
        setRecommendations(data.recommendations ?? []);
        setSource(data.source);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Ocurrió un error al consultar recomendaciones.'
        );
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [webApiUrl]
  );

  useFocusEffect(
    useCallback(() => {
      void loadLibraryIds();
      if (webApiUrl && recommendations.length === 0 && !error) {
        void fetchRecommendations(false);
      }
    }, [loadLibraryIds, webApiUrl, recommendations.length, error, fetchRecommendations])
  );

  const handleAddMovie = useCallback(
    async (item: RecommendationItem) => {
      if (!user || addingId !== null || libraryIds.has(item.tmdb_id)) return;
      setAddingId(item.tmdb_id);

      try {
        if (tmdbClient) {
          const details = await tmdbClient.getMovieDetails(item.tmdb_id);
          const mappedMovie = mapTmdbDetailsToMovie(details);

          const { error: movieError } = await supabase
            .from('movies')
            .upsert(mappedMovie, { onConflict: 'tmdb_id' });

          if (movieError) {
            throw new Error(movieError.message);
          }
        } else {
          const { error: movieError } = await supabase.from('movies').upsert(
            {
              tmdb_id: item.tmdb_id,
              title: item.title,
              release_year: item.release_year,
              poster_path: item.poster_path,
              overview: item.overview,
              vote_average: item.vote_average,
            },
            { onConflict: 'tmdb_id' }
          );

          if (movieError) {
            throw new Error(movieError.message);
          }
        }

        const { error: userMovieError } = await supabase
          .from('user_movies')
          .insert({
            user_id: user.id,
            tmdb_id: item.tmdb_id,
            status: 'pending',
            download_status: 'not_requested',
          });

        if (userMovieError) {
          throw new Error(userMovieError.message);
        }

        setLibraryIds((prev) => {
          const next = new Set(prev);
          next.add(item.tmdb_id);
          return next;
        });
      } catch (err) {
        Alert.alert(
          'No se pudo añadir',
          err instanceof Error ? err.message : 'Ocurrió un error inesperado.'
        );
      } finally {
        setAddingId(null);
      }
    },
    [user, addingId, libraryIds, tmdbClient]
  );

  if (!webApiUrl) {
    return (
      <View style={sharedStyles.centered}>
        <View style={styles.configCard}>
          <Ionicons
            name="cloud-offline-outline"
            size={34}
            color={colors.primaryLight}
          />
          <Text style={styles.configTitle}>
            Falta configurar EXPO_PUBLIC_WEB_API_URL
          </Text>
          <Text style={styles.configText}>
            Para usar Recomendaciones IA en Android sin exponer claves privadas,
            define EXPO_PUBLIC_WEB_API_URL en apps/mobile/.env o en EAS con la
            URL pública de tu web en Vercel (ej. https://tu-app.vercel.app).
          </Text>
        </View>
      </View>
    );
  }

  if (isLoading && !profile && recommendations.length === 0) {
    return (
      <View style={sharedStyles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>
          Analizando tu biblioteca y generando recomendaciones...
        </Text>
      </View>
    );
  }

  const hasProfileDetails = Boolean(
    profile &&
      (profile.topGenres.length > 0 ||
        profile.topDirectors.length > 0 ||
        profile.topKeywords.length > 0)
  );

  return (
    <ScrollView
      style={sharedStyles.screen}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={() => void fetchRecommendations(true)}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
    >
      <View style={styles.profileCard}>
        <View style={styles.profileHeader}>
          <Text style={styles.profileTitle}>Tu perfil de gustos</Text>
          {source ? (
            <View
              style={[
                styles.sourceBadge,
                source === 'gemini'
                  ? styles.sourceBadgeGemini
                  : styles.sourceBadgeHeuristic,
              ]}
            >
              <Ionicons
                name="sparkles"
                size={12}
                color={
                  source === 'gemini'
                    ? colors.primaryLight
                    : colors.textSecondary
                }
              />
              <Text
                style={[
                  styles.sourceBadgeText,
                  source === 'gemini'
                    ? styles.sourceBadgeTextGemini
                    : styles.sourceBadgeTextHeuristic,
                ]}
              >
                {source === 'gemini' ? 'IA · Gemini' : 'Motor heurístico'}
              </Text>
            </View>
          ) : null}
        </View>

        {hasProfileDetails && profile ? (
          <View style={styles.profileDetails}>
            {profile.topGenres.length > 0 ? (
              <View style={styles.tagRow}>
                <Text style={styles.tagRowLabel}>Géneros:</Text>
                <View style={styles.tagsWrap}>
                  {profile.topGenres.slice(0, 4).map((genre) => (
                    <View key={genre.id} style={styles.tagChip}>
                      <Text style={styles.tagChipText}>{genre.name}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {profile.topDirectors.length > 0 ? (
              <View style={styles.tagRow}>
                <Text style={styles.tagRowLabel}>Directores:</Text>
                <View style={styles.tagsWrap}>
                  {profile.topDirectors.slice(0, 3).map((director) => (
                    <View key={director} style={styles.tagChip}>
                      <Text style={styles.tagChipText}>{director}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {profile.topKeywords.length > 0 ? (
              <View style={styles.tagRow}>
                <Text style={styles.tagRowLabel}>Temas:</Text>
                <View style={styles.tagsWrap}>
                  {profile.topKeywords.slice(0, 4).map((keyword) => (
                    <View key={keyword} style={styles.tagChip}>
                      <Text style={styles.tagChipText}>{keyword}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
          </View>
        ) : (
          <Text style={styles.profileEmptyText}>
            Puntúa tus películas vistas para afinar aún más tu perfil de gustos.
          </Text>
        )}

        <Pressable
          onPress={() => void fetchRecommendations(true)}
          disabled={isRefreshing}
          style={({ pressed }) => [
            styles.refreshButton,
            pressed && styles.pressed,
            isRefreshing && styles.disabledButton,
          ]}
        >
          {isRefreshing ? (
            <ActivityIndicator size="small" color={colors.primaryLight} />
          ) : (
            <Ionicons
              name="refresh-outline"
              size={16}
              color={colors.primaryLight}
            />
          )}
          <Text style={styles.refreshButtonText}>
            {isRefreshing ? 'Actualizando...' : 'Actualizar recomendaciones'}
          </Text>
        </Pressable>
      </View>

      {error ? (
        <View style={styles.errorBanner}>
          <Ionicons
            name="alert-circle-outline"
            size={18}
            color={colors.dangerText}
          />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {recommendations.length === 0 && !error ? (
        <View style={styles.emptyCard}>
          <Ionicons name="film-outline" size={30} color={colors.textMuted} />
          <Text style={styles.emptyTitle}>Sin recomendaciones disponibles</Text>
          <Text style={styles.emptyText}>
            Añade y puntúa algunas películas en tu biblioteca para recibir
            sugerencias personalizadas.
          </Text>
        </View>
      ) : (
        <View style={styles.list}>
          {recommendations.map((item) => {
            const posterUrl = getTmdbImageUrl(item.poster_path, 'w185');
            const isAdded = libraryIds.has(item.tmdb_id);
            const isAddingThis = addingId === item.tmdb_id;

            return (
              <View key={item.tmdb_id} style={styles.card}>
                <Pressable
                  onPress={() => router.push(`/movie/${item.tmdb_id}`)}
                  style={({ pressed }) => [
                    styles.cardMain,
                    pressed && styles.pressed,
                  ]}
                >
                  {posterUrl ? (
                    <Image source={{ uri: posterUrl }} style={styles.poster} />
                  ) : (
                    <View style={[styles.poster, styles.posterFallback]}>
                      <Ionicons
                        name="film-outline"
                        size={24}
                        color={colors.textMuted}
                      />
                    </View>
                  )}

                  <View style={styles.cardInfo}>
                    <Text style={styles.movieTitle} numberOfLines={2}>
                      {item.title}
                    </Text>

                    <View style={styles.metaRow}>
                      <Text style={styles.metaText}>
                        {item.release_year ?? '—'}
                      </Text>
                      {item.vote_average !== null ? (
                        <Text style={styles.ratingText}>
                          ★ {item.vote_average.toFixed(1)}
                        </Text>
                      ) : null}
                    </View>

                    {item.genres.length > 0 ? (
                      <View style={styles.genreRow}>
                        {item.genres.slice(0, 3).map((genre) => (
                          <View key={genre} style={styles.genreChip}>
                            <Text style={styles.genreChipText}>{genre}</Text>
                          </View>
                        ))}
                      </View>
                    ) : null}

                    <Text style={styles.explanation}>{item.explanation}</Text>
                  </View>
                </Pressable>

                <View style={styles.cardFooter}>
                  <Pressable
                    onPress={() => router.push(`/movie/${item.tmdb_id}`)}
                    style={({ pressed }) => [
                      styles.previewButton,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.previewButtonText}>Ver ficha</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => void handleAddMovie(item)}
                    disabled={isAdded || isAddingThis}
                    style={({ pressed }) => [
                      styles.addButton,
                      isAdded && styles.addedButton,
                      pressed && !isAdded && styles.pressed,
                    ]}
                  >
                    {isAddingThis ? (
                      <ActivityIndicator
                        size="small"
                        color={colors.primaryText}
                      />
                    ) : (
                      <Ionicons
                        name={isAdded ? 'checkmark' : 'add'}
                        size={16}
                        color={
                          isAdded ? colors.successText : colors.primaryText
                        }
                      />
                    )}
                    <Text
                      style={[
                        styles.addButtonText,
                        isAdded && styles.addedButtonText,
                      ]}
                    >
                      {isAdded
                        ? 'En tu biblioteca'
                        : isAddingThis
                          ? 'Añadiendo...'
                          : '+ Añadir a biblioteca'}
                    </Text>
                  </Pressable>
                </View>
              </View>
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
  loadingText: {
    marginTop: spacing.md,
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  configCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.sm,
  },
  configTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },
  configText: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },
  profileCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  profileTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  sourceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radii.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderWidth: 1,
  },
  sourceBadgeGemini: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  sourceBadgeHeuristic: {
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
  },
  sourceBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  sourceBadgeTextGemini: {
    color: colors.primaryLight,
  },
  sourceBadgeTextHeuristic: {
    color: colors.textSecondary,
  },
  profileDetails: {
    gap: spacing.sm,
  },
  tagRow: {
    gap: 4,
  },
  tagRowLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
    textTransform: 'uppercase',
  },
  tagsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tagChip: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radii.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  tagChipText: {
    fontSize: 12,
    color: colors.text,
    fontWeight: '500',
  },
  profileEmptyText: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  refreshButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  refreshButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primaryLight,
  },
  disabledButton: {
    opacity: 0.6,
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
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.sm,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  emptyText: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },
  list: {
    gap: spacing.md,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.md,
  },
  cardMain: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  poster: {
    width: 82,
    height: 123,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceElevated,
  },
  posterFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardInfo: {
    flex: 1,
    gap: 6,
  },
  movieTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  metaText: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  ratingText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryLight,
  },
  genreRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  genreChip: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radii.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  genreChipText: {
    fontSize: 11,
    color: colors.textSecondary,
  },
  explanation: {
    fontSize: 13,
    color: colors.text,
    lineHeight: 18,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    paddingTop: spacing.sm,
  },
  previewButton: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElevated,
  },
  previewButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  addButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  addedButton: {
    backgroundColor: colors.successSoft,
    borderWidth: 1,
    borderColor: colors.successBorder,
  },
  addButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primaryText,
  },
  addedButtonText: {
    color: colors.successText,
  },
  pressed: {
    opacity: 0.78,
  },
});
