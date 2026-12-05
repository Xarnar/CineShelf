import { useEffect, useId, useRef } from 'react';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';

export type RealtimeSyncTable = 'user_movies' | 'lists';

export interface UseRealtimeSyncOptions {
  tables?: RealtimeSyncTable[];
  debounceMs?: number;
  enabled?: boolean;
  onSync: () => void;
}

const DEFAULT_TABLES: RealtimeSyncTable[] = ['user_movies'];
const DEFAULT_DEBOUNCE_MS = 300;

export function useRealtimeSync({
  tables = DEFAULT_TABLES,
  debounceMs = DEFAULT_DEBOUNCE_MS,
  enabled = true,
  onSync,
}: UseRealtimeSyncOptions): void {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const channelSuffix = useId();
  const onSyncRef = useRef(onSync);
  onSyncRef.current = onSync;

  const tablesKey = tables.join(',');

  useEffect(() => {
    if (!enabled || !isSupabaseConfigured || !userId || !tablesKey) {
      return;
    }

    const tableList = tablesKey.split(',') as RealtimeSyncTable[];
    let timer: ReturnType<typeof setTimeout> | null = null;

    const scheduleSync = () => {
      if (timer) {
        clearTimeout(timer);
      }
      timer = setTimeout(() => {
        timer = null;
        onSyncRef.current();
      }, debounceMs);
    };

    const channel = supabase.channel(
      `cineshelf-mobile-sync-${userId}-${tablesKey}-${channelSuffix}`
    );

    for (const table of tableList) {
      channel.on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table,
          filter: `user_id=eq.${userId}`,
        },
        scheduleSync
      );
    }

    channel.subscribe();

    return () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      void supabase.removeChannel(channel);
    };
  }, [channelSuffix, debounceMs, enabled, tablesKey, userId]);
}
