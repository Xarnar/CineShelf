import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { DownloadStatus, UserMovieWithDetails } from '@cineshelf/shared';
import {
  findMatchingMovie,
  mapQbittorrentStateToDownloadStatus,
  parseTorrentTitleAndYear,
} from './matcher.ts';
import { QbittorrentClient } from './qbittorrent.ts';

interface SyncConfig {
  qbittorrentUrl: string;
  qbittorrentUsername: string;
  qbittorrentPassword: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  cineshelfEmail: string;
  cineshelfPassword: string;
  syncIntervalSeconds: number;
  once: boolean;
  dryRun: boolean;
}

function getRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Falta la variable de entorno obligatoria: ${name}`);
  }
  return value;
}

function loadConfig(): SyncConfig {
  const args = new Set(process.argv.slice(2));
  const rawInterval = Number(process.env.SYNC_INTERVAL_SECONDS ?? '30');
  const syncIntervalSeconds =
    Number.isFinite(rawInterval) && rawInterval > 0 ? rawInterval : 30;

  return {
    qbittorrentUrl:
      process.env.QBITTORRENT_URL?.trim() || 'http://127.0.0.1:8080',
    qbittorrentUsername: process.env.QBITTORRENT_USERNAME?.trim() || 'admin',
    qbittorrentPassword: process.env.QBITTORRENT_PASSWORD ?? '',
    supabaseUrl: getRequiredEnv('SUPABASE_URL'),
    supabaseAnonKey: getRequiredEnv('SUPABASE_ANON_KEY'),
    cineshelfEmail: getRequiredEnv('CINESHELF_EMAIL'),
    cineshelfPassword: getRequiredEnv('CINESHELF_PASSWORD'),
    syncIntervalSeconds,
    once: args.has('--once'),
    dryRun: args.has('--dry-run'),
  };
}

function formatStatusLabel(status: DownloadStatus): string {
  switch (status) {
    case 'downloaded':
      return 'Descargada (downloaded)';
    case 'downloading':
      return 'Descargando (downloading)';
    case 'to_download':
      return 'Por descargar (to_download)';
    case 'not_requested':
      return 'No solicitada (not_requested)';
  }
}

async function runSyncCycle(
  qbClient: QbittorrentClient,
  supabase: SupabaseClient,
  userId: string,
  dryRun: boolean
): Promise<void> {
  const torrents = await qbClient.getTorrents();

  const { data, error } = await supabase
    .from('user_movies')
    .select('*, movie:movies(*)')
    .eq('user_id', userId);

  if (error) {
    throw new Error(`Error al consultar biblioteca en Supabase: ${error.message}`);
  }

  const library = (data ?? []).filter(
    (row): row is UserMovieWithDetails =>
      row !== null && typeof row === 'object' && 'movie' in row && row.movie !== null
  );

  let matchedCount = 0;
  let updatedCount = 0;

  for (const torrent of torrents) {
    const matched = findMatchingMovie(torrent.name, library);
    if (!matched) {
      if (dryRun) {
        const parsed = parseTorrentTitleAndYear(torrent.name);
        console.log(
          `[SIN COINCIDENCIA] "${torrent.name}" -> detectado título="${parsed.title}", año=${parsed.year ?? 'ninguno'}`
        );
      }
      continue;
    }

    matchedCount += 1;
    const nextStatus = mapQbittorrentStateToDownloadStatus(
      torrent.state,
      torrent.progress
    );

    if (
      matched.download_status === 'downloaded' &&
      nextStatus === 'downloading'
    ) {
      if (dryRun) {
        console.log(
          `[OK] "${matched.movie.title}" ya figura como Descargada (torrent: ${torrent.name})`
        );
      }
      continue;
    }

    if (matched.download_status === nextStatus) {
      if (dryRun) {
        console.log(
          `[OK] "${matched.movie.title}" (${matched.movie.release_year ?? 's/a'}) ya está en ${formatStatusLabel(nextStatus)}`
        );
      }
      continue;
    }

    if (dryRun) {
      console.log(
        `[DRY-RUN] "${matched.movie.title}" (${matched.movie.release_year ?? 's/a'}): ${formatStatusLabel(matched.download_status)} -> ${formatStatusLabel(nextStatus)} (torrent: ${torrent.name})`
      );
      updatedCount += 1;
      continue;
    }

    const { error: updateError } = await supabase
      .from('user_movies')
      .update({ download_status: nextStatus })
      .eq('id', matched.id)
      .eq('user_id', userId);

    if (updateError) {
      console.error(
        `[ERROR] No se pudo actualizar "${matched.movie.title}": ${updateError.message}`
      );
      continue;
    }

    matched.download_status = nextStatus;
    updatedCount += 1;
    console.log(
      `[ACTUALIZADO] "${matched.movie.title}" (${matched.movie.release_year ?? 's/a'}): -> ${formatStatusLabel(nextStatus)}`
    );
  }

  const prefix = dryRun ? '[DRY-RUN] ' : '';
  console.log(
    `${prefix}Ciclo completado: ${torrents.length} torrents revisados, ${matchedCount} emparejados, ${updatedCount} ${dryRun ? 'por actualizar' : 'actualizados'}.`
  );
}

async function main(): Promise<void> {
  const config = loadConfig();

  console.log('Iniciando CineShelf qBittorrent Sync...');
  if (config.dryRun) {
    console.log('Modo prueba (--dry-run) activado: no se escribirán cambios en Supabase.');
  }

  const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: true,
    },
  });

  const { data: authData, error: authError } =
    await supabase.auth.signInWithPassword({
      email: config.cineshelfEmail,
      password: config.cineshelfPassword,
    });

  if (authError || !authData.user) {
    throw new Error(
      `Error al iniciar sesión en Supabase: ${authError?.message ?? 'usuario no devuelto'}`
    );
  }

  const userId = authData.user.id;
  console.log(`Sesión iniciada en Supabase como ${authData.user.email ?? userId}.`);

  const qbClient = new QbittorrentClient({
    baseUrl: config.qbittorrentUrl,
    username: config.qbittorrentUsername,
    password: config.qbittorrentPassword,
  });

  await runSyncCycle(qbClient, supabase, userId, config.dryRun);

  if (config.once) {
    return;
  }

  console.log(
    `Sincronización continua activa cada ${config.syncIntervalSeconds} segundos. Pulsa Ctrl+C para detener.`
  );

  let isRunning = false;
  const timer = setInterval(async () => {
    if (isRunning) {
      return;
    }
    isRunning = true;
    try {
      await runSyncCycle(qbClient, supabase, userId, config.dryRun);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[ERROR] Fallo en el ciclo de sincronización: ${message}`);
    } finally {
      isRunning = false;
    }
  }, config.syncIntervalSeconds * 1000);

  const shutdown = (): void => {
    console.log('\nDeteniendo CineShelf qBittorrent Sync...');
    clearInterval(timer);
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[FATAL] ${message}`);
  process.exit(1);
});
