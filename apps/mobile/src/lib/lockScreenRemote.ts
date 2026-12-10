import type { VlcCommandRequest, VlcPlaybackStatus } from '@cineshelf/shared';
import {
  requireOptionalNativeModule,
  type EventSubscription,
} from 'expo-modules-core';
import { PermissionsAndroid, Platform } from 'react-native';
import {
  buildBaseUrl,
  isVlcConfigReady,
  type VlcConnectionConfig,
} from './vlcClient';

export type LockScreenActionType =
  | 'play'
  | 'pause'
  | 'toggle_pause'
  | 'rewind_10'
  | 'forward_10'
  | 'stop'
  | 'seek_to';

interface NativeLockScreenSessionPayload {
  title: string;
  subtitle: string;
  isPlaying: boolean;
  positionSeconds: number;
  durationSeconds: number;
  playbackRate: number;
  artworkUrl: string | null;
  baseUrl: string | null;
  token: string | null;
}

interface NativeLockScreenActionEvent {
  action: LockScreenActionType;
  handledNatively: boolean;
  statusJson?: string | null;
  seekSeconds?: number | null;
}

interface NativeVlcMediaSessionModule {
  isSupported(): boolean;
  updateSession(payload: NativeLockScreenSessionPayload): boolean;
  clearSession(): boolean;
  addListener(
    eventName: 'onLockScreenAction',
    listener: (event: NativeLockScreenActionEvent) => void
  ): EventSubscription;
}

export interface LockScreenActionEvent {
  action: LockScreenActionType;
  handledNatively: boolean;
  status: VlcPlaybackStatus | null;
  seekSeconds: number | null;
}

export interface SyncLockScreenRemoteOptions {
  enabled: boolean;
  status: VlcPlaybackStatus | null;
  config: VlcConnectionConfig | null;
  artworkUrl?: string | null;
  titleOverride?: string | null;
}

const nativeModule: NativeVlcMediaSessionModule | null =
  Platform.OS === 'android'
    ? requireOptionalNativeModule<NativeVlcMediaSessionModule>('VlcMediaSession')
    : null;

let isSessionActive = false;
let hasRequestedNotificationPermission = false;

export function isLockScreenRemoteSupported(): boolean {
  if (Platform.OS !== 'android' || !nativeModule) {
    return false;
  }
  try {
    return Boolean(nativeModule.isSupported());
  } catch {
    return false;
  }
}

export async function ensureLockScreenNotificationPermission(
  forceRequest = false
): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return false;
  }

  const apiLevel = Number(Platform.Version);
  if (!Number.isFinite(apiLevel) || apiLevel < 33) {
    return true;
  }

  const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
  if (!permission) {
    return true;
  }

  try {
    const alreadyGranted = await PermissionsAndroid.check(permission);
    if (alreadyGranted) {
      return true;
    }

    if (hasRequestedNotificationPermission && !forceRequest) {
      return false;
    }

    hasRequestedNotificationPermission = true;
    const result = await PermissionsAndroid.request(permission, {
      title: 'Controles en pantalla de bloqueo',
      message:
        'CineShelf necesita permiso de notificaciones para mostrar los controles de VLC en la pantalla de bloqueo.',
      buttonPositive: 'Permitir',
      buttonNegative: 'Ahora no',
    });
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

export function mapLockScreenActionToVlcCommand(
  event: Pick<LockScreenActionEvent, 'action' | 'seekSeconds'>
): VlcCommandRequest | null {
  switch (event.action) {
    case 'play':
      return { action: 'play' };
    case 'pause':
      return { action: 'pause' };
    case 'toggle_pause':
      return { action: 'toggle_pause' };
    case 'stop':
      return { action: 'stop' };
    case 'rewind_10':
      return { action: 'seek', seconds: -10, relative: true };
    case 'forward_10':
      return { action: 'seek', seconds: 10, relative: true };
    case 'seek_to':
      return {
        action: 'seek',
        seconds: Math.max(0, Math.round(event.seekSeconds ?? 0)),
        relative: false,
      };
    default:
      return null;
  }
}

export function clearLockScreenRemote(): void {
  const wasActive = isSessionActive;
  isSessionActive = false;

  if (!nativeModule) {
    return;
  }

  if (!wasActive) {
    // Still attempt a clean no-op stop in case a service survived hot reload
    try {
      nativeModule.clearSession();
    } catch {
      // Ignore cleanup errors
    }
    return;
  }

  try {
    nativeModule.clearSession();
  } catch {
    // Ignore cleanup errors
  }
}

export async function syncLockScreenRemote(
  options: SyncLockScreenRemoteOptions
): Promise<void> {
  if (!nativeModule) {
    return;
  }

  const { enabled, status, config, artworkUrl, titleOverride } = options;
  const shouldShow =
    enabled &&
    isVlcConfigReady(config) &&
    status !== null &&
    status.vlcRunning &&
    (status.state === 'playing' || status.state === 'paused');

  if (!shouldShow) {
    if (isSessionActive) {
      clearLockScreenRemote();
    }
    return;
  }

  if (!isSessionActive) {
    await ensureLockScreenNotificationPermission(false);
  }

  const safeTitle =
    titleOverride?.trim() ||
    status.title?.trim() ||
    status.filename?.trim() ||
    'CineShelf · VLC';
  const isPlaying = status.state === 'playing';
  const safeSubtitle = isPlaying
    ? 'Reproduciendo · VLC en PC'
    : 'En pausa · VLC en PC';
  const positionSeconds =
    Number.isFinite(status.timeSeconds) && status.timeSeconds > 0
      ? status.timeSeconds
      : 0;
  const durationSeconds =
    Number.isFinite(status.durationSeconds) && status.durationSeconds > 0
      ? status.durationSeconds
      : 0;
  const playbackRate =
    Number.isFinite(status.rate) && status.rate > 0 ? status.rate : 1.0;

  let baseUrl: string | null = null;
  try {
    baseUrl = buildBaseUrl(config);
  } catch {
    baseUrl = null;
  }

  try {
    nativeModule.updateSession({
      title: safeTitle,
      subtitle: safeSubtitle,
      isPlaying,
      positionSeconds,
      durationSeconds,
      playbackRate,
      artworkUrl: artworkUrl?.trim() || null,
      baseUrl,
      token: config.token.trim() || null,
    });
    isSessionActive = true;
  } catch {
    // Never break remote playback UI if the OS rejects foreground service start
  }
}

function parseStatusJson(raw: string | null | undefined): VlcPlaybackStatus | null {
  if (!raw || typeof raw !== 'string') {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<VlcPlaybackStatus>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.state !== 'string') {
      return null;
    }
    return parsed as VlcPlaybackStatus;
  } catch {
    return null;
  }
}

export function subscribeLockScreenActions(
  listener: (event: LockScreenActionEvent) => void
): () => void {
  if (!nativeModule) {
    return () => {};
  }

  try {
    const subscription = nativeModule.addListener('onLockScreenAction', (raw) => {
      if (raw.action === 'stop') {
        isSessionActive = false;
      }
      const parsedStatus = parseStatusJson(raw.statusJson);
      if (
        parsedStatus &&
        (!parsedStatus.vlcRunning || parsedStatus.state === 'stopped')
      ) {
        isSessionActive = false;
      }
      listener({
        action: raw.action,
        handledNatively: Boolean(raw.handledNatively),
        status: parsedStatus,
        seekSeconds:
          typeof raw.seekSeconds === 'number' && Number.isFinite(raw.seekSeconds)
            ? raw.seekSeconds
            : null,
      });
    });

    return () => {
      try {
        subscription.remove();
      } catch {
        // Ignore teardown errors
      }
    };
  } catch {
    return () => {};
  }
}
