import {
  createTmdbClient,
  getTmdbImageUrl,
  mapTmdbDetailsToMovie,
  type TmdbMovieSearchResult,
  type TmdbPersonMovieCredit,
  type TmdbPersonSearchResult,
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

  const [searchMode, setSearchMode] = useState<'movie' | 'person'>('movie');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TmdbMovieSearchResult[]>([]);
  const [personResults, setPersonResults] = useState<TmdbPersonSearchResult[]>([]);
  const [selectedPerson, setSelectedPerson] =
    useState<TmdbPersonSearchResult | null>(null);
  const [personMovies, setPersonMovies] = useState<TmdbPersonMovieCredit[]>([]);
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

  const handleModeChange = useCallback(
    (nextMode: 'movie' | 'person') => {
      if (nextMode === searchMode) return;
      setSearchMode(nextMode);
      setResults([]);
      setPersonResults([]);
      setSelectedPerson(null);
      setPersonMovies([]);
      setHasSearched(false);
      setError(null);
    },
    [searchMode]
  );

  const handleSearch = useCallback(async () => {
    if (!tmdbClient) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setPersonResults([]);
      setSelectedPerson(null);
      setPersonMovies([]);
      setHasSearched(false);
      return;
    }

    setIsSearching(true);
    setError(null);
    setHasSearched(true);

    try {
      if (searchMode === 'person') {
        setSelectedPerson(null);
        setPersonMovies([]);
        const response = await tmdbClient.searchPeople(trimmed, 1);
        setPersonResults(response.results);
      } else {
        const response = await tmdbClient.searchMovies(trimmed, 1);
        setResults(response.results);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Error al buscar en TMDB.'
      );
    } finally {
      setIsSearching(false);
    }
  }, [tmdbClient, query, searchMode]);

  const handleSelectPerson = useCallback(
    async (person: TmdbPersonSearchResult) => {
      if (!tmdbClient) return;
      setSelectedPerson(person);
      setPersonMovies([]);
      setIsSearching(true);
      setError(null);

      try {
        const credits = await tmdbClient.getPersonMovieCredits(person.id);
        const seenIds = new Set<number>();
        const uniqueCast: TmdbPersonMovieCredit[] = [];

        for (const item of credits.cast ?? []) {
          if (!seenIds.has(item.id)) {
            seenIds.add(item.id);
            uniqueCast.push(item);
          }
        }

        uniqueCast.sort((a, b) => {
          const dateCompare = (b.release_date || '').localeCompare(
            a.release_date || ''
          );
          if (dateCompare !== 0) return dateCompare;
          return (b.vote_average ?? 0) - (a.vote_average ?? 0);
        });

        setPersonMovies(uniqueCast);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'No se pudo cargar la filmografía del actor.'
        );
      } finally {
        setIsSearching(false);
      }
    },
    [tmdbClient]
  );

  const handleAddMovie = useCallback(
    async (item: { id: number }) => {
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
      <View style={styles.modeToggleRow}>
        <Pressable
          onPress={() => handleModeChange('movie')}
          style={[
            styles.modeTab,
            searchMode === 'movie' && styles.modeTabActive,
          ]}
        >
          <Ionicons
            name="film-outline"
            size={15}
            color={searchMode === 'movie' ? colors.primaryText : colors.textSecondary}
          />
          <Text
            style={[
              styles.modeTabText,
              searchMode === 'movie' && styles.modeTabTextActive,
            ]}
          >
            Por título
          </Text>
        </Pressable>
        <Pressable
          onPress={() => handleModeChange('person')}
          style={[
            styles.modeTab,
            searchMode === 'person' && styles.modeTabActive,
          ]}
        >
          <Ionicons
            name="person-outline"
            size={15}
            color={searchMode === 'person' ? colors.primaryText : colors.textSecondary}
          />
          <Text
            style={[
              styles.modeTabText,
              searchMode === 'person' && styles.modeTabTextActive,
            ]}
          >
            Por actor
          </Text>
        </Pressable>
      </View>

      <View style={styles.searchBarRow}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder={
              searchMode === 'person'
                ? 'Buscar actor o actriz en TMDB...'
                : 'Buscar película en TMDB...'
            }
            placeholderTextColor={colors.textMuted}
            value={query}
            onChangeText={(text) => {
              setQuery(text);
              if (searchMode === 'person' && selectedPerson) {
                setSelectedPerson(null);
                setPersonMovies([]);
              }
            }}
            onSubmitEditing={() => void handleSearch()}
            returnKeyType="search"
          />
          {query ? (
            <Pressable
              onPress={() => {
                setQuery('');
                setResults([]);
                setPersonResults([]);
                setSelectedPerson(null);
                setPersonMovies([]);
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

      {searchMode === 'person' && selectedPerson ? (
        <View style={styles.selectedPersonBar}>
          <View style={styles.selectedPersonInfo}>
            <Text style={styles.selectedPersonTitle} numberOfLines={1}>
              {selectedPerson.name}
            </Text>
            <Text style={styles.selectedPersonCount}>
              {isSearching
                ? 'Cargando filmografía...'
                : `${personMovies.length} ${
                    personMovies.length === 1 ? 'película' : 'películas'
                  }`}
            </Text>
          </View>
          <Pressable
            onPress={() => {
              setSelectedPerson(null);
              setPersonMovies([]);
            }}
            style={styles.backToPersonsButton}
          >
            <Ionicons name="arrow-back" size={14} color={colors.text} />
            <Text style={styles.backToPersonsText}>Actores</Text>
          </Pressable>
        </View>
      ) : null}

      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      {searchMode === 'person' && !selectedPerson ? (
        <FlatList
          data={personResults}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Ionicons name="person-outline" size={34} color={colors.textMuted} />
              <Text style={styles.emptyText}>
                {hasSearched
                  ? 'No se encontraron actores para esa búsqueda.'
                  : 'Escribe el nombre de un actor o actriz y pulsa Buscar.'}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const profileUrl = getTmdbImageUrl(item.profile_path, 'w185');
            return (
              <Pressable
                onPress={() => void handleSelectPerson(item)}
                style={({ pressed }) => [
                  styles.personCard,
                  pressed && styles.pressed,
                ]}
              >
                {profileUrl ? (
                  <Image source={{ uri: profileUrl }} style={styles.personAvatar} />
                ) : (
                  <View style={[styles.personAvatar, styles.posterFallback]}>
                    <Ionicons
                      name="person-outline"
                      size={24}
                      color={colors.textMuted}
                    />
                  </View>
                )}
                <View style={styles.personBody}>
                  <Text style={styles.resultTitle} numberOfLines={2}>
                    {item.name}
                  </Text>
                  {item.known_for_department ? (
                    <Text style={styles.resultMeta}>
                      {item.known_for_department}
                    </Text>
                  ) : null}
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={18}
                  color={colors.textMuted}
                />
              </Pressable>
            );
          }}
        />
      ) : (
        <FlatList
          data={
            searchMode === 'person'
              ? (personMovies as Array<TmdbMovieSearchResult | TmdbPersonMovieCredit>)
              : results
          }
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Ionicons name="search-outline" size={34} color={colors.textMuted} />
              <Text style={styles.emptyText}>
                {searchMode === 'person'
                  ? isSearching
                    ? 'Cargando filmografía...'
                    : 'No se encontraron películas para este actor.'
                  : hasSearched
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
            const character =
              'character' in item && item.character ? item.character : null;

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
                      <Ionicons
                        name="film-outline"
                        size={22}
                        color={colors.textMuted}
                      />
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
                  {character ? (
                    <Text style={styles.characterText} numberOfLines={1}>
                      como {character}
                    </Text>
                  ) : null}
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
                          <ActivityIndicator
                            size="small"
                            color={colors.primaryText}
                          />
                        ) : (
                          <>
                            <Ionicons
                              name="add-circle-outline"
                              size={16}
                              color={colors.primaryText}
                            />
                            <Text style={styles.addButtonText}>+ Añadir</Text>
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
      )}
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
  modeToggleRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  modeTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  modeTabActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  modeTabText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  modeTabTextActive: {
    color: colors.primaryText,
  },
  selectedPersonBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  selectedPersonInfo: {
    flex: 1,
  },
  selectedPersonTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  selectedPersonCount: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  backToPersonsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    borderRadius: radii.full,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  backToPersonsText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },
  personCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  personAvatar: {
    width: 56,
    height: 76,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceElevated,
  },
  personBody: {
    flex: 1,
    gap: 3,
  },
  characterText: {
    fontSize: 12,
    color: colors.primaryLight,
    fontWeight: '600',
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
