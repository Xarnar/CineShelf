import os from 'node:os';
import { MediaLibraryService } from './media.ts';
import { QbittorrentClient, syncQbittorrentToSupabase } from './qbittorrent.ts';
import { createRemoteServer } from './server.ts';
import { VlcClient } from './vlc.ts';

interface RemoteAgentConfig {
  remotePort: number;
  remoteToken: string;
  mediaDirs: string[];
  vlcPath: string;
  vlcHttpPort: number;
  vlcHttpPassword: string;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  cineshelfEmail?: string;
  cineshelfPassword?: string;
  enablePowerControls: boolean;
  autoDisplaySwitch: boolean;
  qbittorrentUrl?: string;
  qbittorrentUsername: string;
  qbittorrentPassword: string;
  qbittorrentSyncIntervalSeconds: number;
}

function getRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Falta la variable de entorno obligatoria: ${name}`);
  }
  return value;
}

function parsePort(raw: string | undefined, fallback: number): number {
  const num = Number(raw ?? fallback);
  if (!Number.isInteger(num) || num < 1 || num > 65535) {
    return fallback;
  }
  return num;
}

function parseBoolean(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined) {
    return fallback;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') {
    return true;
  }
  if (normalized === 'false' || normalized === '0' || normalized === 'no') {
    return false;
  }
  return fallback;
}

function loadConfig(): RemoteAgentConfig {
  const rawMediaDirs = process.env.MEDIA_DIRS ?? '';
  const mediaDirs = rawMediaDirs
    .split(';')
    .map((entry) => entry.trim())
    .filter(Boolean);

  return {
    remotePort: parsePort(process.env.REMOTE_PORT, 8765),
    remoteToken: getRequiredEnv('REMOTE_TOKEN'),
    mediaDirs,
    vlcPath:
      process.env.VLC_PATH?.trim() ||
      'C:\\Program Files\\VideoLAN\\VLC\\vlc.exe',
    vlcHttpPort: parsePort(process.env.VLC_HTTP_PORT, 8081),
    vlcHttpPassword: getRequiredEnv('VLC_HTTP_PASSWORD'),
    supabaseUrl: process.env.SUPABASE_URL?.trim() || undefined,
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY?.trim() || undefined,
    cineshelfEmail: process.env.CINESHELF_EMAIL?.trim() || undefined,
    cineshelfPassword: process.env.CINESHELF_PASSWORD?.trim() || undefined,
    enablePowerControls: parseBoolean(process.env.ENABLE_POWER_CONTROLS, true),
    autoDisplaySwitch: parseBoolean(process.env.AUTO_DISPLAY_SWITCH, false),
    qbittorrentUrl: process.env.QBITTORRENT_URL?.trim() || undefined,
    qbittorrentUsername: process.env.QBITTORRENT_USERNAME?.trim() || 'admin',
    qbittorrentPassword: process.env.QBITTORRENT_PASSWORD ?? '',
    qbittorrentSyncIntervalSeconds: Math.max(
      10,
      parsePort(process.env.QBITTORRENT_SYNC_INTERVAL_SECONDS, 30)
    ),
  };
}

function getLanIpv4Addresses(): string[] {
  const interfaces = os.networkInterfaces();
  const addresses: string[] = [];

  for (const entries of Object.values(interfaces)) {
    if (!entries) {
      continue;
    }
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) {
        addresses.push(info.address);
      }
    }
  }

  return addresses;
}

async function main(): Promise<void> {
  const config = loadConfig();

  console.log('Iniciando CineShelf VLC Remote...');

  const mediaService = new MediaLibraryService({
    mediaDirs: config.mediaDirs,
    supabaseUrl: config.supabaseUrl,
    supabaseAnonKey: config.supabaseAnonKey,
    cineshelfEmail: config.cineshelfEmail,
    cineshelfPassword: config.cineshelfPassword,
  });

  await mediaService.init();

  const vlcClient = new VlcClient({
    vlcPath: config.vlcPath,
    httpPort: config.vlcHttpPort,
    httpPassword: config.vlcHttpPassword,
  });

  const qbittorrentClient = config.qbittorrentUrl
    ? new QbittorrentClient({
        baseUrl: config.qbittorrentUrl,
        username: config.qbittorrentUsername,
        password: config.qbittorrentPassword,
      })
    : null;

  const server = createRemoteServer({
    remoteToken: config.remoteToken,
    enablePowerControls: config.enablePowerControls,
    autoDisplaySwitch: config.autoDisplaySwitch,
    vlcClient,
    mediaService,
    qbittorrentClient,
  });

  server.listen(config.remotePort, '0.0.0.0', () => {
    const lanIps = getLanIpv4Addresses();
    console.log(
      `Servidor VLC Remote escuchando en 0.0.0.0:${config.remotePort}`
    );
    if (lanIps.length > 0) {
      console.log('Direcciones LAN disponibles para la app móvil:');
      for (const ip of lanIps) {
        console.log(`  - http://${ip}:${config.remotePort}`);
      }
    } else {
      console.log(
        `  - http://127.0.0.1:${config.remotePort} (no se detectaron interfaces LAN externas)`
      );
    }

    if (mediaService.mediaDirs.length > 0) {
      console.log(`Carpetas permitidas (MEDIA_DIRS): ${mediaService.mediaDirs.join(' ; ')}`);
    } else {
      console.warn('[WARN] MEDIA_DIRS está vacío; no se podrán listar ni reproducir archivos.');
    }

    console.log(
      `VLC HTTP API local: http://127.0.0.1:${config.vlcHttpPort} | Controles energía: ${config.enablePowerControls ? 'activos' : 'desactivados'} | Auto HDMI: ${config.autoDisplaySwitch ? 'activo' : 'desactivado'} | qBittorrent: ${config.qbittorrentUrl ? config.qbittorrentUrl : 'desactivado'}`
    );
    console.log('Pulsa Ctrl+C para detener.');
  });

  let syncTimer: ReturnType<typeof setInterval> | null = null;
  if (qbittorrentClient && mediaService.hasSupabaseAuth()) {
    const runSync = async (): Promise<void> => {
      try {
        await syncQbittorrentToSupabase(qbittorrentClient, mediaService);
      } catch {
        // qBittorrent may be closed or temporarily unavailable; retry on next tick
      }
    };

    void runSync();
    syncTimer = setInterval(() => {
      void runSync();
    }, config.qbittorrentSyncIntervalSeconds * 1000);
    console.log(
      `Sincronización automática qBittorrent → Supabase activa cada ${config.qbittorrentSyncIntervalSeconds}s.`
    );
  }

  const shutdown = (): void => {
    console.log('\nDeteniendo CineShelf VLC Remote...');
    if (syncTimer) {
      clearInterval(syncTimer);
      syncTimer = null;
    }
    server.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[FATAL] ${message}`);
  process.exit(1);
});
