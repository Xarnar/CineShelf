import type { MovieList } from '@cineshelf/shared';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ConfirmModal } from '@/components/ConfirmModal';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { supabase } from '@/lib/supabase';
import { colors, radii, sharedStyles, spacing } from '@/lib/theme';
import { useAuth } from '@/providers/AuthProvider';

interface ListWithCount extends MovieList {
  itemCount: number;
}

interface ConfirmState {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string | null;
  destructive?: boolean;
  onConfirm?: () => Promise<void> | void;
}

export default function ListsScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const [lists, setLists] = useState<ListWithCount[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newIcon, setNewIcon] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmModal, setConfirmModal] = useState<ConfirmState | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLists = useCallback(
    async (refresh = false) => {
      if (!user) {
        setLists([]);
        setIsLoading(false);
        return;
      }

      if (refresh) {
        setIsRefreshing(true);
      }
      setError(null);

      try {
        const { data, error: fetchError } = await supabase
          .from('lists')
          .select('*, list_items(count)')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false });

        if (fetchError) {
          throw new Error(fetchError.message);
        }

        const mapped: ListWithCount[] = ((data ?? []) as Array<
          MovieList & { list_items?: Array<{ count: number }> }
        >).map((row) => ({
          id: row.id,
          user_id: row.user_id,
          name: row.name,
          description: row.description,
          icon: row.icon,
          created_at: row.created_at,
          updated_at: row.updated_at,
          itemCount: row.list_items?.[0]?.count ?? 0,
        }));

        setLists(mapped);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'No se pudieron cargar las listas.'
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
      void loadLists(false);
    }, [loadLists])
  );

  useRealtimeSync({
    tables: ['user_movies', 'lists'],
    onSync: () => {
      void loadLists(false);
    },
  });

  const handleCreateList = useCallback(async () => {
    if (!user) return;
    const trimmedName = newName.trim();
    if (!trimmedName) {
      setFormError('Escribe un nombre para tu lista.');
      return;
    }

    setFormError(null);
    setIsCreating(true);
    try {
      const { error: insertError } = await supabase.from('lists').insert({
        user_id: user.id,
        name: trimmedName,
        description: newDescription.trim() || null,
        icon: newIcon.trim() || null,
      });

      if (insertError) {
        throw new Error(insertError.message);
      }

      setNewName('');
      setNewDescription('');
      setNewIcon('');
      setFormError(null);
      setModalVisible(false);
      await loadLists(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Ocurrió un error inesperado.'
      );
    } finally {
      setIsCreating(false);
    }
  }, [user, newName, newDescription, newIcon, loadLists]);

  const handleDeleteList = useCallback((list: ListWithCount) => {
    setConfirmModal({
      title: 'Eliminar lista',
      message: `¿Seguro que deseas eliminar "${list.name}"?`,
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
      destructive: true,
      onConfirm: async () => {
        setIsDeleting(true);
        try {
          const { error: deleteError } = await supabase
            .from('lists')
            .delete()
            .eq('id', list.id);

          if (deleteError) {
            setConfirmModal({
              title: 'Error',
              message: deleteError.message,
              cancelText: null,
            });
            return;
          }
          setLists((prev) => prev.filter((item) => item.id !== list.id));
          setConfirmModal(null);
        } finally {
          setIsDeleting(false);
        }
      },
    });
  }, []);

  if (isLoading) {
    return (
      <View style={sharedStyles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={sharedStyles.screen}>
      <View style={styles.topBar}>
        <Text style={styles.topTitle}>Mis listas</Text>
        <Pressable
          onPress={() => {
            setFormError(null);
            setModalVisible(true);
          }}
          style={({ pressed }) => [
            styles.newButton,
            pressed && styles.pressed,
          ]}
        >
          <Ionicons name="add" size={18} color={colors.primaryText} />
          <Text style={styles.newButtonText}>Nueva lista</Text>
        </Pressable>
      </View>

      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      <FlatList
        data={lists}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void loadLists(true)}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Ionicons name="list-outline" size={34} color={colors.textMuted} />
            <Text style={styles.emptyText}>
              Todavía no tienes listas personalizadas.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => router.push(`/list/${item.id}`)}
            style={({ pressed }) => [
              styles.listCard,
              pressed && styles.pressed,
            ]}
          >
            <View style={styles.listIconBox}>
              <Text style={styles.listIconText}>{item.icon || '🎬'}</Text>
            </View>
            <View style={styles.listInfo}>
              <Text style={styles.listName} numberOfLines={1}>
                {item.name}
              </Text>
              {item.description ? (
                <Text style={styles.listDesc} numberOfLines={1}>
                  {item.description}
                </Text>
              ) : null}
              <Text style={styles.listCount}>
                {item.itemCount}{' '}
                {item.itemCount === 1 ? 'película' : 'películas'}
              </Text>
            </View>
            <Pressable
              onPress={() => handleDeleteList(item)}
              hitSlop={10}
              style={styles.deleteButton}
            >
              <Ionicons name="trash-outline" size={18} color={colors.dangerText} />
            </Pressable>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </Pressable>
        )}
      />

      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Nueva lista</Text>

            {formError ? (
              <View style={styles.formErrorBanner}>
                <Text style={styles.formErrorText}>{formError}</Text>
              </View>
            ) : null}

            <Text style={styles.fieldLabel}>Nombre *</Text>
            <TextInput
              style={styles.input}
              placeholder="Ej. Maratón de Sci-Fi"
              placeholderTextColor={colors.textMuted}
              value={newName}
              onChangeText={setNewName}
            />

            <Text style={styles.fieldLabel}>Icono (emoji opcional)</Text>
            <TextInput
              style={styles.input}
              placeholder="Ej. 🚀"
              placeholderTextColor={colors.textMuted}
              value={newIcon}
              onChangeText={setNewIcon}
              maxLength={4}
            />

            <Text style={styles.fieldLabel}>Descripción (opcional)</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder="Notas sobre esta lista..."
              placeholderTextColor={colors.textMuted}
              value={newDescription}
              onChangeText={setNewDescription}
              multiline
            />

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => {
                  setFormError(null);
                  setModalVisible(false);
                }}
                style={styles.cancelButton}
              >
                <Text style={styles.cancelButtonText}>Cancelar</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleCreateList()}
                disabled={isCreating}
                style={styles.saveButton}
              >
                {isCreating ? (
                  <ActivityIndicator size="small" color={colors.primaryText} />
                ) : (
                  <Text style={styles.saveButtonText}>Crear</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <ConfirmModal
        visible={confirmModal !== null}
        title={confirmModal?.title ?? ''}
        message={confirmModal?.message ?? ''}
        confirmText={confirmModal?.confirmText}
        cancelText={confirmModal?.cancelText}
        destructive={confirmModal?.destructive}
        isLoading={isDeleting}
        onCancel={() => {
          if (!isDeleting) {
            setConfirmModal(null);
          }
        }}
        onConfirm={() => {
          if (confirmModal?.onConfirm) {
            void confirmModal.onConfirm();
          } else {
            setConfirmModal(null);
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  topTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  newButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    borderRadius: radii.full,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  newButtonText: {
    color: colors.primaryText,
    fontSize: 13,
    fontWeight: '700',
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
    textAlign: 'center',
  },
  listCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  listIconBox: {
    width: 44,
    height: 44,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listIconText: {
    fontSize: 20,
  },
  listInfo: {
    flex: 1,
    gap: 2,
  },
  listName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  listDesc: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  listCount: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 2,
  },
  deleteButton: {
    padding: spacing.xs,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
    marginBottom: spacing.xs,
  },
  formErrorBanner: {
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  formErrorText: {
    color: colors.dangerText,
    fontSize: 12,
    fontWeight: '600',
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.text,
    fontSize: 14,
  },
  textArea: {
    minHeight: 72,
    textAlignVertical: 'top',
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  cancelButton: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cancelButtonText: {
    color: colors.textSecondary,
    fontWeight: '600',
  },
  saveButton: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    minWidth: 80,
    alignItems: 'center',
  },
  saveButtonText: {
    color: colors.primaryText,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
  },
});
