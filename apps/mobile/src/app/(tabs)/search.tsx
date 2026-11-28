import {
  createTmdbClient,
  getTmdbImageUrl,
  mapTmdbDetailsToMovie,
  type TmdbMovieSearchResult,
} from '@cineshelf/shared';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { supabase } from '@/lib/supabase';
import { colors, radii, sharedStyles, spacing } from '@/lib/theme';
import { useAuth } from '@/providers/AuthProvider';

export default function SearchScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const tmdbApiKey = process.env.EXPO_PUBLIC_TMDB_API_KEY?.trim() ?? '';

  const tmdbClient = useMemo(
    () => (tmdbApiKey ? createTmdbClient({ apiKey: tmdbApiKey, language: 'es-MX' }) : null),
    [tmdbApiKey]
  );

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TmdbMovieSearchResult[]>([]);
  const [libraryIds, setLibraryIds] = useState<Set<number>>(new Set());
  const [isSearching, setIsSearching] = useState(false);
  const [addingId, setAddingId] = useState<number | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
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

  useFocusEffect(
    useCallback(() => {
      void loadLibraryIds();
    }, [loadLibraryIds])
  );

  const handleSearch = useCallback(async () => {
    if (!tmdbClient) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setHasSearched(false);
      return;
    }

    setIsSearching(true);
    setError(null);
    setHasSearched(true);

    try {
      const response = await tmdbClient.searchMovies(trimmed, 1);
      setResults(response.results);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Error al buscar películas en TMDB.'
      );
    } finally {
      setIsSearching(false);
    }
  }, [tmdbClient, query]);

  const handleAddMovie = useCallback(
    async (item: TmdbMovieSearchResult) => {
      if (!tmdbClient || !user) return;
      setAddingId(item.id);

      try {
        const details = await tmdbClient.getMovieDetails(item.id);
        const mappedMovie = mapTmdbDetailsToMovie(details);

        const { error: movieError } = await supabase
          .from('movies')
          .upsert(mappedMovie, { onConflict: 'tmdb_id' });

        if (movieError) {
          throw new Error(movieError.message);
        }

        const { error: userMovieError } = await supabase
          .from('user_movies')
          .insert({
            user_id: user.id,
            tmdb_id: mappedMovie.tmdb_id,
            status: 'pending',
            download_status: 'not_requested',
          });

        if (userMovieError) {
          throw new Error(userMovieError.message);
        }

        setLibraryIds((prev) => {
          const next = new Set(prev);
          next.add(mappedMovie.tmdb_id);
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
    [tmdbClient, user]
  );

  if (!tmdbClient) {
    return (
      <View style={sharedStyles.centered}>
        <View style={styles.configCard}>
          <Ionicons name="key-outline" size={32} color={colors.primaryLight} />
          <Text style={styles.configTitle}>Falta configurar TMDB</Text>
          <Text style={styles.configText}>
            Define la variable de entorno EXPO_PUBLIC_TMDB_API_KEY en apps/mobile/.env
            para habilitar la búsqueda en TMDB.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={sharedStyles.screen}>
      <View style={styles.searchBarRow}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Buscar película en TMDB..."
            placeholderTextColor={colors.textMuted}
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => void handleSearch()}
            returnKeyType="search"
          />
          {query ? (
            <Pressable
              onPress={() => {
                setQuery('');
                setResults([]);
                setHasSearched(false);
              }}
            >
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>
        <Pressable
          onPress={() => void handleSearch()}
          disabled={isSearching}
          style={({ pressed }) => [
            styles.searchButton,
            pressed && styles.pressed,
          ]}
        >
          {isSearching ? (
            <ActivityIndicator size="small" color={colors.primaryText} />
          ) : (
            <Text style={styles.searchButtonText}>Buscar</Text>
          )}
        </Pressable>
      </View>

      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      <FlatList
        data={results}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Ionicons name="search-outline" size={34} color={colors.textMuted} />
            <Text style={styles.emptyText}>
              {hasSearched
                ? 'No se encontraron películas para esa búsqueda.'
                : 'Escribe un título y pulsa Buscar para explorar TMDB.'}
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const posterUrl = getTmdbImageUrl(item.poster_path, 'w185');
          const year = item.release_date ? item.release_date.slice(0, 4) : '—';
          const inLibrary = libraryIds.has(item.id);
          const isAdding = addingId === item.id;

          return (
            <View style={styles.resultCard}>
              <Pressable
                onPress={() => router.push(`/movie/${item.id}`)}
                style={({ pressed }) => pressed && styles.pressed}
              >
                {posterUrl ? (
                  <Image source={{ uri: posterUrl }} style={styles.poster} />
                ) : (
                  <View style={[styles.poster, styles.posterFallback]}>
                    <Ionicons name="film-outline" size={22} color={colors.textMuted} />
                  </View>
                )}
              </Pressable>

              <View style={styles.resultBody}>
                <Pressable
                  onPress={() => router.push(`/movie/${item.id}`)}
                  style={({ pressed }) => pressed && styles.pressed}
                >
                  <Text style={styles.resultTitle} numberOfLines={2}>
                    {item.title}
                  </Text>
                </Pressable>
                <Text style={styles.resultMeta}>
                  {year}
                  {typeof item.vote_average === 'number' && item.vote_average > 0
                    ? ` · TMDB ${item.vote_average.toFixed(1)}`
                    : ''}
                </Text>
                {item.overview ? (
                  <Text style={styles.resultOverview} numberOfLines={2}>
                    {item.overview}
                  </Text>
                ) : null}

                <View style={styles.actionRow}>
                  {inLibrary ? (
                    <Pressable
                      onPress={() => router.push(`/movie/${item.id}`)}
                      style={({ pressed }) => [
                        styles.inLibraryButton,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Ionicons
                        name="checkmark-circle"
                        size={16}
                        color={colors.successText}
                      />
                      <Text style={styles.inLibraryText}>En biblioteca · Ver</Text>
                    </Pressable>
                  ) : (
                    <Pressable
                      onPress={() => void handleAddMovie(item)}
                      disabled={isAdding}
                      style={({ pressed }) => [
                        styles.addButton,
                        pressed && styles.pressed,
                      ]}
                    >
                      {isAdding ? (
                        <ActivityIndicator size="small" color={colors.primaryText} />
                      ) : (
                        <>
                          <Ionicons
                            name="add-circle-outline"
                            size={16}
                            color={colors.primaryText}
                          />
                          <Text style={styles.addButtonText}>
                            Añadir a biblioteca
                          </Text>
                        </>
                      )}
                    </Pressable>
                  )}
                </View>
              </View>
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  configCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.md,
    maxWidth: 340,
  },
  configTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  configText: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  searchBarRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    height: 44,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
  },
  searchButton: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    height: 44,
  },
  searchButtonText: {
    color: colors.primaryText,
    fontWeight: '700',
    fontSize: 14,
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
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxl * 2,
    gap: spacing.md,
  },
  emptyText: {
    color: colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    maxWidth: 280,
  },
  resultCard: {
    flexDirection: 'row',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  poster: {
    width: 72,
    height: 108,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceElevated,
  },
  posterFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultBody: {
    flex: 1,
    gap: 4,
  },
  resultTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  resultMeta: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  resultOverview: {
    fontSize: 12,
    color: colors.textMuted,
    lineHeight: 17,
    marginTop: 2,
  },
  actionRow: {
    marginTop: spacing.sm,
    flexDirection: 'row',
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    borderRadius: radii.full,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
  },
  addButtonText: {
    color: colors.primaryText,
    fontSize: 12,
    fontWeight: '700',
  },
  inLibraryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.successSoft,
    borderColor: colors.successBorder,
    borderWidth: 1,
    borderRadius: radii.full,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
  },
  inLibraryText: {
    color: colors.successText,
    fontSize: 12,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
  },
});
