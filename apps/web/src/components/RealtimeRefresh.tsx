'use client';

import { useRouter } from 'next/navigation';
import {
  useRealtimeSync,
  type RealtimeSyncTable,
} from '@/hooks/useRealtimeSync';

interface RealtimeRefreshProps {
  userId: string;
  tables?: RealtimeSyncTable[];
}

export function RealtimeRefresh({ userId, tables }: RealtimeRefreshProps) {
  const router = useRouter();

  useRealtimeSync({
    userId,
    tables,
    onSync: () => {
      router.refresh();
    },
  });

  return null;
}
