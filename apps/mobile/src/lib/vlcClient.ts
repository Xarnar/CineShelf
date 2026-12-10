import AsyncStorage from '@react-native-async-storage/async-storage';
import type {
  LocalDirectoryListing,
  MatchedMovieMedia,
  TorrentsStatusResponse,
  VlcCommandRequest,
  VlcPlaybackStatus,
  WindowsDisplayMode,
  WindowsDisplayRequest,
  WindowsPowerAction,
  WindowsPowerRequest,
} from '@cineshelf/shared';

export const DEFAULT_VLC_PORT = 8765;
const STORAGE_KEY = 'cineshelf.vlc.connection.v1';
const PREFERENCES_STORAGE_KEY = 'cineshelf.vlc.preferences.v1';
const DEFAULT_TIMEOUT_MS = 4000;
const HEALTH_TIMEOUT_MS = 3000;
export const LIBRARY_TIMEOUT_MS = 10000;
const PLAY_TIMEOUT_MS = 12000;

export interface VlcConnectionConfig {
  host: string;
  port: number;
  token: string;
}

export interface VlcPreferences {
  autoSwitchToTv: boolean;
  lockScreenControls: boolean;
}

const DEFAULT_VLC_PREFERENCES: VlcPreferences = {
  autoSwitchToTv: false,
  lockScreenControls: true,
};

export interface VlcPlayResponse {
  ok: boolean;
  path: string;
  status: VlcPlaybackStatus;
}

export interface WindowsActionResponse {
  ok: boolean;
  message?: string;
  vlcClosed?: boolean;
}

export type VlcClientErrorCode =
  | 'CONFIG'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'AUTH'
  | 'HTTP';

export class VlcClientError extends Error {
  readonly code: VlcClientErrorCode;
  readonly status?: number;

  constructor(
    message: string,
    code: VlcClientErrorCode,
    status?: number
  ) {
    super(message);
    this.name = 'VlcClientError';
    this.code = code;
    this.status = status;
  }
}

export function normalizeHost(rawHost: string): string {
  const trimmed = rawHost.trim();
  if (!trimmed) return '';
  const withoutProtocol = trimmed.replace(/^https?:\/\//i, '');
  const withoutPath = withoutProtocol.split('/')[0] ?? '';
  // If user pasted host:port, strip the port part (IPv4/hostname)
  const colonIndex = withoutPath.lastIndexOf(':');
  if (colonIndex > 0 && !withoutPath.includes(']')) {
    const maybePort = withoutPath.slice(colonIndex + 1);
    if (/^\d+$/.test(maybePort)) {
      return withoutPath.slice(0, colonIndex).trim();
    }
  }
  return withoutPath.trim();
}

export function normalizePort(rawPort: number | string | undefined): number {
  const parsed =
    typeof rawPort === 'number' ? rawPort : Number.parseInt(String(rawPort ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 65535) {
    return DEFAULT_VLC_PORT;
  }
  return Math.floor(parsed);
}

export function buildBaseUrl(
  config: Pick<VlcConnectionConfig, 'host' | 'port'>
): string {
  const host = normalizeHost(config.host);
  if (!host) {
    throw new VlcClientError(
      'Configura la dirección IP o nombre del PC primero.',
      'CONFIG'
    );
  }
  const port = normalizePort(config.port);
  return `http://${host}:${port}`;
}

export function isVlcConfigReady(
  config: VlcConnectionConfig | null
): config is VlcConnectionConfig {
  if (!config) return false;
  return (
    normalizeHost(config.host).length > 0 &&
    config.token.trim().length > 0 &&
    config.port >= 1 &&
    config.port <= 65535
  );
}

export async function getVlcConfig(): Promise<VlcConnectionConfig | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VlcConnectionConfig>;
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    return {
      host: normalizeHost(typeof parsed.host === 'string' ? parsed.host : ''),
      port: normalizePort(parsed.port),
      token: typeof parsed.token === 'string' ? parsed.token.trim() : '',
    };
  } catch {
    return null;
  }
}

export async function saveVlcConfig(
  config: VlcConnectionConfig
): Promise<VlcConnectionConfig> {
  const normalized: VlcConnectionConfig = {
    host: normalizeHost(config.host),
    port: normalizePort(config.port),
    token: config.token.trim(),
  };
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  return normalized;
}

export async function clearVlcConfig(): Promise<void> {
  await AsyncStorage.removeItem(STORAGE_KEY);
}

export async function getVlcPreferences(): Promise<VlcPreferences> {
  try {
    const raw = await AsyncStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_VLC_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<VlcPreferences>;
    if (typeof parsed !== 'object' || parsed === null) {
      return { ...DEFAULT_VLC_PREFERENCES };
    }
    return {
      autoSwitchToTv: Boolean(parsed.autoSwitchToTv),
      lockScreenControls:
        typeof parsed.lockScreenControls === 'boolean'
          ? parsed.lockScreenControls
          : DEFAULT_VLC_PREFERENCES.lockScreenControls,
    };
  } catch {
    return { ...DEFAULT_VLC_PREFERENCES };
  }
}

export async function saveVlcPreferences(
  prefs: Partial<VlcPreferences>
): Promise<VlcPreferences> {
  const current = await getVlcPreferences();
  const normalized: VlcPreferences = {
    autoSwitchToTv:
      typeof prefs.autoSwitchToTv === 'boolean'
        ? prefs.autoSwitchToTv
        : current.autoSwitchToTv,
    lockScreenControls:
      typeof prefs.lockScreenControls === 'boolean'
        ? prefs.lockScreenControls
        : current.lockScreenControls,
  };
  await AsyncStorage.setItem(
    PREFERENCES_STORAGE_KEY,
    JSON.stringify(normalized)
  );
  return normalized;
}

export async function playWithDisplayPreference<T>(
  config: VlcConnectionConfig,
  playAction: () => Promise<T>
): Promise<T> {
  try {
    const prefs = await getVlcPreferences();
    if (prefs.autoSwitchToTv) {
      try {
        await sendCommand(config, { action: 'close_vlc' });
      } catch {
        // Ignore if VLC is already closed or agent does not support close_vlc
      }
      await setDisplayMode(config, 'external');
    }
  } catch {
    // Ignore display switch errors so VLC playback is never blocked
  }
  return playAction();
}

interface RequestOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
  timeoutMs?: number;
  skipAuth?: boolean;
}

async function requestJson<T>(
  config: Pick<VlcConnectionConfig, 'host' | 'port'> & { token?: string },
  path: string,
  options: RequestOptions = {}
): Promise<T> {
  const {
    method = 'GET',
    body,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    skipAuth = false,
  } = options;

  const baseUrl = buildBaseUrl(config);
  const token = config.token?.trim() ?? '';
  if (!skipAuth && !token) {
    throw new VlcClientError(
      'Falta el token de acceso (X-Remote-Token).',
      'CONFIG'
    );
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (!skipAuth) {
    headers['X-Remote-Token'] = token;
  }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    if (
      controller.signal.aborted ||
      (err instanceof Error && err.name === 'AbortError')
    ) {
      throw new VlcClientError(
        'Tiempo de espera agotado al conectar con el PC.',
        'TIMEOUT'
      );
    }
    throw new VlcClientError(
      'No se pudo conectar con el PC. Verifica la IP, puerto, firewall y que estés en la misma red Wi-Fi.',
      'NETWORK'
    );
  } finally {
    clearTimeout(timeoutId);
  }

  let data: unknown = null;
  const text = await response.text();
  if (text.trim().length > 0) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const serverMessage =
      data &&
      typeof data === 'object' &&
      'error' in data &&
      typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : null;

    if (response.status === 401) {
      throw new VlcClientError(
        serverMessage ?? 'Token inválido o ausente. Verifica el token del agente PC.',
        'AUTH',
        401
      );
    }

    throw new VlcClientError(
      serverMessage ?? `Error HTTP ${response.status} del agente PC.`,
      'HTTP',
      response.status
    );
  }

  return data as T;
}

export async function checkHealth(
  config: Pick<VlcConnectionConfig, 'host' | 'port'>,
  timeoutMs = HEALTH_TIMEOUT_MS
): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(config, '/health', {
    method: 'GET',
    timeoutMs,
    skipAuth: true,
  });
}

export async function getStatus(
  config: VlcConnectionConfig,
  timeoutMs = HEALTH_TIMEOUT_MS
): Promise<VlcPlaybackStatus> {
  return requestJson<VlcPlaybackStatus>(config, '/status', {
    method: 'GET',
    timeoutMs,
  });
}

export async function getLibrary(
  config: VlcConnectionConfig,
  options?: { refresh?: boolean; timeoutMs?: number }
): Promise<MatchedMovieMedia[]> {
  const query = options?.refresh ? '?refresh=1' : '';
  return requestJson<MatchedMovieMedia[]>(config, `/library${query}`, {
    method: 'GET',
    timeoutMs: options?.timeoutMs ?? LIBRARY_TIMEOUT_MS,
  });
}

export async function getLibraryMatch(
  config: VlcConnectionConfig,
  tmdbId: number,
  options?: { refresh?: boolean; timeoutMs?: number }
): Promise<MatchedMovieMedia | null> {
  const params = new URLSearchParams({ tmdbId: String(tmdbId) });
  if (options?.refresh) {
    params.set('refresh', '1');
  }
  const timeoutMs = options?.timeoutMs ?? LIBRARY_TIMEOUT_MS;

  try {
    const response = await requestJson<{ match: MatchedMovieMedia | null }>(
      config,
      `/library/match?${params.toString()}`,
      {
        method: 'GET',
        timeoutMs,
      }
    );
    return response?.match ?? null;
  } catch (err) {
    if (err instanceof VlcClientError && err.status === 404) {
      const library = await getLibrary(config, {
        refresh: options?.refresh,
        timeoutMs,
      });
      return library.find((item) => item.tmdbId === tmdbId) ?? null;
    }
    throw err;
  }
}

export async function listFiles(
  config: VlcConnectionConfig,
  dir?: string,
  timeoutMs = LIBRARY_TIMEOUT_MS
): Promise<LocalDirectoryListing> {
  const query = dir ? `?dir=${encodeURIComponent(dir)}` : '';
  return requestJson<LocalDirectoryListing>(config, `/files${query}`, {
    method: 'GET',
    timeoutMs,
  });
}

export async function getTorrents(
  config: VlcConnectionConfig,
  timeoutMs = PLAY_TIMEOUT_MS
): Promise<TorrentsStatusResponse> {
  return requestJson<TorrentsStatusResponse>(config, '/torrents', {
    method: 'GET',
    timeoutMs,
  });
}

export async function playFile(
  config: VlcConnectionConfig,
  path: string,
  fullscreen = true
): Promise<VlcPlayResponse> {
  return playWithDisplayPreference(config, () =>
    requestJson<VlcPlayResponse>(config, '/play', {
      method: 'POST',
      body: { path, fullscreen },
      timeoutMs: PLAY_TIMEOUT_MS,
    })
  );
}

export async function playTmdbMovie(
  config: VlcConnectionConfig,
  tmdbId: number,
  fullscreen = true
): Promise<VlcPlayResponse> {
  return playWithDisplayPreference(config, () =>
    requestJson<VlcPlayResponse>(config, '/play', {
      method: 'POST',
      body: { tmdbId, fullscreen },
      timeoutMs: PLAY_TIMEOUT_MS,
    })
  );
}

export async function sendCommand(
  config: VlcConnectionConfig,
  command: VlcCommandRequest
): Promise<VlcPlaybackStatus> {
  return requestJson<VlcPlaybackStatus>(config, '/command', {
    method: 'POST',
    body: command,
    timeoutMs:
      command.action === 'close_vlc' ? PLAY_TIMEOUT_MS : DEFAULT_TIMEOUT_MS,
  });
}

export async function setDisplayMode(
  config: VlcConnectionConfig,
  mode: WindowsDisplayMode
): Promise<WindowsActionResponse> {
  const payload: WindowsDisplayRequest = { mode };
  return requestJson<WindowsActionResponse>(config, '/system/display', {
    method: 'POST',
    body: payload,
    timeoutMs: PLAY_TIMEOUT_MS,
  });
}

export async function sendPowerAction(
  config: VlcConnectionConfig,
  action: WindowsPowerAction,
  delaySeconds?: number
): Promise<WindowsActionResponse> {
  const payload: WindowsPowerRequest = { action, delaySeconds };
  return requestJson<WindowsActionResponse>(config, '/system/power', {
    method: 'POST',
    body: payload,
    timeoutMs: PLAY_TIMEOUT_MS,
  });
}
