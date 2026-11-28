import { StyleSheet } from 'react-native';

export const colors = {
  background: '#09090b', // zinc-950
  surface: '#18181b', // zinc-900
  surfaceElevated: '#27272a', // zinc-800
  border: '#27272a', // zinc-800
  borderSubtle: 'rgba(39, 39, 42, 0.8)',
  text: '#f4f4f5', // zinc-100
  textSecondary: '#a1a1aa', // zinc-400
  textMuted: '#71717a', // zinc-500
  primary: '#f59e0b', // amber-500
  primaryLight: '#fbbf24', // amber-400
  primarySoft: 'rgba(245, 158, 11, 0.15)',
  primaryBorder: 'rgba(245, 158, 11, 0.3)',
  primaryText: '#09090b',
  danger: '#ef4444', // red-500
  dangerText: '#fca5a5', // red-300
  dangerSoft: 'rgba(239, 68, 68, 0.12)',
  dangerBorder: 'rgba(239, 68, 68, 0.3)',
  success: '#10b981', // emerald-500
  successText: '#6ee7b7', // emerald-300
  successSoft: 'rgba(16, 185, 129, 0.12)',
  successBorder: 'rgba(16, 185, 129, 0.3)',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radii = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  full: 9999,
} as const;

export const sharedStyles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    padding: spacing.xl,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
});
