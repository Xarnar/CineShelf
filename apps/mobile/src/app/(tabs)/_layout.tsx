import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing } from '@/lib/theme';
import { useAuth } from '@/providers/AuthProvider';

export default function TabsLayout() {
  const { signOut } = useAuth();
  const insets = useSafeAreaInsets();

  return (
    <Tabs
      screenOptions={{
        headerStyle: {
          backgroundColor: colors.background,
          borderBottomColor: colors.border,
          borderBottomWidth: 1,
        },
        headerTintColor: colors.text,
        headerTitleStyle: {
          fontWeight: '700',
        },
        headerRight: () => (
          <Pressable
            onPress={signOut}
            style={({ pressed }) => [
              styles.signOutButton,
              pressed && styles.signOutPressed,
            ]}
            accessibilityLabel="Cerrar sesión"
          >
            <Ionicons name="log-out-outline" size={18} color={colors.textSecondary} />
            <Text style={styles.signOutText}>Salir</Text>
          </Pressable>
        ),
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: 60 + Math.max(insets.bottom, 8),
          paddingBottom: Math.max(insets.bottom, 10),
          paddingTop: 6,
        },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Dashboard',
          tabBarLabel: 'Dashboard',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="home-outline" size={size} color={String(color)} />
          ),
        }}
      />
      <Tabs.Screen
        name="library"
        options={{
          title: 'Biblioteca',
          tabBarLabel: 'Biblioteca',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="film-outline" size={size} color={String(color)} />
          ),
        }}
      />
      <Tabs.Screen
        name="search"
        options={{
          title: 'Buscar',
          tabBarLabel: 'Buscar',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="search-outline" size={size} color={String(color)} />
          ),
        }}
      />
      <Tabs.Screen
        name="picker"
        options={{
          title: '¿Qué veo hoy?',
          tabBarLabel: '¿Qué veo?',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="dice-outline" size={size} color={String(color)} />
          ),
        }}
      />
      <Tabs.Screen
        name="lists"
        options={{
          title: 'Listas',
          tabBarLabel: 'Listas',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="list-outline" size={size} color={String(color)} />
          ),
        }}
      />
      <Tabs.Screen
        name="remote"
        options={{
          title: 'Remoto',
          tabBarLabel: 'Remoto',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="tv-outline" size={size} color={String(color)} />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  signOutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginRight: spacing.lg,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
  },
  signOutPressed: {
    opacity: 0.7,
  },
  signOutText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '500',
  },
});
