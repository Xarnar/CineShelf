import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type {
  TorrentsStatusResponse,
  VlcCommandRequest,
  VlcPlaybackStatus,
  WindowsDisplayRequest,
  WindowsPowerRequest,
} from '@cineshelf/shared';
import { findMatchingMovie } from '@cineshelf/shared/media/matcher';
import { MediaLibraryService, MediaPathAccessError } from './media.ts';
import {
  mapQbittorrentTorrent,
  QbittorrentClient,
  sortTorrentProgressItems,
} from './qbittorrent.ts';
import { VlcClient } from './vlc.ts';
import {
  executeWindowsPowerAction,
  isValidDisplayMode,
  isValidPowerAction,
  switchWindowsDisplay,
  WindowsControlError,
} from './windows.ts';

export interface RemoteServerOptions {
  remoteToken: string;
  enablePowerControls: boolean;
  autoDisplaySwitch: boolean;
  vlcClient: VlcClient;
  mediaService: MediaLibraryService;
  qbittorrentClient?: QbittorrentClient | null;
  switchDisplay?: typeof switchWindowsDisplay;
  displaySwitchDelayMs?: number;
}

const DEFAULT_DISPLAY_SWITCH_DELAY_MS = 900;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class BadRequestError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'BadRequestError';
  }
}

class NotFoundError extends Error {
  readonly statusCode = 404;
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

const MAX_BODY_BYTES = 256 * 1024;

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Remote-Token',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function isTokenValid(provided: string | undefined, expected: string): boolean {
  if (!provided) {
    return false;
  }
  const providedBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new BadRequestError('El cuerpo de la petición excede el tamaño máximo permitido.');
    }
    chunks.push(buf);
  }

  if (chunks.length === 0) {
    return {};
  }

  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) {
    return {};
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new BadRequestError('JSON inválido en el cuerpo de la petición.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new BadRequestError('Se esperaba un objeto JSON.');
  }

  return parsed as Record<string, unknown>;
}

function parseVlcCommandRequest(body: Record<string, unknown>): VlcCommandRequest {
  const action = body.action;
  if (typeof action !== 'string') {
    throw new BadRequestError('Falta el campo "action".');
  }

  switch (action) {
    case 'play_file':
      if (typeof body.path !== 'string' || body.path.trim().length === 0) {
        throw new BadRequestError('El comando play_file requiere "path".');
      }
      return {
        action: 'play_file',
        path: body.path,
        fullscreen:
          typeof body.fullscreen === 'boolean' ? body.fullscreen : undefined,
      };

    case 'play':
    case 'pause':
    case 'toggle_pause':
    case 'stop':
    case 'close_vlc':
    case 'toggle_mute':
    case 'toggle_fullscreen':
      return { action };

    case 'seek':
      if (typeof body.seconds !== 'number' || !Number.isFinite(body.seconds)) {
        throw new BadRequestError('El comando seek requiere "seconds" numérico.');
      }
      return {
        action: 'seek',
        seconds: body.seconds,
        relative: typeof body.relative === 'boolean' ? body.relative : undefined,
      };

    case 'seek_position':
      if (typeof body.position !== 'number' || !Number.isFinite(body.position)) {
        throw new BadRequestError(
          'El comando seek_position requiere "position" numérico (0..1).'
        );
      }
      return { action: 'seek_position', position: body.position };

    case 'set_volume':
      if (typeof body.volume !== 'number' || !Number.isFinite(body.volume)) {
        throw new BadRequestError(
          'El comando set_volume requiere "volume" numérico (0..200).'
        );
      }
      return { action: 'set_volume', volume: body.volume };

    case 'set_mute':
      if (typeof body.muted !== 'boolean') {
        throw new BadRequestError('El comando set_mute requiere "muted" booleano.');
      }
      return { action: 'set_mute', muted: body.muted };

    case 'set_fullscreen':
      if (typeof body.fullscreen !== 'boolean') {
        throw new BadRequestError(
          'El comando set_fullscreen requiere "fullscreen" booleano.'
        );
      }
      return { action: 'set_fullscreen', fullscreen: body.fullscreen };

    case 'set_rate':
      if (typeof body.rate !== 'number' || !Number.isFinite(body.rate)) {
        throw new BadRequestError('El comando set_rate requiere "rate" numérico.');
      }
      return { action: 'set_rate', rate: body.rate };

    case 'set_audio_track':
      if (typeof body.trackId !== 'number' || !Number.isInteger(body.trackId)) {
        throw new BadRequestError(
          'El comando set_audio_track requiere "trackId" entero.'
        );
      }
      return { action: 'set_audio_track', trackId: body.trackId };

    case 'set_subtitle_track':
      if (typeof body.trackId !== 'number' || !Number.isInteger(body.trackId)) {
        throw new BadRequestError(
          'El comando set_subtitle_track requiere "trackId" entero.'
        );
      }
      return { action: 'set_subtitle_track', trackId: body.trackId };

    case 'add_subtitle':
      if (typeof body.path !== 'string' || body.path.trim().length === 0) {
        throw new BadRequestError('El comando add_subtitle requiere "path".');
      }
      return { action: 'add_subtitle', path: body.path };

    case 'set_audio_delay':
      if (typeof body.seconds !== 'number' || !Number.isFinite(body.seconds)) {
        throw new BadRequestError(
          'El comando set_audio_delay requiere "seconds" numérico.'
        );
      }
      return { action: 'set_audio_delay', seconds: body.seconds };

    case 'set_subtitle_delay':
      if (typeof body.seconds !== 'number' || !Number.isFinite(body.seconds)) {
        throw new BadRequestError(
          'El comando set_subtitle_delay requiere "seconds" numérico.'
        );
      }
      return { action: 'set_subtitle_delay', seconds: body.seconds };

    default:
      throw new BadRequestError(`Acción VLC no soportada: ${action}`);
  }
}

async function attachMatchedTmdbId(
  status: VlcPlaybackStatus,
  mediaService: MediaLibraryService,
  knownTmdbId?: number | null
): Promise<VlcPlaybackStatus> {
  if (knownTmdbId !== undefined) {
    return { ...status, matchedTmdbId: knownTmdbId };
  }
  if (!status.vlcRunning) {
    return { ...status, matchedTmdbId: null };
  }
  const lookupName = status.filename ?? status.title;
  const matchedTmdbId = await mediaService.findMatchedTmdbIdForFilename(lookupName);
  return { ...status, matchedTmdbId };
}

export function createRemoteServer(options: RemoteServerOptions): http.Server {
  const {
    remoteToken,
    enablePowerControls,
    autoDisplaySwitch,
    vlcClient,
    mediaService,
    qbittorrentClient = null,
    switchDisplay = switchWindowsDisplay,
    displaySwitchDelayMs = DEFAULT_DISPLAY_SWITCH_DELAY_MS,
  } = options;

  let shouldRestartVlcOnNextPlay = false;

  return http.createServer(async (req, res) => {
    try {
      const method = (req.method ?? 'GET').toUpperCase();
      if (method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, X-Remote-Token',
        });
        res.end();
        return;
      }

      const url = new URL(req.url ?? '/', 'http://localhost');
      const pathname = url.pathname;

      if (method === 'GET' && pathname === '/health') {
        sendJson(res, 200, { ok: true });
        return;
      }

      const rawHeader = req.headers['x-remote-token'];
      const providedToken = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
      if (!isTokenValid(providedToken, remoteToken)) {
        sendJson(res, 401, { error: 'Token inválido o ausente.' });
        return;
      }

      if (method === 'GET' && pathname === '/status') {
        const status = await vlcClient.getStatus();
        const enriched = await attachMatchedTmdbId(status, mediaService);
        sendJson(res, 200, enriched);
        return;
      }

      if (method === 'GET' && pathname === '/library') {
        const refreshParam = url.searchParams.get('refresh');
        const forceRefresh = refreshParam === '1' || refreshParam === 'true';
        const items = await mediaService.getMatchedLibrary(forceRefresh);
        sendJson(res, 200, items);
        return;
      }

      if (method === 'GET' && pathname === '/library/match') {
        const rawTmdbId = url.searchParams.get('tmdbId');
        const tmdbId =
          rawTmdbId && /^\d+$/.test(rawTmdbId.trim())
            ? Number.parseInt(rawTmdbId.trim(), 10)
            : Number.NaN;
        if (!Number.isInteger(tmdbId) || tmdbId <= 0) {
          throw new BadRequestError('Parámetro "tmdbId" inválido o ausente.');
        }
        const refreshParam = url.searchParams.get('refresh');
        const forceRefresh = refreshParam === '1' || refreshParam === 'true';
        const match = await mediaService.findCachedMatchByTmdbId(
          tmdbId,
          forceRefresh
        );
        sendJson(res, 200, { match });
        return;
      }

      if (method === 'GET' && pathname === '/files') {
        const dirParam = url.searchParams.get('dir') ?? undefined;
        const listing = await mediaService.listDirectory(dirParam);
        sendJson(res, 200, listing);
        return;
      }

      if (method === 'GET' && pathname === '/torrents') {
        if (!qbittorrentClient) {
          const disabledPayload: TorrentsStatusResponse = {
            enabled: false,
            torrents: [],
          };
          sendJson(res, 200, disabledPayload);
          return;
        }

        try {
          const [rawTorrents, library] = await Promise.all([
            qbittorrentClient.getTorrents(),
            mediaService.getLoadedLibrary(),
          ]);

          const mapped = rawTorrents.map((torrent) => {
            const matched =
              library.length > 0
                ? findMatchingMovie(torrent.name, library)
                : null;
            return mapQbittorrentTorrent(
              torrent,
              matched
                ? { tmdbId: matched.tmdb_id, title: matched.movie.title }
                : null
            );
          });

          const payload: TorrentsStatusResponse = {
            enabled: true,
            torrents: sortTorrentProgressItems(mapped),
            error: null,
          };
          sendJson(res, 200, payload);
        } catch (err) {
          const rawMessage = err instanceof Error ? err.message : String(err);
          const isUnreachable =
            err instanceof Error &&
            (err.name === 'TimeoutError' ||
              err.name === 'AbortError' ||
              /fetch failed|ECONNREFUSED|ENOTFOUND|EHOSTUNREACH/i.test(
                rawMessage
              ));
          const friendlyError = isUnreachable
            ? 'No se pudo conectar con qBittorrent. Verifica que esté abierto y con la WebUI activada.'
            : rawMessage;
          const errorPayload: TorrentsStatusResponse = {
            enabled: true,
            torrents: [],
            error: friendlyError,
          };
          sendJson(res, 200, errorPayload);
        }
        return;
      }

      if (method === 'POST' && pathname === '/play') {
        const body = await readJsonBody(req);
        const fullscreen =
          typeof body.fullscreen === 'boolean' ? body.fullscreen : true;

        let safeFilePath: string;
        let knownTmdbId: number | null | undefined;

        if (typeof body.path === 'string' && body.path.trim().length > 0) {
          safeFilePath = mediaService.assertSafePath(body.path);
        } else if (
          typeof body.tmdbId === 'number' &&
          Number.isInteger(body.tmdbId) &&
          body.tmdbId > 0
        ) {
          const matched = await mediaService.findMatchedByTmdbId(body.tmdbId);
          if (!matched) {
            throw new NotFoundError(
              `No se encontró ningún archivo local emparejado para tmdbId=${body.tmdbId}.`
            );
          }
          safeFilePath = mediaService.assertSafePath(matched.file.path);
          knownTmdbId = matched.tmdbId;
        } else {
          throw new BadRequestError(
            'Debes enviar { "path": string } o { "tmdbId": number }.'
          );
        }

        try {
          await fs.access(safeFilePath);
        } catch {
          throw new NotFoundError('El archivo solicitado no existe en el disco.');
        }

        if (autoDisplaySwitch) {
          try {
            const currentStatus = await vlcClient.getStatus();
            if (currentStatus.vlcRunning) {
              await vlcClient.closeVlc();
            }
            await switchDisplay('external');
            if (displaySwitchDelayMs > 0) {
              await delay(displaySwitchDelayMs);
            }
            shouldRestartVlcOnNextPlay = false;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.warn(`[WARN] No se pudo cambiar pantalla automáticamente: ${msg}`);
          }
        } else if (shouldRestartVlcOnNextPlay) {
          try {
            const currentStatus = await vlcClient.getStatus();
            if (currentStatus.vlcRunning) {
              await vlcClient.closeVlc();
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.warn(
              `[WARN] No se pudo reiniciar VLC tras cambio de pantalla: ${msg}`
            );
          } finally {
            shouldRestartVlcOnNextPlay = false;
          }
        }

        const status = await vlcClient.playFile(safeFilePath, fullscreen);
        const enriched = await attachMatchedTmdbId(
          status,
          mediaService,
          knownTmdbId
        );

        sendJson(res, 200, { ok: true, path: safeFilePath, status: enriched });
        return;
      }

      if (method === 'POST' && pathname === '/command') {
        const body = await readJsonBody(req);
        const command = parseVlcCommandRequest(body);

        if (command.action === 'play_file' || command.action === 'add_subtitle') {
          const safePath = mediaService.assertSafePath(command.path);
          try {
            await fs.access(safePath);
          } catch {
            throw new NotFoundError('El archivo solicitado no existe en el disco.');
          }
          command.path = safePath;
        }

        const status = await vlcClient.executeCommand(command);
        if (command.action === 'close_vlc') {
          shouldRestartVlcOnNextPlay = false;
        }
        const enriched = await attachMatchedTmdbId(status, mediaService);
        sendJson(res, 200, enriched);
        return;
      }

      if (method === 'POST' && pathname === '/system/display') {
        const body = (await readJsonBody(req)) as Partial<WindowsDisplayRequest>;
        if (!isValidDisplayMode(body.mode)) {
          throw new BadRequestError(
            'Modo de pantalla inválido. Usa: external, extend, internal o clone.'
          );
        }

        let vlcClosed = false;
        try {
          const currentStatus = await vlcClient.getStatus();
          if (currentStatus.vlcRunning && currentStatus.state === 'stopped') {
            await vlcClient.closeVlc();
            vlcClosed = true;
            shouldRestartVlcOnNextPlay = false;
          } else if (currentStatus.vlcRunning) {
            shouldRestartVlcOnNextPlay = true;
          } else {
            shouldRestartVlcOnNextPlay = false;
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn(
            `[WARN] No se pudo verificar/cerrar VLC antes de cambiar pantalla: ${msg}`
          );
        }

        const result = await switchDisplay(body.mode);
        if (displaySwitchDelayMs > 0) {
          await delay(displaySwitchDelayMs);
        }

        sendJson(res, 200, { ok: true, ...result, vlcClosed });
        return;
      }

      if (method === 'POST' && pathname === '/system/power') {
        const body = (await readJsonBody(req)) as Partial<WindowsPowerRequest>;
        if (!isValidPowerAction(body.action)) {
          throw new BadRequestError(
            'Acción de energía inválida. Usa: suspend, shutdown o abort_shutdown.'
          );
        }

        const result = await executeWindowsPowerAction(
          {
            action: body.action,
            delaySeconds:
              typeof body.delaySeconds === 'number'
                ? body.delaySeconds
                : undefined,
          },
          enablePowerControls
        );
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      sendJson(res, 404, { error: `Ruta no encontrada: ${method} ${pathname}` });
    } catch (err) {
      if (
        err instanceof MediaPathAccessError ||
        err instanceof WindowsControlError ||
        err instanceof BadRequestError ||
        err instanceof NotFoundError
      ) {
        sendJson(res, err.statusCode, { error: err.message });
        return;
      }

      if (
        err &&
        typeof err === 'object' &&
        'code' in err &&
        err.code === 'ENOENT'
      ) {
        sendJson(res, 404, { error: 'Archivo o carpeta no encontrada.' });
        return;
      }

      const message = err instanceof Error ? err.message : String(err);
      console.error(`[ERROR] ${req.method} ${req.url}: ${message}`);
      sendJson(res, 500, { error: message });
    }
  });
}
