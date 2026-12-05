'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  Film,
  FilterX,
  Loader2,
  Search,
} from 'lucide-react';
import {
  DOWNLOAD_STATUS_LABELS,
  getNextDownloadStatus,
  getTmdbImageUrl,
  type DownloadStatus,
  type UserMovieWithDetails,
} from '@cineshelf/shared';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { createClient } from '@/lib/supabase/client';

interface DownloadsClientProps {
  userId: string;
  initialItems: UserMovieWithDetails[];
  loadError?: string | null;
}

const DOWNLOAD_TABS: Array<{ value: 'all' | DownloadStatus; label: string }> = [
  { value: 'all', label: 'Todas' },
  { value: 'to_download', label: DOWNLOAD_STATUS_LABELS.to_download.label },
  { value: 'downloading', label: DOWNLOAD_STATUS_LABELS.downloading.label },
  { value: 'downloaded', label: DOWNLOAD_STATUS_LABELS.downloaded.label },
  { value: 'not_requested', label: DOWNLOAD_STATUS_LABELS.not_requested.label },
];

const MANUAL_STATUS_OPTIONS: DownloadStatus[] = [
  'not_requested',
  'to_download',
  'downloading',
  'downloaded',
];

const DOWNLOAD_BADGE_CLASSES: Record<DownloadStatus, string> = {
  not_requested: 'border-zinc-700/80 bg-zinc-900/90 text-zinc-400',
  to_download: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  downloading: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  downloaded: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
};

export function DownloadsClient({
  userId,
  initialItems,
  loadError,
}: DownloadsClientProps) {
  const router = useRouter();
  const [items, setItems] = useState<UserMovieWithDetails[]>(initialItems);

  useEffect(() => {
    setItems(initialItems);
  }, [initialItems]);

  useRealtimeSync({
    userId,
    tables: ['user_movies'],
    onSync: () => router.refresh(),
  });
  const [statusFilter, setStatusFilter] = useState<'all' | DownloadStatus>(
    'to_download'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [updatingIds, setUpdatingIds] = useState<Record<string, boolean>>({});
  const [updateError, setUpdateError] = useState<string | null>(null);

  const counts = useMemo(() => {
    const map: Record<'all' | DownloadStatus, number> = {
      all: items.length,
      to_download: 0,
      downloading: 0,
      downloaded: 0,
      not_requested: 0,
    };

    for (const item of items) {
      map[item.download_status] += 1;
    }

    return map;
  }, [items]);

  const filteredItems = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return items.filter((item) => {
      if (statusFilter !== 'all' && item.download_status !== statusFilter) {
        return false;
      }

      if (normalizedQuery) {
        const title = item.movie.title.toLowerCase();
        const originalTitle = item.movie.original_title?.toLowerCase() ?? '';
        if (
          !title.includes(normalizedQuery) &&
          !originalTitle.includes(normalizedQuery)
        ) {
          return false;
        }
      }

      return true;
    });
  }, [items, statusFilter, searchQuery]);

  async function handleStatusChange(
    item: UserMovieWithDetails,
    nextStatus: DownloadStatus
  ) {
    if (item.download_status === nextStatus) {
      return;
    }

    const previousStatus = item.download_status;
    setUpdateError(null);
    setUpdatingIds((prev) => ({ ...prev, [item.id]: true }));

    setItems((prev) =>
      prev.map((entry) =>
        entry.id === item.id
          ? {
              ...entry,
              download_status: nextStatus,
              updated_at: new Date().toISOString(),
            }
          : entry
      )
    );

    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('user_movies')
        .update({ download_status: nextStatus })
        .eq('id', item.id);

      if (error) {
        throw error;
      }
    } catch {
      setItems((prev) =>
        prev.map((entry) =>
          entry.id === item.id
            ? { ...entry, download_status: previousStatus }
            : entry
        )
      );
      setUpdateError(
        `No se pudo actualizar el estado de "${item.movie.title}". Inténtalo de nuevo.`
      );
    } finally {
      setUpdatingIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  }

  return (
    <div className="space-y-6 py-2">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
            <Download className="h-3.5 w-3.5" />
            <span>Gestión rápida</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
            Descargas
          </h1>
          <p className="text-sm text-zinc-400">
            {items.length === 0
              ? 'No tienes películas en tu biblioteca todavía.'
              : `Mostrando ${filteredItems.length} de ${items.length} ${
                  items.length === 1 ? 'película' : 'películas'
                }.`}
          </p>
        </div>

        <Link
          href="/search"
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400"
        >
          <Search className="h-4 w-4" />
          <span>Añadir película</span>
        </Link>
      </header>

      {loadError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          {loadError}
        </div>
      )}

      {updateError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          {updateError}
        </div>
      )}

      {items.length > 0 && (
        <section
          aria-label="Filtros de descargas"
          className="flex flex-col gap-3 rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between"
        >
          <div className="flex flex-wrap items-center gap-2">
            {DOWNLOAD_TABS.map((tab) => {
              const active = statusFilter === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => setStatusFilter(tab.value)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-amber-500 text-zinc-950'
                      : 'border border-zinc-800 bg-zinc-950/70 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
                      active
                        ? 'bg-zinc-950/20 text-zinc-950'
                        : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {counts[tab.value]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 lg:w-72">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por título..."
                aria-label="Buscar por título"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 py-2 pr-3 pl-9 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:ring-1 focus:ring-amber-500/40 focus:outline-none"
              />
            </div>

            {searchQuery.trim() !== '' && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                title="Limpiar búsqueda"
                aria-label="Limpiar búsqueda"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950/80 text-zinc-300 transition-colors hover:border-amber-500/40 hover:text-amber-300"
              >
                <FilterX className="h-4 w-4" />
              </button>
            )}
          </div>
        </section>
      )}

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/20">
            <Download className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-zinc-100">
            Tu biblioteca está vacía
          </h2>
          <p className="mt-1 max-w-md text-sm text-zinc-400">
            Añade películas desde el buscador de TMDB para organizar cuáles
            tienes por descargar, descargando o ya descargadas.
          </p>
          <Link
            href="/search"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400"
          >
            <Search className="h-4 w-4" />
            <span>Buscar en TMDB</span>
          </Link>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-14 text-center">
          <p className="text-base font-medium text-zinc-200">
            No hay películas en este estado de descarga.
          </p>
          <button
            type="button"
            onClick={() => {
              setStatusFilter('all');
              setSearchQuery('');
            }}
            className="mt-4 inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-medium text-zinc-200 transition-colors hover:border-amber-500/40 hover:text-amber-300"
          >
            <FilterX className="h-4 w-4" />
            <span>Ver todas</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filteredItems.map((item) => {
            const posterUrl = getTmdbImageUrl(item.movie.poster_path, 'w185');
            const currentMeta = DOWNLOAD_STATUS_LABELS[item.download_status];
            const nextStatus = getNextDownloadStatus(item.download_status);
            const nextMeta = DOWNLOAD_STATUS_LABELS[nextStatus];
            const isFinal = item.download_status === 'downloaded';
            const isUpdating = Boolean(updatingIds[item.id]);

            return (
              <article
                key={item.id}
                className="flex gap-4 rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-4 transition-colors hover:border-zinc-700/80"
              >
                <Link
                  href={`/movies/${item.tmdb_id}`}
                  className="relative h-32 w-[86px] shrink-0 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950"
                >
                  {posterUrl ? (
                    <Image
                      src={posterUrl}
                      alt={item.movie.title}
                      fill
                      sizes="90px"
                      className="object-cover transition-transform duration-300 hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-600">
                      <Film className="h-7 w-7" />
                    </div>
                  )}
                </Link>

                <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        href={`/movies/${item.tmdb_id}`}
                        className="line-clamp-1 text-base font-semibold text-zinc-100 transition-colors hover:text-amber-400"
                      >
                        {item.movie.title}
                      </Link>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                          DOWNLOAD_BADGE_CLASSES[item.download_status]
                        }`}
                      >
                        <Download className="h-3 w-3" />
                        <span>{currentMeta.label}</span>
                      </span>
                    </div>

                    <p className="mt-0.5 text-xs text-zinc-400">
                      {item.movie.release_year ?? 'Año desconocido'}
                      {item.movie.runtime ? ` · ${item.movie.runtime} min` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {isFinal ? (
                      <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Lista</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() => handleStatusChange(item, nextStatus)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:opacity-60"
                      >
                        {isUpdating ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ArrowRight className="h-3.5 w-3.5" />
                        )}
                        <span>Pasar a {nextMeta.label}</span>
                      </button>
                    )}

                    <select
                      value={item.download_status}
                      disabled={isUpdating}
                      onChange={(e) =>
                        handleStatusChange(
                          item,
                          e.target.value as DownloadStatus
                        )
                      }
                      aria-label={`Cambiar estado de descarga de ${item.movie.title}`}
                      className="rounded-xl border border-zinc-800 bg-zinc-950/80 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-amber-500/60 focus:ring-1 focus:ring-amber-500/40 focus:outline-none disabled:opacity-60"
                    >
                      {MANUAL_STATUS_OPTIONS.map((status) => (
                        <option key={status} value={status}>
                          {DOWNLOAD_STATUS_LABELS[status].label}
                        </option>
                      ))}
                    </select>

                    <Link
                      href={`/movies/${item.tmdb_id}`}
                      className="ml-auto text-xs font-medium text-amber-400/90 transition-colors hover:text-amber-300"
                    >
                      Ver ficha →
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
