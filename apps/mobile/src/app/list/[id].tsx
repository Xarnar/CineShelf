import {
  getTmdbImageUrl,
  MOVIE_STATUS_LABELS,
  type ListItem,
  type MovieList,
  type UserMovieWithDetails,
} from '@cineshelf/shared';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ConfirmModal } from '@/components/ConfirmModal';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { fetchUserLibrary } from '@/lib/library';
import { supabase } from '@/lib/supabase';
import { colors, radii, sharedStyles, spacing } from '@/lib/theme';
import { useAuth } from '@/providers/AuthProvider';

interface ListItemWithMovie extends ListItem {
  user_movie: UserMovieWithDetails;
}

export default function ListDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const router = useRouter();

  const [list, setList] = useState<MovieList | null>(null);
  const [items, setItems] = useState<ListItemWithMovie[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Add movie modal
  const [addModalVisible, setAddModalVisible] = useState(false);
  const [libraryMovies, setLibraryMovies] = useState<UserMovieWithDetails[]>([]);
  const [modalSearch, setModalSearch] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [isAddingMovie, setIsAddingMovie] = useState(false);
  const [alertModal, setAlertModal] = useState<{
    title: string;
    message: string;
  } | null>(null);

  const loadListDetail = useCallback(async (silent = false) => {
    if (!user || !id) {
      setIsLoading(false);
      return;
    }

    if (!silent) {
      setIsLoading(true);
    }
    setError(null);

    try {
      const { data: listData, error: listError } = await supabase
        .from('lists')
        .select('*')
        .eq('id', id)
        .eq('user_id', user.id)
        .maybeSingle();

      if (listError) {
        throw new Error(listError.message);
      }

      if (!listData) {
        setError('Lista no encontrada.');
        setList(null);
        return;
      }

      setList(listData as MovieList);

      const { data: itemsData, error: itemsError } = await supabase
        .from('list_items')
        .select('*, user_movie:user_movies(*, movie:movies(*))')
        .eq('list_id', id)
        .order('position', { ascending: true });

      if (itemsError) {
        throw new Error(itemsError.message);
      }

      const rawRows = (itemsData ?? []) as Array<
        Omit<ListItemWithMovie, 'user_movie'> & {
          user_movie:
            | (Omit<UserMovieWithDetails, 'movie'> & {
                movie: UserMovieWithDetails['movie'] | null;
              })
            | null;
        }
      >;

      const validItems: ListItemWithMovie[] = rawRows.filter(
        (row): row is ListItemWithMovie =>
          row.user_movie !== null && row.user_movie.movie !== null
      );

      setItems(validItems);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo cargar la lista.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [user, id]);

  useEffect(() => {
    void loadListDetail();
  }, [loadListDetail]);

  useRealtimeSync({
    tables: ['user_movies', 'lists'],
    onSync: () => {
      void loadListDetail(true);
    },
  });

  const openAddModal = useCallback(async () => {
    if (!user) return;
    setModalError(null);
    setAddModalVisible(true);
    try {
      const lib = await fetchUserLibrary(user.id);
      setLibraryMovies(lib);
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'No se pudo cargar tu biblioteca.'
      );
    }
  }, [user]);

  const existingUserMovieIds = useMemo(
    () => new Set(items.map((item) => item.user_movie_id)),
    [items]
  );

  const availableToAdd = useMemo(() => {
    const query = modalSearch.trim().toLowerCase();
    return libraryMovies.filter((movieItem) => {
      if (existingUserMovieIds.has(movieItem.id)) {
        return false;
      }
      if (!query) return true;
      return movieItem.movie.title.toLowerCase().includes(query);
    });
  }, [libraryMovies, existingUserMovieIds, modalSearch]);

  const handleAddMovieToList = useCallback(
    async (userMovie: UserMovieWithDetails) => {
      if (!list) return;
      setIsAddingMovie(true);

      try {
        const maxPosition = items.reduce(
          (max, current) => Math.max(max, current.position),
          -1
        );
        const nextPosition = maxPosition + 1;

        const { data, error: insertError } = await supabase
          .from('list_items')
          .insert({
            list_id: list.id,
            user_movie_id: userMovie.id,
            position: nextPosition,
          })
          .select('*')
          .single();

        if (insertError) {
          throw new Error(insertError.message);
        }

        const inserted = data as ListItem;
        setItems((prev) => [...prev, { ...inserted, user_movie: userMovie }]);
        setAddModalVisible(false);
        setModalSearch('');
        setModalError(null);
      } catch (err) {
        setModalError(
          err instanceof Error ? err.message : 'Ocurrió un error inesperado.'
        );
      } finally {
        setIsAddingMovie(false);
      }
    },
    [list, items]
  );

  const handleRemoveItem = useCallback(async (item: ListItemWithMovie) => {
    const { error: deleteError } = await supabase
      .from('list_items')
      .delete()
      .eq('id', item.id);

    if (deleteError) {
      setAlertModal({ title: 'Error', message: deleteError.message });
      return;
    }

    setItems((prev) => prev.filter((current) => current.id !== item.id));
  }, []);

  const handleMove = useCallback(
    async (index: number, direction: -1 | 1) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= items.length) {
        return;
      }

      const currentItem = items[index];
      const swapItem = items[targetIndex];
      if (!currentItem || !swapItem) return;

      const updated = [...items];
      updated[index] = { ...swapItem, position: currentItem.position };
      updated[targetIndex] = { ...currentItem, position: swapItem.position };
      setItems(updated);

      const [{ error: err1 }, { error: err2 }] = await Promise.all([
        supabase
          .from('list_items')
          .update({ position: swapItem.position })
          .eq('id', currentItem.id),
        supabase
          .from('list_items')
          .update({ position: currentItem.position })
          .eq('id', swapItem.id),
      ]);

      if (err1 || err2) {
        setAlertModal({
          title: 'Error al reordenar',
          message: (err1 ?? err2)?.message ?? 'Ocurrió un error inesperado.',
        });
        void loadListDetail();
      }
    },
    [items, loadListDetail]
  );

  if (isLoading) {
    return (
      <View style={sharedStyles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (error || !list) {
    return (
      <View style={sharedStyles.centered}>
        <Text style={styles.errorText}>{error ?? 'Lista no encontrada.'}</Text>
      </View>
    );
  }

  return (
    <View style={sharedStyles.screen}>
      <Stack.Screen options={{ title: `${list.icon || '🎬'} ${list.name}` }} />

      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.title}>
            {list.icon ? `${list.icon} ` : ''}
            {list.name}
          </Text>
          {list.description ? (
            <Text style={styles.description}>{list.description}</Text>
          ) : null}
        </View>
        <Pressable
          onPress={() => void openAddModal()}
          style={({ pressed }) => [
            styles.addButton,
            pressed && styles.pressed,
          ]}
        >
          <Ionicons name="add" size={18} color={colors.primaryText} />
          <Text style={styles.addButtonText}>Añadir</Text>
        </Pressable>
      </View>

      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Ionicons name="film-outline" size={34} color={colors.textMuted} />
            <Text style={styles.emptyText}>
              Esta lista aún no tiene películas.
            </Text>
          </View>
        }
        renderItem={({ item, index }) => {
          const posterUrl = getTmdbImageUrl(
            item.user_movie.movie.poster_path,
            'w185'
          );
          const statusMeta = MOVIE_STATUS_LABELS[item.user_movie.status];

          return (
            <View style={styles.itemCard}>
              <Pressable
                onPress={() => router.push(`/movie/${item.user_movie.tmdb_id}`)}
                style={styles.itemMain}
              >
                <Text style={styles.positionNum}>{index + 1}</Text>
                {posterUrl ? (
                  <Image source={{ uri: posterUrl }} style={styles.poster} />
                ) : (
                  <View style={[styles.poster, styles.posterFallback]}>
                    <Ionicons
                      name="film-outline"
                      size={18}
                      color={colors.textMuted}
                    />
                  </View>
                )}
                <View style={styles.itemInfo}>
                  <Text style={styles.itemTitle} numberOfLines={1}>
                    {item.user_movie.movie.title}
                  </Text>
                  <Text style={styles.itemMeta}>
                    {item.user_movie.movie.release_year ?? '—'} ·{' '}
                    <Text style={{ color: statusMeta.color }}>
                      {statusMeta.label}
                    </Text>
                  </Text>
                </View>
              </Pressable>

              <View style={styles.itemActions}>
                <Pressable
                  onPress={() => void handleMove(index, -1)}
                  disabled={index === 0}
                  style={[
                    styles.iconBtn,
                    index === 0 && styles.iconBtnDisabled,
                  ]}
                >
                  <Ionicons name="arrow-up" size={16} color={colors.textSecondary} />
                </Pressable>
                <Pressable
                  onPress={() => void handleMove(index, 1)}
                  disabled={index === items.length - 1}
                  style={[
                    styles.iconBtn,
                    index === items.length - 1 && styles.iconBtnDisabled,
                  ]}
                >
                  <Ionicons
                    name="arrow-down"
                    size={16}
                    color={colors.textSecondary}
                  />
                </Pressable>
                <Pressable
                  onPress={() => void handleRemoveItem(item)}
                  style={styles.iconBtn}
                >
                  <Ionicons name="close" size={16} color={colors.dangerText} />
                </Pressable>
              </View>
            </View>
          );
        }}
      />

      <Modal
        visible={addModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setAddModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Añadir desde biblioteca</Text>
              <Pressable onPress={() => setAddModalVisible(false)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </Pressable>
            </View>

            <TextInput
              style={styles.modalSearch}
              placeholder="Buscar en tu biblioteca..."
              placeholderTextColor={colors.textMuted}
              value={modalSearch}
              onChangeText={setModalSearch}
            />

            {modalError ? (
              <View style={styles.modalErrorBanner}>
                <Text style={styles.modalErrorText}>{modalError}</Text>
              </View>
            ) : null}

            <FlatList
              data={availableToAdd}
              keyExtractor={(item) => item.id}
              style={styles.modalList}
              ListEmptyComponent={
                <Text style={styles.modalEmpty}>
                  No hay películas disponibles para añadir.
                </Text>
              }
              renderItem={({ item }) => (
                <Pressable
                  onPress={() => void handleAddMovieToList(item)}
                  disabled={isAddingMovie}
                  style={({ pressed }) => [
                    styles.modalRow,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.modalRowText}>
                    <Text style={styles.modalRowTitle} numberOfLines={1}>
                      {item.movie.title}
                    </Text>
                    <Text style={styles.modalRowMeta}>
                      {item.movie.release_year ?? '—'}
                    </Text>
                  </View>
                  <Ionicons
                    name="add-circle"
                    size={22}
                    color={colors.primaryLight}
                  />
                </Pressable>
              )}
            />
          </View>
        </View>
      </Modal>

      <ConfirmModal
        visible={alertModal !== null}
        title={alertModal?.title ?? ''}
        message={alertModal?.message ?? ''}
        cancelText={null}
        onConfirm={() => setAlertModal(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  errorText: {
    color: colors.dangerText,
    fontSize: 15,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    padding: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    color: colors.text,
  },
  description: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    borderRadius: radii.full,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  addButtonText: {
    color: colors.primaryText,
    fontSize: 13,
    fontWeight: '700',
  },
  listContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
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
  },
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm,
  },
  itemMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  positionNum: {
    width: 22,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '700',
    color: colors.textMuted,
  },
  poster: {
    width: 42,
    height: 63,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceElevated,
  },
  posterFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemInfo: {
    flex: 1,
    gap: 2,
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  itemMeta: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  itemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  iconBtn: {
    padding: 6,
    borderRadius: radii.sm,
  },
  iconBtnDisabled: {
    opacity: 0.25,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    maxHeight: '78%',
    gap: spacing.md,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
  },
  modalSearch: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.text,
    fontSize: 14,
  },
  modalErrorBanner: {
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  modalErrorText: {
    color: colors.dangerText,
    fontSize: 12,
    fontWeight: '600',
  },
  modalList: {
    maxHeight: 340,
  },
  modalEmpty: {
    color: colors.textMuted,
    textAlign: 'center',
    paddingVertical: spacing.xl,
    fontSize: 13,
  },
  modalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalRowText: {
    flex: 1,
    marginRight: spacing.md,
  },
  modalRowTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  modalRowMeta: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  pressed: {
    opacity: 0.78,
  },
});
