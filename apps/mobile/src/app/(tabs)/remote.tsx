import {
  getTmdbImageUrl,
  RATING_STEPS,
  type LocalDirectoryListing,
  type LocalMediaFile,
  type MatchedMovieMedia,
  type TorrentProgressItem,
  type TorrentsStatusResponse,
  type VlcCommandRequest,
  type VlcPlaybackState,
  type VlcPlaybackStatus,
  type VlcTrack,
  type WindowsDisplayMode,
  type WindowsPowerAction,
} from '@cineshelf/shared';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  type LayoutChangeEvent,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ConfirmModal } from '@/components/ConfirmModal';
import {
  clearLockScreenRemote,
  ensureLockScreenNotificationPermission,
  mapLockScreenActionToVlcCommand,
  subscribeLockScreenActions,
  syncLockScreenRemote,
} from '@/lib/lockScreenRemote';
import { supabase } from '@/lib/supabase';
import { colors, radii, sharedStyles, spacing } from '@/lib/theme';
import {
  checkHealth,
  DEFAULT_VLC_PORT,
  getLibrary,
  getLibraryMatch,
  getStatus,
  getTorrents,
  getVlcConfig,
  getVlcPreferences,
  isVlcConfigReady,
  listFiles,
  normalizeHost,
  normalizePort,
  playFile,
  playTmdbMovie,
  saveVlcConfig,
  saveVlcPreferences,
  sendCommand,
  sendPowerAction,
  setDisplayMode,
  type VlcConnectionConfig,
} from '@/lib/vlcClient';
import { useAuth } from '@/providers/AuthProvider';

type RemoteSection = 'controls' | 'library' | 'files' | 'downloads';
type TrackPickerKind = 'audio' | 'subtitle';

interface TrackPickerOption {
  key: string;
  kind: 'track' | 'external_subtitle';
  id?: number;
  path?: string;
  label: string;
  subtitle?: string | null;
  badge?: string;
  selected: boolean;
}

interface ConfirmState {
  title: string;
  message: string;
  confirmText: string;
  destructive?: boolean;
  onConfirm: () => Promise<void> | void;
}

interface FeedbackBanner {
  type: 'success' | 'error' | 'info';
  message: string;
}

interface WatchSuggestion {
  sessionKey: string;
  tmdbId: number;
  title: string;
}

interface TrackedPlayback {
  sessionKey: string;
  tmdbId: number;
  title: string;
  maxPosition: number;
  lastState: VlcPlaybackState;
}

const SPEED_OPTIONS = [1.0, 1.25, 1.5] as const;
const MAX_VOLUME = 200;
const POLL_INTERVAL_MS = 1000;
const TORRENTS_POLL_INTERVAL_MS = 3000;
const WATCH_SUGGESTION_ACTIVE_THRESHOLD = 0.9;
const WATCH_SUGGESTION_STOPPED_THRESHOLD = 0.85;

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(secs)}`;
  }
  return `${mins}:${pad(secs)}`;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 ** 3) {
    return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  }
  if (bytes >= 1024 ** 2) {
    return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatDelay(seconds: number): string {
  const safe = Number.isFinite(seconds) ? seconds : 0;
  const rounded = Math.round(safe * 10) / 10;
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toFixed(1)}s`;
}

function formatTrackLabel(track: VlcTrack): string {
  const name = track.name.trim();
  const language = track.language?.trim();
  if (language && !name.toLowerCase().includes(language.toLowerCase())) {
    return `${name} (${language})`;
  }
  return name;
}

function formatTrackCount(count: number): string {
  return count === 1 ? '1 disponible' : `${count} disponibles`;
}

function getFilenameFromPath(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

function getFileExtensionLabel(filePath: string): string {
  const name = getFilenameFromPath(filePath);
  const dotIdx = name.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === name.length - 1) return 'SUB';
  return name.slice(dotIdx + 1).toUpperCase();
}

function formatSubtitleSummaryCount(
  embeddedCount: number,
  externalCount: number
): string {
  const parts: string[] = [];
  if (embeddedCount > 0) {
    parts.push(formatTrackCount(embeddedCount));
  }
  if (externalCount > 0) {
    parts.push(
      externalCount === 1
        ? '1 archivo externo'
        : `${externalCount} archivos externos`
    );
  }
  return parts.length > 0 ? parts.join(' · ') : 'Sin pistas detectadas';
}

function formatDownloadSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) {
    return '0 KB/s';
  }
  if (bytesPerSec >= 1024 ** 2) {
    return `${(bytesPerSec / 1024 ** 2).toFixed(2)} MB/s`;
  }
  return `${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`;
}

function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds >= 8640000) {
    return '—';
  }
  const safe = Math.floor(seconds);
  if (safe < 60) {
    return `${safe}s`;
  }
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (safe < 3600) {
    return `${mins}m ${secs}s`;
  }
  const hrs = Math.floor(safe / 3600);
  const remMins = Math.floor((safe % 3600) / 60);
  if (safe < 86400) {
    return `${hrs}h ${remMins}m`;
  }
  const days = Math.floor(safe / 86400);
  const remHrs = Math.floor((safe % 86400) / 3600);
  return `${days}d ${remHrs}h`;
}

type TorrentBadgeTone = 'active' | 'success' | 'paused' | 'error' | 'muted';

function getTorrentStateInfo(
  state: string,
  progress: number
): { label: string; tone: TorrentBadgeTone } {
  switch (state.trim().toLowerCase()) {
    case 'downloading':
    case 'forceddl':
      return { label: 'Descargando', tone: 'active' };
    case 'metadl':
    case 'forcedmetadl':
      return { label: 'Metadatos', tone: 'active' };
    case 'moving':
      return { label: 'Moviendo', tone: 'active' };
    case 'stalleddl':
      return { label: 'En espera', tone: 'paused' };
    case 'queueddl':
      return { label: 'En cola', tone: 'muted' };
    case 'checkingdl':
    case 'checkingup':
    case 'checkingresumedata':
      return { label: 'Comprobando', tone: 'muted' };
    case 'allocating':
      return { label: 'Asignando', tone: 'muted' };
    case 'pauseddl':
    case 'stoppeddl':
      return { label: 'Pausado', tone: 'paused' };
    case 'uploading':
    case 'forcedup':
    case 'stalledup':
    case 'queuedup':
    case 'pausedup':
    case 'stoppedup':
      return { label: 'Completado', tone: 'success' };
    case 'error':
    case 'missingfiles':
      return { label: 'Error', tone: 'error' };
    default:
      return progress >= 1
        ? { label: 'Completado', tone: 'success' }
        : { label: state || 'Desconocido', tone: 'muted' };
  }
}

function isTorrentDownloading(item: TorrentProgressItem): boolean {
  const normalized = item.state.trim().toLowerCase();
  return (
    normalized === 'downloading' ||
    normalized === 'forceddl' ||
    normalized === 'metadl' ||
    normalized === 'forcedmetadl'
  );
}

interface TouchSliderProps {
  /** Current normalized value between 0 and 1. */
  value: number;
  /** Optional marker position between 0 and 1 (e.g. 100% volume mark on a 0-200% bar). */
  marker?: number;
  disabled?: boolean;
  accentColor?: string;
  onChange?: (nextRatio: number) => void;
  onCommit: (nextRatio: number) => void;
}

function TouchSlider({
  value,
  marker,
  disabled = false,
  accentColor = colors.primary,
  onChange,
  onCommit,
}: TouchSliderProps) {
  const trackWidthRef = useRef(0);
  const [draggingRatio, setDraggingRatio] = useState<number | null>(null);
  const draggingRatioRef = useRef<number | null>(null);

  const clampRatio = (locationX: number): number => {
    const width = trackWidthRef.current;
    if (width <= 0) return 0;
    return Math.max(0, Math.min(1, locationX / width));
  };

  const handleLayout = (event: LayoutChangeEvent) => {
    trackWidthRef.current = event.nativeEvent.layout.width;
  };

  const displayRatio = Math.max(
    0,
    Math.min(1, draggingRatio !== null ? draggingRatio : value)
  );

  return (
    <View
      onLayout={handleLayout}
      onStartShouldSetResponder={() => !disabled}
      onMoveShouldSetResponder={() => !disabled}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(event) => {
        if (disabled) return;
        const ratio = clampRatio(event.nativeEvent.locationX);
        draggingRatioRef.current = ratio;
        setDraggingRatio(ratio);
        onChange?.(ratio);
      }}
      onResponderMove={(event) => {
        if (disabled) return;
        const ratio = clampRatio(event.nativeEvent.locationX);
        draggingRatioRef.current = ratio;
        setDraggingRatio(ratio);
        onChange?.(ratio);
      }}
      onResponderRelease={() => {
        const committed = draggingRatioRef.current;
        draggingRatioRef.current = null;
        if (!disabled && committed !== null) {
          onCommit(committed);
        }
        setDraggingRatio(null);
      }}
      onResponderTerminate={() => {
        draggingRatioRef.current = null;
        setDraggingRatio(null);
      }}
      style={[styles.sliderTouchArea, disabled && styles.disabledOpacity]}
    >
      <View style={styles.sliderTrack} pointerEvents="none">
        <View
          style={[
            styles.sliderFill,
            {
              width: `${displayRatio * 100}%`,
              backgroundColor: accentColor,
            },
          ]}
        />
        {marker !== undefined ? (
          <View
            style={[
              styles.sliderMarker,
              { left: `${Math.max(0, Math.min(1, marker)) * 100}%` },
            ]}
          />
        ) : null}
        <View
          style={[
            styles.sliderThumb,
            {
              left: `${displayRatio * 100}%`,
              borderColor: accentColor,
            },
          ]}
        />
      </View>
    </View>
  );
}

interface TrackPickerModalProps {
  visible: boolean;
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  options: TrackPickerOption[];
  countLabel: string;
  emptyMessage: string;
  onSelect: (option: TrackPickerOption) => void;
  onClose: () => void;
}

function TrackPickerModal({
  visible,
  title,
  icon,
  options,
  countLabel,
  emptyMessage,
  onSelect,
  onClose,
}: TrackPickerModalProps) {
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!visible) {
      setSearchQuery('');
    }
  }, [visible]);

  const showSearch = options.length >= 6;
  const filteredOptions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return options;
    return options.filter(
      (option) =>
        option.label.toLowerCase().includes(query) ||
        (option.subtitle?.toLowerCase().includes(query) ?? false)
    );
  }, [options, searchQuery]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.trackModalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.trackModalCard}>
          <View style={styles.trackModalHeader}>
            <View style={styles.trackModalTitleWrap}>
              <Ionicons name={icon} size={20} color={colors.primary} />
              <View style={styles.flexOne}>
                <Text style={styles.trackModalTitle} numberOfLines={1}>
                  {title}
                </Text>
                <Text style={styles.trackModalSubtitle} numberOfLines={1}>
                  {countLabel}
                </Text>
              </View>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              style={({ pressed }) => [
                styles.trackModalCloseBtn,
                pressed && styles.pressed,
              ]}
              accessibilityLabel="Cerrar selector"
            >
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </Pressable>
          </View>

          {showSearch ? (
            <View style={styles.trackModalSearchBox}>
              <Ionicons
                name="search-outline"
                size={16}
                color={colors.textMuted}
              />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Buscar idioma o pista..."
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.trackModalSearchInput}
              />
              {searchQuery.length > 0 ? (
                <Pressable
                  onPress={() => setSearchQuery('')}
                  hitSlop={8}
                  accessibilityLabel="Limpiar búsqueda"
                >
                  <Ionicons
                    name="close-circle"
                    size={16}
                    color={colors.textMuted}
                  />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          <FlatList
            data={filteredOptions}
            keyExtractor={(item) => item.key}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator
            style={styles.trackModalFlatList}
            contentContainerStyle={styles.trackModalListContent}
            ListEmptyComponent={
              <View style={styles.trackModalEmpty}>
                <Text style={styles.trackModalEmptyText}>
                  {searchQuery.trim()
                    ? 'No hay pistas que coincidan con tu búsqueda.'
                    : emptyMessage}
                </Text>
              </View>
            }
            renderItem={({ item }) => (
              <Pressable
                onPress={() => onSelect(item)}
                style={({ pressed }) => [
                  styles.trackOptionRow,
                  item.selected && styles.trackOptionRowActive,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.trackOptionTextWrap}>
                  <Text
                    style={[
                      styles.trackOptionLabel,
                      item.selected && styles.trackOptionLabelActive,
                    ]}
                    numberOfLines={2}
                  >
                    {item.label}
                  </Text>
                  {item.subtitle ? (
                    <Text style={styles.trackOptionSubtitle} numberOfLines={1}>
                      {item.subtitle}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.trackOptionRight}>
                  {item.badge ? (
                    <View style={styles.trackOptionBadge}>
                      <Text style={styles.trackOptionBadgeText}>
                        {item.badge}
                      </Text>
                    </View>
                  ) : null}
                  {item.selected ? (
                    <Ionicons
                      name="checkmark-circle"
                      size={20}
                      color={colors.primary}
                    />
                  ) : null}
                </View>
              </Pressable>
            )}
          />
        </View>
      </View>
    </Modal>
  );
}

export default function RemoteScreen() {
  const { user } = useAuth();
  const router = useRouter();

  const [config, setConfig] = useState<VlcConnectionConfig | null>(null);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  // Settings form state
  const [hostInput, setHostInput] = useState('');
  const [portInput, setPortInput] = useState(String(DEFAULT_VLC_PORT));
  const [tokenInput, setTokenInput] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [autoSwitchToTv, setAutoSwitchToTv] = useState(false);
  const [lockScreenControls, setLockScreenControls] = useState(true);
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  // Active sub-tab
  const [activeSection, setActiveSection] = useState<RemoteSection>('controls');
  const [isFocused, setIsFocused] = useState(false);

  // Live VLC state
  const [status, setStatus] = useState<VlcPlaybackStatus | null>(null);
  const [connectionOnline, setConnectionOnline] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [scrubPosition, setScrubPosition] = useState<number | null>(null);
  const [volumeDraft, setVolumeDraft] = useState<number | null>(null);
  const [isSendingCommand, setIsSendingCommand] = useState(false);
  const [shutdownScheduled, setShutdownScheduled] = useState(false);

  // Library PC state
  const [libraryItems, setLibraryItems] = useState<MatchedMovieMedia[]>([]);
  const [librarySearch, setLibrarySearch] = useState('');
  const [isLoadingLibrary, setIsLoadingLibrary] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [playingItemKey, setPlayingItemKey] = useState<string | null>(null);
  const hasAttemptedLibraryLoadRef = useRef(false);

  // Active playing media external subtitles state
  const [activeMatchedMedia, setActiveMatchedMedia] =
    useState<MatchedMovieMedia | null>(null);
  const [playingFileSubtitles, setPlayingFileSubtitles] = useState<{
    filename: string;
    subtitleFiles: string[];
  } | null>(null);
  const [loadedExternalSubPath, setLoadedExternalSubPath] = useState<
    string | null
  >(null);

  // Folder browser state
  const [directoryListing, setDirectoryListing] =
    useState<LocalDirectoryListing | null>(null);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [filesError, setFilesError] = useState<string | null>(null);
  const hasAttemptedFilesLoadRef = useRef(false);

  // qBittorrent PC downloads state
  const [torrentsResponse, setTorrentsResponse] =
    useState<TorrentsStatusResponse | null>(null);
  const [isLoadingTorrents, setIsLoadingTorrents] = useState(false);
  const [torrentsError, setTorrentsError] = useState<string | null>(null);
  const isPollingTorrentsRef = useRef(false);
  const hasLoadedTorrentsRef = useRef(false);

  // UI feedback, track picker & confirm modal
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);
  const [activeTrackModal, setActiveTrackModal] =
    useState<TrackPickerKind | null>(null);
  const [confirmModal, setConfirmModal] = useState<ConfirmState | null>(null);
  const [isConfirmLoading, setIsConfirmLoading] = useState(false);

  // Auto-suggestion to mark movie as watched
  const [watchSuggestion, setWatchSuggestion] =
    useState<WatchSuggestion | null>(null);
  const [suggestionRating, setSuggestionRating] = useState<number | null>(null);
  const [isMarkingWatched, setIsMarkingWatched] = useState(false);

  const isPollingRef = useRef(false);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playbackTrackRef = useRef<TrackedPlayback | null>(null);
  const dismissedSuggestionKeysRef = useRef<Set<string>>(new Set());

  const showBanner = useCallback(
    (type: FeedbackBanner['type'], message: string) => {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
      setFeedback({ type, message });
      feedbackTimerRef.current = setTimeout(() => {
        setFeedback(null);
      }, 4000);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  // Load saved connection config and preferences on mount
  useEffect(() => {
    let mounted = true;
    void (async () => {
      const [saved, prefs] = await Promise.all([
        getVlcConfig(),
        getVlcPreferences(),
      ]);
      if (!mounted) return;
      setAutoSwitchToTv(prefs.autoSwitchToTv);
      setLockScreenControls(prefs.lockScreenControls);
      if (saved) {
        setConfig(saved);
        setHostInput(saved.host);
        setPortInput(String(saved.port));
        setTokenInput(saved.token);
        setShowSettings(!isVlcConfigReady(saved));
      } else {
        setShowSettings(true);
      }
      setConfigLoaded(true);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Track screen focus for polling
  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      return () => {
        setIsFocused(false);
      };
    }, [])
  );

  const pollStatus = useCallback(async (activeConfig: VlcConnectionConfig) => {
    if (isPollingRef.current) return;
    isPollingRef.current = true;
    try {
      const nextStatus = await getStatus(activeConfig);
      setStatus(nextStatus);
      setConnectionOnline(true);
      setConnectionError(null);
    } catch (err) {
      setConnectionOnline(false);
      setConnectionError(
        err instanceof Error
          ? err.message
          : 'Sin conexión con el agente PC.'
      );
    } finally {
      isPollingRef.current = false;
    }
  }, []);

  // Poll every 1s while screen is focused and configured
  useEffect(() => {
    if (!isFocused || !isVlcConfigReady(config) || showSettings) {
      return;
    }

    void pollStatus(config);
    const interval = setInterval(() => {
      void pollStatus(config);
    }, POLL_INTERVAL_MS);

    return () => {
      clearInterval(interval);
    };
  }, [config, isFocused, pollStatus, showSettings]);

  // Reset selected quick rating when suggestion changes
  useEffect(() => {
    setSuggestionRating(null);
  }, [watchSuggestion?.sessionKey]);

  // Monitor VLC playback progress to suggest marking movie as watched
  useEffect(() => {
    if (!status) return;

    const matchedTmdbId =
      typeof status.matchedTmdbId === 'number' &&
      Number.isFinite(status.matchedTmdbId)
        ? status.matchedTmdbId
        : null;
    const position = Number.isFinite(status.position) ? status.position : 0;

    if (status.state === 'playing' || status.state === 'paused') {
      if (matchedTmdbId === null) {
        return;
      }

      const title =
        status.title?.trim() || status.filename?.trim() || 'Película actual';
      const sessionKey = `${matchedTmdbId}:${status.filename ?? status.title ?? ''}`;
      const prev = playbackTrackRef.current;

      if (!prev || prev.sessionKey !== sessionKey) {
        playbackTrackRef.current = {
          sessionKey,
          tmdbId: matchedTmdbId,
          title,
          maxPosition: position,
          lastState: status.state,
        };
      } else {
        prev.maxPosition = Math.max(prev.maxPosition, position);
        prev.lastState = status.state;
        prev.title = title;
      }

      if (
        position >= WATCH_SUGGESTION_ACTIVE_THRESHOLD &&
        !dismissedSuggestionKeysRef.current.has(sessionKey)
      ) {
        setWatchSuggestion((current) =>
          current?.sessionKey === sessionKey
            ? current
            : { sessionKey, tmdbId: matchedTmdbId, title }
        );
      }
      return;
    }

    // status.state === 'stopped'
    const prev = playbackTrackRef.current;
    if (
      prev &&
      (prev.lastState === 'playing' || prev.lastState === 'paused') &&
      prev.maxPosition >= WATCH_SUGGESTION_STOPPED_THRESHOLD &&
      !dismissedSuggestionKeysRef.current.has(prev.sessionKey)
    ) {
      const { sessionKey, tmdbId, title } = prev;
      setWatchSuggestion((current) =>
        current?.sessionKey === sessionKey
          ? current
          : { sessionKey, tmdbId, title }
      );
    }

    if (prev) {
      prev.lastState = 'stopped';
    }
  }, [status]);

  const handleDismissWatchSuggestion = useCallback(() => {
    if (watchSuggestion) {
      dismissedSuggestionKeysRef.current.add(watchSuggestion.sessionKey);
    }
    setWatchSuggestion(null);
  }, [watchSuggestion]);

  const handleOpenSuggestedMovie = useCallback(() => {
    if (!watchSuggestion) return;
    dismissedSuggestionKeysRef.current.add(watchSuggestion.sessionKey);
    const targetTmdbId = watchSuggestion.tmdbId;
    setWatchSuggestion(null);
    router.push(`/movie/${targetTmdbId}`);
  }, [router, watchSuggestion]);

  const handleMarkSuggestedWatched = useCallback(async () => {
    if (!watchSuggestion || isMarkingWatched) return;
    if (!user) {
      showBanner('error', 'Inicia sesión para actualizar tu biblioteca.');
      return;
    }

    setIsMarkingWatched(true);
    try {
      const { data: existing, error: fetchError } = await supabase
        .from('user_movies')
        .select('id, tmdb_id, status, rating, rewatch_count, watched_at, notes')
        .eq('user_id', user.id)
        .eq('tmdb_id', watchSuggestion.tmdbId)
        .maybeSingle();

      if (fetchError) {
        throw new Error(fetchError.message);
      }

      if (!existing) {
        showBanner(
          'info',
          'Esta película no está en tu biblioteca. Ábrela en la ficha para añadirla.'
        );
        router.push(`/movie/${watchSuggestion.tmdbId}`);
        return;
      }

      const nowIso = new Date().toISOString();
      const isRewatch = existing.status === 'watched';
      const nextRating =
        suggestionRating !== null ? suggestionRating : existing.rating;
      const nextRewatchCount = isRewatch
        ? (existing.rewatch_count ?? 0) + 1
        : (existing.rewatch_count ?? 0);
      const nextWatchedAt = isRewatch
        ? nowIso
        : (existing.watched_at ?? nowIso);

      const { error: updateError } = await supabase
        .from('user_movies')
        .update({
          status: 'watched',
          rating: nextRating,
          watched_at: nextWatchedAt,
          rewatch_count: nextRewatchCount,
        })
        .eq('id', existing.id)
        .eq('user_id', user.id);

      if (updateError) {
        throw new Error(updateError.message);
      }

      const { error: historyError } = await supabase
        .from('watch_history')
        .insert({
          user_id: user.id,
          user_movie_id: existing.id,
          tmdb_id: existing.tmdb_id,
          event_type: isRewatch ? 'rewatched' : 'watched',
          rating_at_time: nextRating,
          notes: existing.notes ?? null,
          watched_at: nowIso,
        });

      if (historyError) {
        throw new Error(historyError.message);
      }

      dismissedSuggestionKeysRef.current.add(watchSuggestion.sessionKey);
      const ratingSuffix =
        suggestionRating !== null ? ` (${suggestionRating.toFixed(1)} ★)` : '';
      showBanner(
        'success',
        isRewatch
          ? `Revisionado registrado para "${watchSuggestion.title}"${ratingSuffix}`
          : `"${watchSuggestion.title}" marcada como vista${ratingSuffix}`
      );
      setWatchSuggestion(null);
    } catch (err) {
      showBanner(
        'error',
        err instanceof Error
          ? err.message
          : 'No se pudo marcar la película como vista.'
      );
    } finally {
      setIsMarkingWatched(false);
    }
  }, [
    isMarkingWatched,
    router,
    showBanner,
    suggestionRating,
    user,
    watchSuggestion,
  ]);

  const loadLibrary = useCallback(
    async (refresh = false) => {
      if (!isVlcConfigReady(config)) return;
      hasAttemptedLibraryLoadRef.current = true;
      setIsLoadingLibrary(true);
      setLibraryError(null);
      try {
        const items = await getLibrary(config, { refresh });
        setLibraryItems(items);
      } catch (err) {
        setLibraryError(
          err instanceof Error
            ? err.message
            : 'No se pudo cargar la biblioteca del PC.'
        );
      } finally {
        setIsLoadingLibrary(false);
      }
    },
    [config]
  );

  const loadDirectory = useCallback(
    async (dir?: string) => {
      if (!isVlcConfigReady(config)) return;
      hasAttemptedFilesLoadRef.current = true;
      setIsLoadingFiles(true);
      setFilesError(null);
      try {
        const listing = await listFiles(config, dir);
        setDirectoryListing(listing);
      } catch (err) {
        setFilesError(
          err instanceof Error
            ? err.message
            : 'No se pudo explorar la carpeta en el PC.'
        );
      } finally {
        setIsLoadingFiles(false);
      }
    },
    [config]
  );

  const loadTorrents = useCallback(
    async (silent = false) => {
      if (!isVlcConfigReady(config)) return;
      if (isPollingTorrentsRef.current) return;
      isPollingTorrentsRef.current = true;
      if (!silent) {
        setIsLoadingTorrents(true);
      }
      setTorrentsError(null);
      try {
        const next = await getTorrents(config);
        setTorrentsResponse(next);
        hasLoadedTorrentsRef.current = true;
      } catch (err) {
        setTorrentsError(
          err instanceof Error
            ? err.message
            : 'No se pudo consultar el estado de qBittorrent en el PC.'
        );
      } finally {
        isPollingTorrentsRef.current = false;
        if (!silent) {
          setIsLoadingTorrents(false);
        }
      }
    },
    [config]
  );

  // Lazy-load Library or Files once when entering the section (manual refresh/retry thereafter)
  useEffect(() => {
    if (!isVlcConfigReady(config) || showSettings) return;
    if (activeSection === 'library' && !hasAttemptedLibraryLoadRef.current) {
      hasAttemptedLibraryLoadRef.current = true;
      void loadLibrary(false);
    }
    if (activeSection === 'files' && !hasAttemptedFilesLoadRef.current) {
      hasAttemptedFilesLoadRef.current = true;
      void loadDirectory();
    }
  }, [activeSection, config, loadDirectory, loadLibrary, showSettings]);

  // Reset loaded external subtitle marker when active playback file changes
  const activeFilename = status?.vlcRunning ? (status.filename ?? null) : null;
  useEffect(() => {
    setLoadedExternalSubPath(null);
  }, [activeFilename]);

  // Resolve matched media metadata (including external subtitleFiles) for the currently playing movie
  const activeMatchedTmdbId =
    status?.vlcRunning &&
    typeof status.matchedTmdbId === 'number' &&
    Number.isFinite(status.matchedTmdbId)
      ? status.matchedTmdbId
      : null;

  useEffect(() => {
    if (!isVlcConfigReady(config) || showSettings || activeMatchedTmdbId === null) {
      setActiveMatchedMedia(null);
      return;
    }

    const fromLibrary = libraryItems.find(
      (item) => item.tmdbId === activeMatchedTmdbId
    );
    if (fromLibrary) {
      setActiveMatchedMedia(fromLibrary);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const match = await getLibraryMatch(config, activeMatchedTmdbId);
        if (!cancelled) {
          setActiveMatchedMedia(match);
        }
      } catch {
        // Non-blocking: subtitle modal still works with embedded VLC tracks
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeMatchedTmdbId, config, libraryItems, showSettings]);

  // Poll qBittorrent downloads every 3s while on Descargas PC tab
  useEffect(() => {
    if (
      !isFocused ||
      activeSection !== 'downloads' ||
      !isVlcConfigReady(config) ||
      showSettings
    ) {
      return;
    }

    void loadTorrents(hasLoadedTorrentsRef.current);
    const interval = setInterval(() => {
      void loadTorrents(true);
    }, TORRENTS_POLL_INTERVAL_MS);

    return () => {
      clearInterval(interval);
    };
  }, [activeSection, config, isFocused, loadTorrents, showSettings]);

  const handleToggleAutoSwitchToTv = useCallback(async (nextValue: boolean) => {
    setAutoSwitchToTv(nextValue);
    try {
      await saveVlcPreferences({ autoSwitchToTv: nextValue });
    } catch {
      // Keep UI responsive even if AsyncStorage write fails
    }
  }, []);

  const handleToggleLockScreenControls = useCallback(
    async (nextValue: boolean) => {
      setLockScreenControls(nextValue);
      try {
        await saveVlcPreferences({ lockScreenControls: nextValue });
      } catch {
        // Keep UI responsive even if AsyncStorage write fails
      }

      if (!nextValue) {
        clearLockScreenRemote();
        return;
      }

      if (Platform.OS === 'android') {
        const granted = await ensureLockScreenNotificationPermission(true);
        if (!granted) {
          showBanner(
            'info',
            'Permite notificaciones en Android para ver los controles en la pantalla de bloqueo.'
          );
        }
      }
    },
    [showBanner]
  );

  const handleSaveAndTest = useCallback(async () => {
    const cleanHost = normalizeHost(hostInput);
    const cleanPort = normalizePort(portInput);
    const cleanToken = tokenInput.trim();

    if (!cleanHost) {
      setSettingsError('Ingresa la IP local del PC (ej. 192.168.1.42).');
      return;
    }
    if (!cleanToken) {
      setSettingsError('Ingresa el token configurado en el agente PC (REMOTE_TOKEN).');
      return;
    }

    const candidate: VlcConnectionConfig = {
      host: cleanHost,
      port: cleanPort,
      token: cleanToken,
    };

    setSettingsError(null);
    setIsTestingConnection(true);
    try {
      const health = await checkHealth(candidate);
      if (!health.ok) {
        throw new Error('El agente PC respondió de forma inesperada en /health.');
      }
      const nextStatus = await getStatus(candidate);
      const saved = await saveVlcConfig(candidate);
      setConfig(saved);
      setHostInput(saved.host);
      setPortInput(String(saved.port));
      setTokenInput(saved.token);
      setStatus(nextStatus);
      setConnectionOnline(true);
      setConnectionError(null);
      setShowSettings(false);
      setLibraryItems([]);
      setLibraryError(null);
      hasAttemptedLibraryLoadRef.current = false;
      setDirectoryListing(null);
      setFilesError(null);
      hasAttemptedFilesLoadRef.current = false;
      setActiveMatchedMedia(null);
      setPlayingFileSubtitles(null);
      setLoadedExternalSubPath(null);
      setTorrentsResponse(null);
      setTorrentsError(null);
      hasLoadedTorrentsRef.current = false;
      showBanner('success', `Conectado a ${saved.host}:${saved.port}`);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'No se pudo conectar con el agente PC.';
      setSettingsError(message);
      setConnectionOnline(false);
    } finally {
      setIsTestingConnection(false);
    }
  }, [hostInput, portInput, showBanner, tokenInput]);

  const runCommand = useCallback(
    async (command: VlcCommandRequest, successMessage?: string) => {
      if (!isVlcConfigReady(config)) return;
      setIsSendingCommand(true);
      try {
        const nextStatus = await sendCommand(config, command);
        setStatus(nextStatus);
        if (command.action === 'stop' || command.action === 'close_vlc') {
          clearLockScreenRemote();
        }
        if (command.action === 'close_vlc') {
          setActiveTrackModal(null);
          setScrubPosition(null);
          setVolumeDraft(null);
        }
        setConnectionOnline(true);
        setConnectionError(null);
        if (successMessage) {
          showBanner('success', successMessage);
        }
      } catch (err) {
        showBanner(
          'error',
          err instanceof Error ? err.message : 'No se pudo enviar el comando a VLC.'
        );
      } finally {
        setIsSendingCommand(false);
      }
    },
    [config, showBanner]
  );

  const handlePlayMatchedMovie = useCallback(
    async (item: MatchedMovieMedia) => {
      if (!isVlcConfigReady(config)) return;
      const key = `tmdb-${item.tmdbId}`;
      setPlayingItemKey(key);
      try {
        const res = await playTmdbMovie(config, item.tmdbId, true);
        setStatus(res.status);
        setActiveMatchedMedia(item);
        setPlayingFileSubtitles({
          filename: item.file.name,
          subtitleFiles: item.file.subtitleFiles ?? [],
        });
        setLoadedExternalSubPath(null);
        setConnectionOnline(true);
        setConnectionError(null);
        setActiveSection('controls');
        if (res.status.vlcRunning) {
          showBanner('success', `Reproduciendo "${item.title}" en VLC`);
        } else {
          showBanner(
            'error',
            'VLC no respondió al intentar abrir la película. Verifica VLC_PATH y VLC_HTTP_PORT.'
          );
        }
      } catch (err) {
        showBanner(
          'error',
          err instanceof Error
            ? err.message
            : 'No se pudo abrir la película en VLC.'
        );
      } finally {
        setPlayingItemKey(null);
      }
    },
    [config, showBanner]
  );

  const handlePlayLocalFile = useCallback(
    async (file: LocalMediaFile) => {
      if (!isVlcConfigReady(config)) return;
      setPlayingItemKey(file.path);
      try {
        const res = await playFile(config, file.path, true);
        setStatus(res.status);
        setPlayingFileSubtitles({
          filename: file.name,
          subtitleFiles: file.subtitleFiles ?? [],
        });
        setLoadedExternalSubPath(null);
        setConnectionOnline(true);
        setConnectionError(null);
        setActiveSection('controls');
        if (res.status.vlcRunning) {
          showBanner('success', `Reproduciendo "${file.name}" en VLC`);
        } else {
          showBanner(
            'error',
            'VLC no respondió al intentar abrir el archivo. Verifica VLC_PATH y VLC_HTTP_PORT.'
          );
        }
      } catch (err) {
        showBanner(
          'error',
          err instanceof Error
            ? err.message
            : 'No se pudo reproducir el archivo en VLC.'
        );
      } finally {
        setPlayingItemKey(null);
      }
    },
    [config, showBanner]
  );

  const handleLoadExternalSubtitle = useCallback(
    async (subFile: LocalMediaFile) => {
      if (!isVlcConfigReady(config)) return;
      if (!status?.vlcRunning) {
        showBanner(
          'info',
          'Primero inicia la reproducción de un vídeo en VLC para cargar subtítulos.'
        );
        return;
      }
      setLoadedExternalSubPath(subFile.path);
      await runCommand(
        { action: 'add_subtitle', path: subFile.path },
        `Subtítulo cargado: ${subFile.name}`
      );
    },
    [config, runCommand, showBanner, status?.vlcRunning]
  );

  const handleSwitchDisplay = useCallback(
    async (mode: WindowsDisplayMode, label: string) => {
      if (!isVlcConfigReady(config)) return;
      setIsSendingCommand(true);
      try {
        const result = await setDisplayMode(config, mode);
        if (result.vlcClosed) {
          void pollStatus(config);
        }
        showBanner('success', `Pantalla cambiada a: ${label}`);
      } catch (err) {
        showBanner(
          'error',
          err instanceof Error
            ? err.message
            : 'No se pudo cambiar el modo de pantalla.'
        );
      } finally {
        setIsSendingCommand(false);
      }
    },
    [config, pollStatus, showBanner]
  );

  const requestPowerConfirmation = useCallback(
    (action: WindowsPowerAction) => {
      if (!isVlcConfigReady(config)) return;

      if (action === 'abort_shutdown') {
        setConfirmModal({
          title: 'Cancelar apagado',
          message: '¿Deseas cancelar el apagado programado del PC?',
          confirmText: 'Cancelar apagado',
          destructive: false,
          onConfirm: async () => {
            await sendPowerAction(config, 'abort_shutdown');
            setShutdownScheduled(false);
            showBanner('success', 'Apagado cancelado.');
          },
        });
        return;
      }

      if (action === 'suspend') {
        setConfirmModal({
          title: 'Suspender PC',
          message:
            'El PC entrará en modo suspensión y perderás la conexión remota hasta volver a encenderlo. ¿Continuar?',
          confirmText: 'Suspender',
          destructive: true,
          onConfirm: async () => {
            await sendPowerAction(config, 'suspend');
            showBanner('info', 'Solicitud de suspensión enviada al PC.');
          },
        });
        return;
      }

      setConfirmModal({
        title: 'Apagar PC',
        message:
          'El PC se apagará en 15 segundos. Asegúrate de no tener trabajo sin guardar. ¿Continuar?',
        confirmText: 'Apagar PC',
        destructive: true,
        onConfirm: async () => {
          await sendPowerAction(config, 'shutdown', 15);
          setShutdownScheduled(true);
          showBanner('info', 'Apagado programado en 15 segundos.');
        },
      });
    },
    [config, showBanner]
  );

  const handleConfirmModalAccept = useCallback(async () => {
    if (!confirmModal) return;
    setIsConfirmLoading(true);
    try {
      await confirmModal.onConfirm();
      setConfirmModal(null);
    } catch (err) {
      setConfirmModal(null);
      showBanner(
        'error',
        err instanceof Error
          ? err.message
          : 'No se pudo ejecutar la acción en el PC.'
      );
    } finally {
      setIsConfirmLoading(false);
    }
  }, [confirmModal, showBanner]);

  const handleSelectTrackOption = useCallback(
    (option: TrackPickerOption) => {
      const kind = activeTrackModal;
      setActiveTrackModal(null);
      if (!kind) return;
      if (option.kind === 'external_subtitle' && option.path) {
        setLoadedExternalSubPath(option.path);
        void runCommand(
          { action: 'add_subtitle', path: option.path },
          `Subtítulo cargado: ${option.label}`
        );
        return;
      }
      if (option.id === undefined) return;
      if (kind === 'audio') {
        void runCommand({ action: 'set_audio_track', trackId: option.id });
      } else {
        setLoadedExternalSubPath(null);
        void runCommand({ action: 'set_subtitle_track', trackId: option.id });
      }
    },
    [activeTrackModal, runCommand]
  );

  const filteredLibrary = useMemo(() => {
    const query = librarySearch.trim().toLowerCase();
    if (!query) return libraryItems;
    return libraryItems.filter(
      (item) =>
        item.title.toLowerCase().includes(query) ||
        (item.originalTitle?.toLowerCase().includes(query) ?? false) ||
        item.file.name.toLowerCase().includes(query)
    );
  }, [libraryItems, librarySearch]);

  const vlcActive = Boolean(status?.vlcRunning);

  const externalSubtitleFiles = useMemo(() => {
    if (!vlcActive) return [];
    const candidates: string[] = [];
    const seen = new Set<string>();

    const addPaths = (paths?: string[]) => {
      if (!paths) return;
      for (const p of paths) {
        const trimmed = p.trim();
        if (!trimmed) continue;
        const key = trimmed.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          candidates.push(trimmed);
        }
      }
    };

    const lowerActiveFilename = activeFilename?.toLowerCase() ?? null;

    if (
      activeMatchedMedia &&
      activeMatchedTmdbId !== null &&
      activeMatchedMedia.tmdbId === activeMatchedTmdbId
    ) {
      addPaths(activeMatchedMedia.file.subtitleFiles);
    }

    const matchedInLibrary = libraryItems.find(
      (item) =>
        (activeMatchedTmdbId !== null && item.tmdbId === activeMatchedTmdbId) ||
        (lowerActiveFilename !== null &&
          item.file.name.toLowerCase() === lowerActiveFilename)
    );
    if (matchedInLibrary) {
      addPaths(matchedInLibrary.file.subtitleFiles);
    }

    if (
      playingFileSubtitles &&
      lowerActiveFilename !== null &&
      playingFileSubtitles.filename.toLowerCase() === lowerActiveFilename
    ) {
      addPaths(playingFileSubtitles.subtitleFiles);
    }

    return candidates;
  }, [
    activeFilename,
    activeMatchedMedia,
    activeMatchedTmdbId,
    libraryItems,
    playingFileSubtitles,
    vlcActive,
  ]);

  const activeLockScreenArtwork = useMemo(() => {
    if (!activeMatchedMedia?.posterPath) return null;
    return getTmdbImageUrl(activeMatchedMedia.posterPath, 'w342');
  }, [activeMatchedMedia?.posterPath]);

  const activeLockScreenTitle = activeMatchedMedia?.title ?? null;

  // Sync Android lock screen MediaSession & persistent media notification with live VLC status
  useEffect(() => {
    if (!configLoaded) return;
    void syncLockScreenRemote({
      enabled: lockScreenControls,
      status,
      config,
      artworkUrl: activeLockScreenArtwork,
      titleOverride: activeLockScreenTitle,
    });
  }, [
    activeLockScreenArtwork,
    activeLockScreenTitle,
    config,
    configLoaded,
    lockScreenControls,
    status,
  ]);

  // Reflect lock screen MediaSession actions in the Remote UI (with JS command fallback)
  useEffect(() => {
    return subscribeLockScreenActions((event) => {
      if (event.status) {
        setStatus(event.status);
        setConnectionOnline(true);
        setConnectionError(null);
        return;
      }

      if (!event.handledNatively) {
        const fallbackCommand = mapLockScreenActionToVlcCommand(event);
        if (fallbackCommand && isVlcConfigReady(config)) {
          void runCommand(fallbackCommand);
        }
      } else if (isVlcConfigReady(config)) {
        void pollStatus(config);
      }
    });
  }, [config, pollStatus, runCommand]);

  if (!configLoaded) {
    return (
      <View style={sharedStyles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const isPlaying = status?.state === 'playing';
  const currentPosition =
    scrubPosition !== null ? scrubPosition : (status?.position ?? 0);
  const durationSeconds = status?.durationSeconds ?? 0;
  const displayedTimeSeconds =
    scrubPosition !== null && durationSeconds > 0
      ? scrubPosition * durationSeconds
      : (status?.timeSeconds ?? 0);

  const effectiveVolume =
    volumeDraft !== null ? volumeDraft : (status?.volume ?? 100);
  const currentRate = status?.rate ?? 1.0;
  const audioDelay = status?.audioDelaySeconds ?? 0;
  const subtitleDelay = status?.subtitleDelaySeconds ?? 0;
  const audioTracks = status?.audioTracks ?? [];
  const subtitleTracks = status?.subtitleTracks ?? [];
  const selectedAudioTrack =
    audioTracks.find((track) => track.selected) ?? null;
  const selectedSubtitleTrack =
    subtitleTracks.find((track) => track.selected) ?? null;
  const hasSelectedSubtitle =
    selectedSubtitleTrack !== null || loadedExternalSubPath !== null;

  const subtitleCountLabel = formatSubtitleSummaryCount(
    subtitleTracks.length,
    externalSubtitleFiles.length
  );

  const trackModalOptions: TrackPickerOption[] =
    activeTrackModal === 'audio'
      ? audioTracks.map((track) => ({
          key: `audio-${track.id}`,
          kind: 'track',
          id: track.id,
          label: formatTrackLabel(track),
          selected: track.selected,
        }))
      : activeTrackModal === 'subtitle'
        ? [
            {
              key: 'sub-disable',
              kind: 'track',
              id: -1,
              label: 'Desactivar subtítulos',
              subtitle: 'Sin subtítulos en pantalla',
              selected: !hasSelectedSubtitle,
            },
            ...subtitleTracks.map((track) => ({
              key: `sub-track-${track.id}`,
              kind: 'track' as const,
              id: track.id,
              label: formatTrackLabel(track),
              subtitle:
                externalSubtitleFiles.length > 0 ? 'Pista en VLC' : undefined,
              selected: track.selected,
            })),
            ...externalSubtitleFiles.map((subPath) => ({
              key: `sub-ext-${subPath}`,
              kind: 'external_subtitle' as const,
              path: subPath,
              label: getFilenameFromPath(subPath),
              subtitle: 'Subtítulo externo · Toca para cargar en VLC',
              badge: getFileExtensionLabel(subPath),
              selected: loadedExternalSubPath === subPath,
            })),
          ]
        : [];

  const statusBadgeText = !isVlcConfigReady(config)
    ? 'Sin configurar'
    : !connectionOnline
      ? 'Desconectado'
      : !vlcActive
        ? 'PC conectado · VLC en espera'
        : isPlaying
          ? 'Reproduciendo'
          : status?.state === 'paused'
            ? 'En pausa'
            : 'Detenido';

  const statusDotColor = !connectionOnline
    ? colors.danger
    : vlcActive
      ? colors.success
      : colors.primary;

  return (
    <View style={sharedStyles.screen}>
      {/* Top connection bar */}
      <View style={styles.topBar}>
        <View style={styles.statusRow}>
          <View style={[styles.statusDot, { backgroundColor: statusDotColor }]} />
          <View style={styles.statusTextWrap}>
            <Text style={styles.statusLabel} numberOfLines={1}>
              {statusBadgeText}
            </Text>
            {isVlcConfigReady(config) ? (
              <Text style={styles.hostSubtitle} numberOfLines={1}>
                {config.host}:{config.port}
              </Text>
            ) : null}
          </View>
        </View>

        <Pressable
          onPress={() => {
            setSettingsError(null);
            setShowSettings((prev) => !prev);
          }}
          style={({ pressed }) => [
            styles.settingsToggleBtn,
            showSettings && styles.settingsToggleBtnActive,
            pressed && styles.pressed,
          ]}
          accessibilityLabel="Ajustes de conexión"
        >
          <Ionicons
            name={showSettings ? 'close-outline' : 'settings-outline'}
            size={18}
            color={showSettings ? colors.primaryText : colors.text}
          />
          <Text
            style={[
              styles.settingsToggleText,
              showSettings && styles.settingsToggleTextActive,
            ]}
          >
            {showSettings ? 'Cerrar' : 'Conexión'}
          </Text>
        </Pressable>
      </View>

      {/* Feedback Banner */}
      {feedback ? (
        <View
          style={[
            styles.banner,
            feedback.type === 'success'
              ? styles.bannerSuccess
              : feedback.type === 'error'
                ? styles.bannerError
                : styles.bannerInfo,
          ]}
        >
          <Ionicons
            name={
              feedback.type === 'success'
                ? 'checkmark-circle-outline'
                : feedback.type === 'error'
                  ? 'alert-circle-outline'
                  : 'information-circle-outline'
            }
            size={18}
            color={
              feedback.type === 'success'
                ? colors.successText
                : feedback.type === 'error'
                  ? colors.dangerText
                  : colors.primaryLight
            }
          />
          <Text style={styles.bannerText}>{feedback.message}</Text>
        </View>
      ) : null}

      {/* Connection settings panel */}
      {showSettings || !isVlcConfigReady(config) ? (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={sharedStyles.card}>
            <View style={styles.cardHeaderRow}>
              <Ionicons name="desktop-outline" size={20} color={colors.primary} />
              <Text style={styles.cardTitle}>Conexión con Agente PC</Text>
            </View>
            <Text style={styles.helperText}>
              Ejecuta <Text style={styles.codeInline}>tools/vlc-remote</Text> en tu
              PC con Windows en la misma red Wi-Fi e ingresa la IP local, puerto y
              token.
            </Text>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>IP del PC</Text>
              <TextInput
                value={hostInput}
                onChangeText={setHostInput}
                placeholder="Ej. 192.168.1.42"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="numbers-and-punctuation"
                style={styles.input}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Puerto</Text>
              <TextInput
                value={portInput}
                onChangeText={setPortInput}
                placeholder={String(DEFAULT_VLC_PORT)}
                placeholderTextColor={colors.textMuted}
                keyboardType="number-pad"
                style={styles.input}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Token (REMOTE_TOKEN)</Text>
              <View style={styles.tokenInputWrap}>
                <TextInput
                  value={tokenInput}
                  onChangeText={setTokenInput}
                  placeholder="Tu token secreto del agente PC"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  secureTextEntry={!showToken}
                  style={[styles.input, styles.tokenInput]}
                />
                <Pressable
                  onPress={() => setShowToken((prev) => !prev)}
                  style={styles.eyeButton}
                  accessibilityLabel={
                    showToken ? 'Ocultar token' : 'Mostrar token'
                  }
                >
                  <Ionicons
                    name={showToken ? 'eye-off-outline' : 'eye-outline'}
                    size={20}
                    color={colors.textSecondary}
                  />
                </Pressable>
              </View>
            </View>

            <View style={styles.preferenceRow}>
              <View style={styles.preferenceTextWrap}>
                <Text style={styles.preferenceTitle}>
                  Cambiar a Solo TV (HDMI) al reproducir
                </Text>
                <Text style={styles.preferenceSubtitle}>
                  Activa automáticamente la pantalla externa antes de abrir VLC.
                </Text>
              </View>
              <Switch
                value={autoSwitchToTv}
                onValueChange={(value) => void handleToggleAutoSwitchToTv(value)}
                trackColor={{
                  false: colors.surfaceElevated,
                  true: colors.primaryBorder,
                }}
                thumbColor={
                  autoSwitchToTv ? colors.primary : colors.textSecondary
                }
              />
            </View>

            <View style={styles.preferenceRow}>
              <View style={styles.preferenceTextWrap}>
                <Text style={styles.preferenceTitle}>
                  Controles en pantalla de bloqueo
                </Text>
                <Text style={styles.preferenceSubtitle}>
                  Muestra notificación multimedia en Android con Play/Pausa, -10s, +10s y Stop mientras VLC reproduce.
                </Text>
              </View>
              <Switch
                value={lockScreenControls}
                onValueChange={(value) =>
                  void handleToggleLockScreenControls(value)
                }
                trackColor={{
                  false: colors.surfaceElevated,
                  true: colors.primaryBorder,
                }}
                thumbColor={
                  lockScreenControls ? colors.primary : colors.textSecondary
                }
              />
            </View>

            {settingsError ? (
              <View style={styles.inlineErrorBox}>
                <Ionicons
                  name="alert-circle-outline"
                  size={16}
                  color={colors.dangerText}
                />
                <Text style={styles.inlineErrorText}>{settingsError}</Text>
              </View>
            ) : null}

            <View style={styles.settingsActions}>
              {isVlcConfigReady(config) ? (
                <Pressable
                  onPress={() => setShowSettings(false)}
                  disabled={isTestingConnection}
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.secondaryButtonText}>Cancelar</Text>
                </Pressable>
              ) : null}

              <Pressable
                onPress={() => void handleSaveAndTest()}
                disabled={isTestingConnection}
                style={({ pressed }) => [
                  styles.primaryButton,
                  styles.flexOne,
                  pressed && styles.pressed,
                ]}
              >
                {isTestingConnection ? (
                  <ActivityIndicator size="small" color={colors.primaryText} />
                ) : (
                  <>
                    <Ionicons
                      name="wifi-outline"
                      size={18}
                      color={colors.primaryText}
                    />
                    <Text style={styles.primaryButtonText}>
                      Guardar y probar conexión
                    </Text>
                  </>
                )}
              </Pressable>
            </View>
          </View>
        </ScrollView>
      ) : (
        <>
          {/* Segmented Tabs: Mando | Biblioteca | Carpetas | Descargas */}
          <View style={styles.segmentedBar}>
            {(
              [
                { key: 'controls', label: 'Mando', icon: 'game-controller-outline' },
                { key: 'library', label: 'Biblioteca', icon: 'film-outline' },
                { key: 'files', label: 'Carpetas', icon: 'folder-outline' },
                { key: 'downloads', label: 'Descargas', icon: 'download-outline' },
              ] as const
            ).map((tab) => {
              const active = activeSection === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  onPress={() => setActiveSection(tab.key)}
                  style={({ pressed }) => [
                    styles.segmentButton,
                    active && styles.segmentButtonActive,
                    pressed && styles.pressed,
                  ]}
                >
                  <Ionicons
                    name={tab.icon}
                    size={15}
                    color={active ? colors.primaryText : colors.textSecondary}
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.segmentText,
                      active && styles.segmentTextActive,
                    ]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* SECTION 1: MANDO EN VIVO */}
          {activeSection === 'controls' ? (
            <ScrollView
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
            >
              {connectionError && !connectionOnline ? (
                <View style={styles.offlineCard}>
                  <Ionicons
                    name="cloud-offline-outline"
                    size={22}
                    color={colors.dangerText}
                  />
                  <View style={styles.flexOne}>
                    <Text style={styles.offlineTitle}>Sin conexión con el PC</Text>
                    <Text style={styles.offlineMessage}>{connectionError}</Text>
                  </View>
                  <Pressable
                    onPress={() => {
                      if (isVlcConfigReady(config)) {
                        void pollStatus(config);
                      }
                    }}
                    style={({ pressed }) => [
                      styles.retryChip,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.retryChipText}>Reintentar</Text>
                  </Pressable>
                </View>
              ) : null}

              {/* Auto-suggestion: Mark movie as watched & rate */}
              {watchSuggestion ? (
                <View style={styles.watchSuggestionCard}>
                  <View style={styles.watchSuggestionHeader}>
                    <View style={styles.watchSuggestionTitleRow}>
                      <Ionicons
                        name="checkmark-done-circle-outline"
                        size={20}
                        color={colors.primaryLight}
                      />
                      <Text style={styles.watchSuggestionTitle}>
                        ¿Terminaste de verla? Marcar como vista y puntuar
                      </Text>
                    </View>
                    <Pressable
                      onPress={handleDismissWatchSuggestion}
                      hitSlop={8}
                      style={({ pressed }) => [
                        styles.watchSuggestionCloseBtn,
                        pressed && styles.pressed,
                      ]}
                      accessibilityLabel="Descartar sugerencia"
                    >
                      <Ionicons
                        name="close"
                        size={18}
                        color={colors.textSecondary}
                      />
                    </Pressable>
                  </View>

                  <Text style={styles.watchSuggestionMovie} numberOfLines={2}>
                    {watchSuggestion.title}
                  </Text>

                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.watchSuggestionRatingRow}
                  >
                    {RATING_STEPS.map((step) => {
                      const active = suggestionRating === step;
                      return (
                        <Pressable
                          key={step}
                          onPress={() =>
                            setSuggestionRating((prev) =>
                              prev === step ? null : step
                            )
                          }
                          disabled={isMarkingWatched}
                          style={({ pressed }) => [
                            styles.watchSuggestionRatingChip,
                            active && styles.watchSuggestionRatingChipActive,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Text
                            style={[
                              styles.watchSuggestionRatingText,
                              active && styles.watchSuggestionRatingTextActive,
                            ]}
                          >
                            {step % 1 === 0 ? `${step}.0` : String(step)} ★
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  <View style={styles.watchSuggestionActions}>
                    <Pressable
                      onPress={() => void handleMarkSuggestedWatched()}
                      disabled={isMarkingWatched}
                      style={({ pressed }) => [
                        styles.watchSuggestionPrimaryBtn,
                        pressed && styles.pressed,
                      ]}
                    >
                      {isMarkingWatched ? (
                        <ActivityIndicator
                          size="small"
                          color={colors.primaryText}
                        />
                      ) : (
                        <>
                          <Ionicons
                            name="checkmark-outline"
                            size={16}
                            color={colors.primaryText}
                          />
                          <Text style={styles.watchSuggestionPrimaryText}>
                            Marcar vista
                          </Text>
                        </>
                      )}
                    </Pressable>

                    <Pressable
                      onPress={handleOpenSuggestedMovie}
                      disabled={isMarkingWatched}
                      style={({ pressed }) => [
                        styles.watchSuggestionSecondaryBtn,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={styles.watchSuggestionSecondaryText}>
                        Ir a ficha / Puntuar
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}

              {/* Now Playing & Transport Card */}
              <View style={sharedStyles.card}>
                <View style={styles.nowPlayingHeader}>
                  <View style={styles.flexOne}>
                    <Text style={styles.nowPlayingEyebrow}>
                      {vlcActive ? 'EN REPRODUCCIÓN' : 'VLC EN ESPERA'}
                    </Text>
                    <Text style={styles.nowPlayingTitle} numberOfLines={2}>
                      {status?.title ||
                        status?.filename ||
                        'Elige una película en Biblioteca PC o Carpetas'}
                    </Text>
                    {status?.filename &&
                    status.title &&
                    status.filename !== status.title ? (
                      <Text style={styles.nowPlayingFilename} numberOfLines={1}>
                        {status.filename}
                      </Text>
                    ) : null}
                  </View>
                  {isSendingCommand ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : null}
                </View>

                {/* Interactive Progress Bar */}
                <View style={styles.progressSection}>
                  <TouchSlider
                    value={currentPosition}
                    disabled={!vlcActive || durationSeconds <= 0}
                    onChange={(ratio) => setScrubPosition(ratio)}
                    onCommit={(ratio) => {
                      setScrubPosition(null);
                      void runCommand({ action: 'seek_position', position: ratio });
                    }}
                  />
                  <View style={styles.timeRow}>
                    <Text style={styles.timeText}>
                      {formatDuration(displayedTimeSeconds)}
                    </Text>
                    <Text style={styles.timeText}>
                      {formatDuration(durationSeconds)}
                    </Text>
                  </View>
                </View>

                {/* Main Transport Row */}
                <View style={styles.transportRow}>
                  <Pressable
                    onPress={() =>
                      void runCommand({ action: 'seek', seconds: -30, relative: true })
                    }
                    disabled={!vlcActive}
                    style={({ pressed }) => [
                      styles.seekButton,
                      !vlcActive && styles.disabledOpacity,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.seekButtonText}>-30s</Text>
                  </Pressable>

                  <Pressable
                    onPress={() =>
                      void runCommand({ action: 'seek', seconds: -10, relative: true })
                    }
                    disabled={!vlcActive}
                    style={({ pressed }) => [
                      styles.seekButton,
                      !vlcActive && styles.disabledOpacity,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.seekButtonText}>-10s</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => void runCommand({ action: 'toggle_pause' })}
                    disabled={!vlcActive}
                    style={({ pressed }) => [
                      styles.playPauseButton,
                      !vlcActive && styles.disabledOpacity,
                      pressed && styles.pressed,
                    ]}
                    accessibilityLabel={isPlaying ? 'Pausar' : 'Reproducir'}
                  >
                    <Ionicons
                      name={isPlaying ? 'pause' : 'play'}
                      size={28}
                      color={colors.primaryText}
                    />
                  </Pressable>

                  <Pressable
                    onPress={() =>
                      void runCommand({ action: 'seek', seconds: 10, relative: true })
                    }
                    disabled={!vlcActive}
                    style={({ pressed }) => [
                      styles.seekButton,
                      !vlcActive && styles.disabledOpacity,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.seekButtonText}>+10s</Text>
                  </Pressable>

                  <Pressable
                    onPress={() =>
                      void runCommand({ action: 'seek', seconds: 30, relative: true })
                    }
                    disabled={!vlcActive}
                    style={({ pressed }) => [
                      styles.seekButton,
                      !vlcActive && styles.disabledOpacity,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.seekButtonText}>+30s</Text>
                  </Pressable>
                </View>

                {/* Secondary Transport: Stop, Fullscreen, Speed */}
                <View style={styles.secondaryControlsRow}>
                  <Pressable
                    onPress={() => void runCommand({ action: 'stop' })}
                    disabled={!vlcActive}
                    style={({ pressed }) => [
                      styles.controlPill,
                      !vlcActive && styles.disabledOpacity,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons name="stop" size={16} color={colors.dangerText} />
                    <Text style={styles.controlPillText}>Stop</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => void runCommand({ action: 'toggle_fullscreen' })}
                    disabled={!vlcActive}
                    style={({ pressed }) => [
                      styles.controlPill,
                      status?.fullscreen && styles.controlPillActive,
                      !vlcActive && styles.disabledOpacity,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons
                      name={
                        status?.fullscreen ? 'contract-outline' : 'expand-outline'
                      }
                      size={16}
                      color={
                        status?.fullscreen ? colors.primaryText : colors.text
                      }
                    />
                    <Text
                      style={[
                        styles.controlPillText,
                        status?.fullscreen && styles.controlPillTextActive,
                      ]}
                    >
                      Pantalla
                    </Text>
                  </Pressable>

                  <View style={styles.speedGroup}>
                    {SPEED_OPTIONS.map((rate) => {
                      const active = Math.abs(currentRate - rate) < 0.05;
                      return (
                        <Pressable
                          key={rate}
                          onPress={() =>
                            void runCommand({ action: 'set_rate', rate })
                          }
                          disabled={!vlcActive}
                          style={({ pressed }) => [
                            styles.speedChip,
                            active && styles.speedChipActive,
                            !vlcActive && styles.disabledOpacity,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Text
                            style={[
                              styles.speedChipText,
                              active && styles.speedChipTextActive,
                            ]}
                          >
                            {rate === 1 ? '1.0x' : `${rate}x`}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {vlcActive ? (
                  <Pressable
                    onPress={() =>
                      void runCommand(
                        { action: 'close_vlc' },
                        'VLC cerrado en el PC.'
                      )
                    }
                    disabled={isSendingCommand}
                    style={({ pressed }) => [
                      styles.closeVlcButton,
                      isSendingCommand && styles.disabledOpacity,
                      pressed && styles.pressed,
                    ]}
                    accessibilityLabel="Cerrar VLC"
                  >
                    <Ionicons
                      name="close-circle-outline"
                      size={17}
                      color={colors.dangerText}
                    />
                    <Text style={styles.closeVlcButtonText}>Cerrar VLC</Text>
                  </Pressable>
                ) : null}
              </View>

              {/* Volume Card */}
              <View style={sharedStyles.card}>
                <View style={styles.sectionHeaderRow}>
                  <View style={styles.cardHeaderRow}>
                    <Ionicons
                      name={
                        status?.muted
                          ? 'volume-mute-outline'
                          : 'volume-high-outline'
                      }
                      size={19}
                      color={colors.primary}
                    />
                    <Text style={styles.cardTitle}>Volumen</Text>
                  </View>
                  <Text style={styles.valueBadge}>
                    {status?.muted ? 'Silenciado' : `${Math.round(effectiveVolume)}%`}
                  </Text>
                </View>

                <View style={styles.volumeRow}>
                  <Pressable
                    onPress={() => void runCommand({ action: 'toggle_mute' })}
                    disabled={!vlcActive}
                    style={({ pressed }) => [
                      styles.iconSquareBtn,
                      status?.muted && styles.iconSquareBtnDanger,
                      !vlcActive && styles.disabledOpacity,
                      pressed && styles.pressed,
                    ]}
                    accessibilityLabel="Silenciar"
                  >
                    <Ionicons
                      name={
                        status?.muted
                          ? 'volume-mute-outline'
                          : 'volume-medium-outline'
                      }
                      size={20}
                      color={status?.muted ? colors.dangerText : colors.text}
                    />
                  </Pressable>

                  <Pressable
                    onPress={() =>
                      void runCommand({
                        action: 'set_volume',
                        volume: Math.max(0, Math.round(effectiveVolume) - 5),
                      })
                    }
                    disabled={!vlcActive}
                    style={({ pressed }) => [
                      styles.iconSquareBtn,
                      !vlcActive && styles.disabledOpacity,
                      pressed && styles.pressed,
                    ]}
                    accessibilityLabel="Bajar volumen"
                  >
                    <Text style={styles.stepBtnText}>−</Text>
                  </Pressable>

                  <View style={styles.flexOne}>
                    <TouchSlider
                      value={effectiveVolume / MAX_VOLUME}
                      marker={100 / MAX_VOLUME}
                      disabled={!vlcActive}
                      accentColor={
                        effectiveVolume > 125 ? colors.danger : colors.primary
                      }
                      onChange={(ratio) =>
                        setVolumeDraft(Math.round(ratio * MAX_VOLUME))
                      }
                      onCommit={(ratio) => {
                        const nextVol = Math.round(ratio * MAX_VOLUME);
                        setVolumeDraft(nextVol);
                        setStatus((prev) =>
                          prev
                            ? { ...prev, volume: nextVol, muted: nextVol === 0 }
                            : prev
                        );
                        void runCommand({ action: 'set_volume', volume: nextVol }).finally(
                          () => {
                            setTimeout(() => {
                              setVolumeDraft((current) =>
                                current === nextVol ? null : current
                              );
                            }, 900);
                          }
                        );
                      }}
                    />
                  </View>

                  <Pressable
                    onPress={() =>
                      void runCommand({
                        action: 'set_volume',
                        volume: Math.min(MAX_VOLUME, Math.round(effectiveVolume) + 5),
                      })
                    }
                    disabled={!vlcActive}
                    style={({ pressed }) => [
                      styles.iconSquareBtn,
                      !vlcActive && styles.disabledOpacity,
                      pressed && styles.pressed,
                    ]}
                    accessibilityLabel="Subir volumen"
                  >
                    <Text style={styles.stepBtnText}>+</Text>
                  </Pressable>
                </View>

                <View style={styles.volumeScaleRow}>
                  <Text style={styles.volumeScaleText}>0%</Text>
                  <Text style={styles.volumeScaleText}>100% normal</Text>
                  <Text style={styles.volumeScaleText}>200% boost</Text>
                </View>
              </View>

              {/* Audio & Subtitles Card */}
              <View style={sharedStyles.card}>
                <View style={styles.cardHeaderRow}>
                  <Ionicons
                    name="chatbox-ellipses-outline"
                    size={19}
                    color={colors.primary}
                  />
                  <Text style={styles.cardTitle}>Audio y Subtítulos</Text>
                </View>

                {/* Audio Tracks */}
                <Text style={styles.subLabel}>Pista de audio</Text>
                {audioTracks.length > 0 ? (
                  <Pressable
                    onPress={() => setActiveTrackModal('audio')}
                    disabled={!vlcActive}
                    style={({ pressed }) => [
                      styles.trackSelectorBtn,
                      !vlcActive && styles.disabledOpacity,
                      pressed && styles.pressed,
                    ]}
                    accessibilityLabel="Seleccionar pista de audio"
                  >
                    <View style={styles.trackSelectorIconWrap}>
                      <Ionicons
                        name="musical-notes-outline"
                        size={18}
                        color={colors.primary}
                      />
                    </View>
                    <View style={styles.trackSelectorTextWrap}>
                      <Text style={styles.trackSelectorValue} numberOfLines={1}>
                        {selectedAudioTrack
                          ? formatTrackLabel(selectedAudioTrack)
                          : formatTrackLabel(audioTracks[0])}
                      </Text>
                      <Text style={styles.trackSelectorMeta} numberOfLines={1}>
                        {formatTrackCount(audioTracks.length)}
                      </Text>
                    </View>
                    <Ionicons
                      name="chevron-down"
                      size={18}
                      color={colors.textSecondary}
                    />
                  </Pressable>
                ) : (
                  <Text style={styles.mutedCaption}>
                    {vlcActive
                      ? 'Sin pistas de audio adicionales detectadas.'
                      : 'Inicia una reproducción para ver las pistas de audio.'}
                  </Text>
                )}

                {/* Subtitle Tracks */}
                <Text style={[styles.subLabel, styles.sectionDividerTop]}>
                  Subtítulos
                </Text>
                {vlcActive ? (
                  <Pressable
                    onPress={() => setActiveTrackModal('subtitle')}
                    style={({ pressed }) => [
                      styles.trackSelectorBtn,
                      pressed && styles.pressed,
                    ]}
                    accessibilityLabel="Seleccionar subtítulos"
                  >
                    <View style={styles.trackSelectorIconWrap}>
                      <Ionicons
                        name="text-outline"
                        size={18}
                        color={
                          hasSelectedSubtitle
                            ? colors.primary
                            : colors.textSecondary
                        }
                      />
                    </View>
                    <View style={styles.trackSelectorTextWrap}>
                      <Text
                        style={[
                          styles.trackSelectorValue,
                          !hasSelectedSubtitle &&
                            styles.trackSelectorValueMuted,
                        ]}
                        numberOfLines={1}
                      >
                        {selectedSubtitleTrack
                          ? formatTrackLabel(selectedSubtitleTrack)
                          : loadedExternalSubPath
                            ? getFilenameFromPath(loadedExternalSubPath)
                            : 'Desactivados'}
                      </Text>
                      <Text style={styles.trackSelectorMeta} numberOfLines={1}>
                        {subtitleCountLabel}
                      </Text>
                    </View>
                    <Ionicons
                      name="chevron-down"
                      size={18}
                      color={colors.textSecondary}
                    />
                  </Pressable>
                ) : (
                  <Text style={styles.mutedCaption}>
                    Inicia una reproducción para elegir subtítulos o cargar un .srt/.ass desde Carpetas.
                  </Text>
                )}

                {/* Sync Delays */}
                <View style={[styles.delayContainer, styles.sectionDividerTop]}>
                  <View style={styles.delayRow}>
                    <Text style={styles.delayLabel}>Desfase subtítulos</Text>
                    <View style={styles.delayControls}>
                      <Pressable
                        onPress={() =>
                          void runCommand({
                            action: 'set_subtitle_delay',
                            seconds: Math.round((subtitleDelay - 0.5) * 10) / 10,
                          })
                        }
                        disabled={!vlcActive}
                        style={({ pressed }) => [
                          styles.delayBtn,
                          !vlcActive && styles.disabledOpacity,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text style={styles.delayBtnText}>-0.5s</Text>
                      </Pressable>

                      <Pressable
                        onPress={() =>
                          void runCommand({
                            action: 'set_subtitle_delay',
                            seconds: 0,
                          })
                        }
                        disabled={!vlcActive}
                        style={styles.delayValuePill}
                      >
                        <Text style={styles.delayValueText}>
                          {formatDelay(subtitleDelay)}
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() =>
                          void runCommand({
                            action: 'set_subtitle_delay',
                            seconds: Math.round((subtitleDelay + 0.5) * 10) / 10,
                          })
                        }
                        disabled={!vlcActive}
                        style={({ pressed }) => [
                          styles.delayBtn,
                          !vlcActive && styles.disabledOpacity,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text style={styles.delayBtnText}>+0.5s</Text>
                      </Pressable>
                    </View>
                  </View>

                  <View style={styles.delayRow}>
                    <Text style={styles.delayLabel}>Desfase audio</Text>
                    <View style={styles.delayControls}>
                      <Pressable
                        onPress={() =>
                          void runCommand({
                            action: 'set_audio_delay',
                            seconds: Math.round((audioDelay - 0.5) * 10) / 10,
                          })
                        }
                        disabled={!vlcActive}
                        style={({ pressed }) => [
                          styles.delayBtn,
                          !vlcActive && styles.disabledOpacity,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text style={styles.delayBtnText}>-0.5s</Text>
                      </Pressable>

                      <Pressable
                        onPress={() =>
                          void runCommand({
                            action: 'set_audio_delay',
                            seconds: 0,
                          })
                        }
                        disabled={!vlcActive}
                        style={styles.delayValuePill}
                      >
                        <Text style={styles.delayValueText}>
                          {formatDelay(audioDelay)}
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() =>
                          void runCommand({
                            action: 'set_audio_delay',
                            seconds: Math.round((audioDelay + 0.5) * 10) / 10,
                          })
                        }
                        disabled={!vlcActive}
                        style={({ pressed }) => [
                          styles.delayBtn,
                          !vlcActive && styles.disabledOpacity,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text style={styles.delayBtnText}>+0.5s</Text>
                      </Pressable>
                    </View>
                  </View>
                </View>
              </View>

              {/* PC / TV Panel Card */}
              <View style={sharedStyles.card}>
                <View style={styles.cardHeaderRow}>
                  <Ionicons name="tv-outline" size={19} color={colors.primary} />
                  <Text style={styles.cardTitle}>Panel PC / TV</Text>
                </View>

                <Text style={styles.subLabel}>Salida de pantalla HDMI</Text>
                <View style={styles.displayModesRow}>
                  {(
                    [
                      { mode: 'external', label: 'Solo TV', icon: 'tv-outline' },
                      { mode: 'extend', label: 'Extender', icon: 'albums-outline' },
                      { mode: 'internal', label: 'Solo PC', icon: 'laptop-outline' },
                    ] as const
                  ).map((item) => (
                    <Pressable
                      key={item.mode}
                      onPress={() =>
                        void handleSwitchDisplay(item.mode, item.label)
                      }
                      disabled={!connectionOnline}
                      style={({ pressed }) => [
                        styles.displayModeBtn,
                        !connectionOnline && styles.disabledOpacity,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Ionicons
                        name={item.icon}
                        size={18}
                        color={colors.primary}
                      />
                      <Text style={styles.displayModeText}>{item.label}</Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={[styles.subLabel, styles.sectionDividerTop]}>
                  Energía del PC
                </Text>
                <View style={styles.powerRow}>
                  <Pressable
                    onPress={() => requestPowerConfirmation('suspend')}
                    disabled={!connectionOnline}
                    style={({ pressed }) => [
                      styles.powerBtn,
                      !connectionOnline && styles.disabledOpacity,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons
                      name="moon-outline"
                      size={17}
                      color={colors.primaryLight}
                    />
                    <Text style={styles.powerBtnText}>Suspender PC</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => requestPowerConfirmation('shutdown')}
                    disabled={!connectionOnline}
                    style={({ pressed }) => [
                      styles.powerBtn,
                      styles.powerBtnDanger,
                      !connectionOnline && styles.disabledOpacity,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons
                      name="power-outline"
                      size={17}
                      color={colors.dangerText}
                    />
                    <Text style={[styles.powerBtnText, styles.powerBtnDangerText]}>
                      Apagar PC
                    </Text>
                  </Pressable>
                </View>

                {shutdownScheduled ? (
                  <Pressable
                    onPress={() => requestPowerConfirmation('abort_shutdown')}
                    style={({ pressed }) => [
                      styles.abortShutdownBtn,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons
                      name="close-circle-outline"
                      size={17}
                      color={colors.primaryText}
                    />
                    <Text style={styles.abortShutdownText}>
                      Cancelar apagado programado
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </ScrollView>
          ) : null}

          {/* SECTION 2: BIBLIOTECA PC */}
          {activeSection === 'library' ? (
            <ScrollView
              contentContainerStyle={styles.scrollContent}
              refreshControl={
                <RefreshControl
                  refreshing={isLoadingLibrary}
                  onRefresh={() => void loadLibrary(true)}
                  tintColor={colors.primary}
                />
              }
            >
              <View style={styles.toolbarRow}>
                <View style={styles.searchBox}>
                  <Ionicons
                    name="search-outline"
                    size={16}
                    color={colors.textMuted}
                  />
                  <TextInput
                    value={librarySearch}
                    onChangeText={setLibrarySearch}
                    placeholder="Filtrar películas del PC..."
                    placeholderTextColor={colors.textMuted}
                    style={styles.searchInput}
                  />
                </View>

                <Pressable
                  onPress={() => void loadLibrary(true)}
                  disabled={isLoadingLibrary}
                  style={({ pressed }) => [
                    styles.refreshIconBtn,
                    pressed && styles.pressed,
                  ]}
                  accessibilityLabel="Reescanear biblioteca PC"
                >
                  {isLoadingLibrary ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Ionicons
                      name="refresh-outline"
                      size={19}
                      color={colors.text}
                    />
                  )}
                </Pressable>
              </View>

              {libraryError ? (
                <View style={styles.inlineErrorBox}>
                  <Ionicons
                    name="alert-circle-outline"
                    size={16}
                    color={colors.dangerText}
                  />
                  <Text style={styles.inlineErrorText}>{libraryError}</Text>
                  <Pressable
                    onPress={() => void loadLibrary(true)}
                    disabled={isLoadingLibrary}
                    style={({ pressed }) => [
                      styles.retryChip,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.retryChipText}>Reintentar</Text>
                  </Pressable>
                </View>
              ) : null}

              {!isLoadingLibrary && filteredLibrary.length === 0 ? (
                <View style={styles.emptyState}>
                  <Ionicons
                    name="film-outline"
                    size={36}
                    color={colors.textMuted}
                  />
                  <Text style={styles.emptyTitle}>
                    Sin películas emparejadas
                  </Text>
                  <Text style={styles.emptySubtitle}>
                    {librarySearch.trim()
                      ? 'No hay coincidencias con tu búsqueda.'
                      : 'Desliza hacia abajo o pulsa refrescar para reescanear tus carpetas configuradas en MEDIA_DIRS.'}
                  </Text>
                </View>
              ) : (
                <View style={styles.listGap}>
                  {filteredLibrary.map((item) => {
                    const posterUrl = getTmdbImageUrl(
                      item.posterPath ?? null,
                      'w185'
                    );
                    const isStarting = playingItemKey === `tmdb-${item.tmdbId}`;

                    return (
                      <View
                        key={`${item.tmdbId}-${item.file.path}`}
                        style={styles.mediaCard}
                      >
                        {posterUrl ? (
                          <Image
                            source={{ uri: posterUrl }}
                            style={styles.posterThumb}
                            resizeMode="cover"
                          />
                        ) : (
                          <View style={styles.posterPlaceholder}>
                            <Ionicons
                              name="film-outline"
                              size={22}
                              color={colors.textMuted}
                            />
                          </View>
                        )}

                        <View style={styles.mediaInfo}>
                          <Text style={styles.mediaTitle} numberOfLines={2}>
                            {item.title}
                          </Text>
                          <Text style={styles.mediaMeta} numberOfLines={1}>
                            {[
                              item.releaseYear ? String(item.releaseYear) : null,
                              formatFileSize(item.file.sizeBytes),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </Text>
                          <Text style={styles.mediaFilename} numberOfLines={1}>
                            {item.file.name}
                          </Text>

                          <Pressable
                            onPress={() => void handlePlayMatchedMovie(item)}
                            disabled={isStarting}
                            style={({ pressed }) => [
                              styles.playVlcBtn,
                              pressed && styles.pressed,
                            ]}
                          >
                            {isStarting ? (
                              <ActivityIndicator
                                size="small"
                                color={colors.primaryText}
                              />
                            ) : (
                              <Text style={styles.playVlcBtnText}>
                                ▶ Ver en VLC
                              </Text>
                            )}
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </ScrollView>
          ) : null}

          {/* SECTION 3: EXPLORADOR DE CARPETAS */}
          {activeSection === 'files' ? (
            <ScrollView
              contentContainerStyle={styles.scrollContent}
              refreshControl={
                <RefreshControl
                  refreshing={isLoadingFiles}
                  onRefresh={() =>
                    void loadDirectory(directoryListing?.currentPath)
                  }
                  tintColor={colors.primary}
                />
              }
            >
              {/* Root folders switcher */}
              {directoryListing?.roots && directoryListing.roots.length > 1 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.rootsRow}
                >
                  {directoryListing.roots.map((rootPath) => {
                    const active = directoryListing.currentPath
                      .toLowerCase()
                      .startsWith(rootPath.toLowerCase());
                    return (
                      <Pressable
                        key={rootPath}
                        onPress={() => void loadDirectory(rootPath)}
                        style={({ pressed }) => [
                          styles.rootChip,
                          active && styles.rootChipActive,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Ionicons
                          name="folder-open-outline"
                          size={14}
                          color={active ? colors.primaryText : colors.textSecondary}
                        />
                        <Text
                          style={[
                            styles.rootChipText,
                            active && styles.rootChipTextActive,
                          ]}
                        >
                          {rootPath}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              ) : null}

              {/* Current path header + Parent button */}
              <View style={styles.pathBar}>
                <View style={styles.flexOne}>
                  <Text style={styles.pathEyebrow}>CARPETA ACTUAL</Text>
                  <Text style={styles.pathValue} numberOfLines={2}>
                    {directoryListing?.currentPath || 'Cargando...'}
                  </Text>
                </View>
                {directoryListing?.parentPath ? (
                  <Pressable
                    onPress={() =>
                      void loadDirectory(directoryListing.parentPath ?? undefined)
                    }
                    style={({ pressed }) => [
                      styles.parentBtn,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons
                      name="arrow-up-outline"
                      size={16}
                      color={colors.text}
                    />
                    <Text style={styles.parentBtnText}>Subir</Text>
                  </Pressable>
                ) : null}
              </View>

              {filesError ? (
                <View style={styles.inlineErrorBox}>
                  <Ionicons
                    name="alert-circle-outline"
                    size={16}
                    color={colors.dangerText}
                  />
                  <Text style={styles.inlineErrorText}>{filesError}</Text>
                  <Pressable
                    onPress={() =>
                      void loadDirectory(directoryListing?.currentPath)
                    }
                    disabled={isLoadingFiles}
                    style={({ pressed }) => [
                      styles.retryChip,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.retryChipText}>Reintentar</Text>
                  </Pressable>
                </View>
              ) : null}

              {isLoadingFiles && !directoryListing ? (
                <View style={styles.loadingBlock}>
                  <ActivityIndicator size="large" color={colors.primary} />
                </View>
              ) : null}

              {/* Subdirectories */}
              {directoryListing?.directories &&
              directoryListing.directories.length > 0 ? (
                <View style={styles.fileGroup}>
                  <Text style={styles.groupHeader}>Subcarpetas</Text>
                  {directoryListing.directories.map((dir) => (
                    <Pressable
                      key={dir.path}
                      onPress={() => void loadDirectory(dir.path)}
                      style={({ pressed }) => [
                        styles.fileRow,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Ionicons
                        name="folder-outline"
                        size={20}
                        color={colors.primary}
                      />
                      <Text style={styles.fileRowTitle} numberOfLines={1}>
                        {dir.name}
                      </Text>
                      <Ionicons
                        name="chevron-forward"
                        size={16}
                        color={colors.textMuted}
                      />
                    </Pressable>
                  ))}
                </View>
              ) : null}

              {/* Video files */}
              {directoryListing?.files && directoryListing.files.length > 0 ? (
                <View style={styles.fileGroup}>
                  <Text style={styles.groupHeader}>Vídeos</Text>
                  {directoryListing.files.map((file) => {
                    const isStarting = playingItemKey === file.path;
                    return (
                      <Pressable
                        key={file.path}
                        onPress={() => void handlePlayLocalFile(file)}
                        disabled={isStarting}
                        style={({ pressed }) => [
                          styles.fileRow,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Ionicons
                          name="play-circle-outline"
                          size={22}
                          color={colors.primary}
                        />
                        <View style={styles.flexOne}>
                          <Text style={styles.fileRowTitle} numberOfLines={2}>
                            {file.name}
                          </Text>
                          <Text style={styles.fileRowMeta}>
                            {[
                              file.extension.replace(/^\./, '').toUpperCase(),
                              formatFileSize(file.sizeBytes),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </Text>
                        </View>
                        {isStarting ? (
                          <ActivityIndicator size="small" color={colors.primary} />
                        ) : (
                          <Text style={styles.openBadge}>Abrir</Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}

              {/* Subtitle files (.srt / .ass) */}
              {directoryListing?.subtitles &&
              directoryListing.subtitles.length > 0 ? (
                <View style={styles.fileGroup}>
                  <Text style={styles.groupHeader}>
                    Subtítulos externos (.srt / .ass)
                  </Text>
                  {directoryListing.subtitles.map((sub) => (
                    <Pressable
                      key={sub.path}
                      onPress={() => void handleLoadExternalSubtitle(sub)}
                      style={({ pressed }) => [
                        styles.fileRow,
                        !vlcActive && styles.disabledOpacity,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Ionicons
                        name="document-text-outline"
                        size={20}
                        color={colors.textSecondary}
                      />
                      <View style={styles.flexOne}>
                        <Text style={styles.fileRowTitle} numberOfLines={2}>
                          {sub.name}
                        </Text>
                        <Text style={styles.fileRowMeta}>
                          {vlcActive
                            ? 'Toca para cargar en VLC'
                            : 'Requiere reproducción activa en VLC'}
                        </Text>
                      </View>
                      <Text style={styles.subBadge}>Cargar</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}

              {directoryListing &&
              directoryListing.directories.length === 0 &&
              directoryListing.files.length === 0 &&
              (directoryListing.subtitles?.length ?? 0) === 0 ? (
                <View style={styles.emptyState}>
                  <Ionicons
                    name="folder-open-outline"
                    size={34}
                    color={colors.textMuted}
                  />
                  <Text style={styles.emptyTitle}>Carpeta vacía</Text>
                  <Text style={styles.emptySubtitle}>
                    No se encontraron subcarpetas, vídeos ni subtítulos aquí.
                  </Text>
                </View>
              ) : null}
            </ScrollView>
          ) : null}

          {/* SECTION 4: DESCARGAS PC (qBittorrent) */}
          {activeSection === 'downloads' ? (
            <ScrollView
              contentContainerStyle={styles.scrollContent}
              refreshControl={
                <RefreshControl
                  refreshing={isLoadingTorrents}
                  onRefresh={() => void loadTorrents(false)}
                  tintColor={colors.primary}
                />
              }
            >
              <View style={styles.downloadsHeaderBar}>
                <View style={styles.flexOne}>
                  <Text style={styles.cardTitle}>Descargas PC</Text>
                  <Text style={styles.downloadsSubtitle}>
                    {torrentsResponse?.enabled
                      ? (() => {
                          const total = torrentsResponse.torrents.length;
                          const activeCount = torrentsResponse.torrents.filter(
                            isTorrentDownloading
                          ).length;
                          if (torrentsResponse.error) {
                            return 'qBittorrent no disponible en este momento';
                          }
                          if (total === 0) {
                            return 'qBittorrent conectado · Sin torrents';
                          }
                          return activeCount > 0
                            ? `${activeCount} descargando · ${total} en total`
                            : `${total} torrent${total === 1 ? '' : 's'} en qBittorrent`;
                        })()
                      : 'Integración con qBittorrent WebUI API v2'}
                  </Text>
                </View>

                <Pressable
                  onPress={() => void loadTorrents(false)}
                  disabled={isLoadingTorrents}
                  style={({ pressed }) => [
                    styles.refreshIconBtn,
                    pressed && styles.pressed,
                  ]}
                  accessibilityLabel="Refrescar descargas PC"
                >
                  {isLoadingTorrents ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Ionicons
                      name="refresh-outline"
                      size={19}
                      color={colors.text}
                    />
                  )}
                </Pressable>
              </View>

              {torrentsError ? (
                <View style={styles.inlineErrorBox}>
                  <Ionicons
                    name="alert-circle-outline"
                    size={16}
                    color={colors.dangerText}
                  />
                  <Text style={styles.inlineErrorText}>{torrentsError}</Text>
                </View>
              ) : null}

              {isLoadingTorrents && !torrentsResponse ? (
                <View style={styles.loadingBlock}>
                  <ActivityIndicator size="large" color={colors.primary} />
                </View>
              ) : null}

              {torrentsResponse && !torrentsResponse.enabled ? (
                <View style={sharedStyles.card}>
                  <View style={styles.emptyState}>
                    <Ionicons
                      name="cloud-download-outline"
                      size={36}
                      color={colors.textMuted}
                    />
                    <Text style={styles.emptyTitle}>
                      qBittorrent no configurado
                    </Text>
                    <Text style={styles.emptySubtitle}>
                      Añade <Text style={styles.codeInline}>QBITTORRENT_URL</Text>{' '}
                      (y credenciales si aplica) en{' '}
                      <Text style={styles.codeInline}>tools/vlc-remote/.env</Text>{' '}
                      y reinicia el agente PC para ver el progreso de tus descargas en
                      tiempo real.
                    </Text>
                  </View>
                </View>
              ) : null}

              {torrentsResponse?.enabled && torrentsResponse.error ? (
                <View style={styles.offlineCard}>
                  <Ionicons
                    name="warning-outline"
                    size={22}
                    color={colors.dangerText}
                  />
                  <View style={styles.flexOne}>
                    <Text style={styles.offlineTitle}>
                      Sin conexión con qBittorrent
                    </Text>
                    <Text style={styles.offlineMessage}>
                      {torrentsResponse.error}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => void loadTorrents(false)}
                    style={({ pressed }) => [
                      styles.retryChip,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.retryChipText}>Reintentar</Text>
                  </Pressable>
                </View>
              ) : null}

              {torrentsResponse?.enabled &&
              !torrentsResponse.error &&
              torrentsResponse.torrents.length === 0 ? (
                <View style={styles.emptyState}>
                  <Ionicons
                    name="checkmark-done-circle-outline"
                    size={36}
                    color={colors.textMuted}
                  />
                  <Text style={styles.emptyTitle}>Sin descargas activas</Text>
                  <Text style={styles.emptySubtitle}>
                    No hay torrents listados en qBittorrent en este momento.
                  </Text>
                </View>
              ) : null}

              {torrentsResponse?.enabled &&
              !torrentsResponse.error &&
              torrentsResponse.torrents.length > 0 ? (
                <View style={styles.listGap}>
                  {torrentsResponse.torrents.map((torrent) => {
                    const pct = Math.max(
                      0,
                      Math.min(100, Math.round(torrent.progress * 1000) / 10)
                    );
                    const stateInfo = getTorrentStateInfo(
                      torrent.state,
                      torrent.progress
                    );
                    const isCompleted = torrent.progress >= 1;

                    return (
                      <View key={torrent.hash} style={styles.torrentCard}>
                        <View style={styles.torrentHeaderRow}>
                          <View style={styles.flexOne}>
                            {torrent.matchedTitle && torrent.matchedTmdbId ? (
                              <Pressable
                                onPress={() =>
                                  router.push(`/movie/${torrent.matchedTmdbId}`)
                                }
                                style={({ pressed }) => [
                                  styles.torrentTitleLink,
                                  pressed && styles.pressed,
                                ]}
                              >
                                <Text
                                  style={styles.torrentMatchedTitle}
                                  numberOfLines={2}
                                >
                                  {torrent.matchedTitle}
                                </Text>
                                <Ionicons
                                  name="open-outline"
                                  size={14}
                                  color={colors.primaryLight}
                                />
                              </Pressable>
                            ) : (
                              <Text style={styles.torrentName} numberOfLines={2}>
                                {torrent.name}
                              </Text>
                            )}
                            {torrent.matchedTitle ? (
                              <Text
                                style={styles.torrentRawName}
                                numberOfLines={1}
                              >
                                {torrent.name}
                              </Text>
                            ) : null}
                          </View>

                          <View
                            style={[
                              styles.torrentStateBadge,
                              stateInfo.tone === 'active'
                                ? styles.torrentStateActive
                                : stateInfo.tone === 'success'
                                  ? styles.torrentStateSuccess
                                  : stateInfo.tone === 'error'
                                    ? styles.torrentStateError
                                    : styles.torrentStateMuted,
                            ]}
                          >
                            <Text
                              style={[
                                styles.torrentStateText,
                                stateInfo.tone === 'active'
                                  ? styles.torrentStateTextActive
                                  : stateInfo.tone === 'success'
                                    ? styles.torrentStateTextSuccess
                                    : stateInfo.tone === 'error'
                                      ? styles.torrentStateTextError
                                      : styles.torrentStateTextMuted,
                              ]}
                            >
                              {stateInfo.label}
                            </Text>
                          </View>
                        </View>

                        {/* Progress bar + percentage */}
                        <View style={styles.torrentProgressRow}>
                          <View style={styles.torrentProgressTrack}>
                            <View
                              style={[
                                styles.torrentProgressFill,
                                {
                                  width: `${pct}%`,
                                  backgroundColor: isCompleted
                                    ? colors.success
                                    : stateInfo.tone === 'error'
                                      ? colors.danger
                                      : colors.primary,
                                },
                              ]}
                            />
                          </View>
                          <Text style={styles.torrentPctText}>
                            {pct % 1 === 0 ? `${pct.toFixed(0)}%` : `${pct.toFixed(1)}%`}
                          </Text>
                        </View>

                        {/* Speed, ETA, Size */}
                        <View style={styles.torrentMetaRow}>
                          <View style={styles.torrentMetaItem}>
                            <Ionicons
                              name="arrow-down-outline"
                              size={13}
                              color={
                                torrent.downloadSpeedBytesPerSec > 0
                                  ? colors.primaryLight
                                  : colors.textMuted
                              }
                            />
                            <Text style={styles.torrentMetaText}>
                              {formatDownloadSpeed(
                                torrent.downloadSpeedBytesPerSec
                              )}
                            </Text>
                          </View>

                          {!isCompleted ? (
                            <View style={styles.torrentMetaItem}>
                              <Ionicons
                                name="time-outline"
                                size={13}
                                color={colors.textMuted}
                              />
                              <Text style={styles.torrentMetaText}>
                                ETA {formatEta(torrent.etaSeconds)}
                              </Text>
                            </View>
                          ) : null}

                          {torrent.sizeBytes > 0 ? (
                            <Text style={styles.torrentMetaSize}>
                              {formatFileSize(torrent.sizeBytes)}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </ScrollView>
          ) : null}
        </>
      )}

      {/* Reusable scrollable modal for Audio & Subtitle tracks */}
      <TrackPickerModal
        visible={activeTrackModal !== null}
        title={
          activeTrackModal === 'audio' ? 'Pista de audio' : 'Subtítulos'
        }
        icon={
          activeTrackModal === 'audio'
            ? 'musical-notes-outline'
            : 'text-outline'
        }
        options={trackModalOptions}
        countLabel={
          activeTrackModal === 'audio'
            ? formatTrackCount(audioTracks.length)
            : subtitleCountLabel
        }
        emptyMessage={
          activeTrackModal === 'audio'
            ? 'No hay pistas de audio disponibles.'
            : 'No hay pistas de subtítulos disponibles.'
        }
        onSelect={handleSelectTrackOption}
        onClose={() => setActiveTrackModal(null)}
      />

      {/* Confirm modal for destructive PC actions */}
      <ConfirmModal
        visible={confirmModal !== null}
        title={confirmModal?.title ?? ''}
        message={confirmModal?.message ?? ''}
        confirmText={confirmModal?.confirmText ?? 'Confirmar'}
        cancelText="Cancelar"
        destructive={confirmModal?.destructive ?? false}
        isLoading={isConfirmLoading}
        onConfirm={() => void handleConfirmModalAccept()}
        onCancel={() => {
          if (!isConfirmLoading) {
            setConfirmModal(null);
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: radii.full,
  },
  statusTextWrap: {
    flex: 1,
  },
  statusLabel: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  hostSubtitle: {
    color: colors.textMuted,
    fontSize: 11,
  },
  settingsToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElevated,
  },
  settingsToggleBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  settingsToggleText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
  },
  settingsToggleTextActive: {
    color: colors.primaryText,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  bannerSuccess: {
    backgroundColor: colors.successSoft,
    borderColor: colors.successBorder,
  },
  bannerError: {
    backgroundColor: colors.dangerSoft,
    borderColor: colors.dangerBorder,
  },
  bannerInfo: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  bannerText: {
    flex: 1,
    color: colors.text,
    fontSize: 12,
    fontWeight: '600',
  },
  segmentedBar: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  segmentButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  segmentButtonActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  segmentText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '700',
  },
  segmentTextActive: {
    color: colors.primaryText,
  },
  scrollContent: {
    padding: spacing.lg,
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  helperText: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  codeInline: {
    color: colors.primaryLight,
    fontWeight: '700',
  },
  fieldGroup: {
    marginBottom: spacing.md,
    gap: spacing.xs,
  },
  fieldLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    color: colors.text,
    fontSize: 14,
  },
  tokenInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
  },
  tokenInput: {
    flex: 1,
    paddingRight: 44,
  },
  eyeButton: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  preferenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    marginBottom: spacing.md,
  },
  preferenceTextWrap: {
    flex: 1,
    gap: 2,
  },
  preferenceTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  preferenceSubtitle: {
    color: colors.textMuted,
    fontSize: 11,
    lineHeight: 16,
  },
  inlineErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: radii.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  inlineErrorText: {
    flex: 1,
    color: colors.dangerText,
    fontSize: 12,
    lineHeight: 17,
  },
  settingsActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  primaryButtonText: {
    color: colors.primaryText,
    fontSize: 14,
    fontWeight: '800',
  },
  secondaryButton: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  secondaryButtonText: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  offlineCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: radii.lg,
    padding: spacing.md,
  },
  offlineTitle: {
    color: colors.dangerText,
    fontSize: 13,
    fontWeight: '800',
  },
  offlineMessage: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  retryChip: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  retryChipText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
  },
  nowPlayingHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  nowPlayingEyebrow: {
    color: colors.primary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  nowPlayingTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
    marginTop: 4,
  },
  nowPlayingFilename: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  progressSection: {
    marginTop: spacing.md,
  },
  sliderTouchArea: {
    height: 32,
    justifyContent: 'center',
  },
  sliderTrack: {
    height: 8,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceElevated,
    position: 'relative',
    justifyContent: 'center',
  },
  sliderFill: {
    height: 8,
    borderRadius: radii.full,
  },
  sliderMarker: {
    position: 'absolute',
    width: 2,
    height: 12,
    backgroundColor: colors.textMuted,
    marginLeft: -1,
    top: -2,
  },
  sliderThumb: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderRadius: radii.full,
    backgroundColor: colors.text,
    borderWidth: 3,
    marginLeft: -9,
    top: -5,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  timeText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  transportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  seekButton: {
    flex: 1,
    height: 44,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seekButtonText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '800',
  },
  playPauseButton: {
    width: 60,
    height: 60,
    borderRadius: radii.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  controlPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  controlPillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  controlPillText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
  },
  controlPillTextActive: {
    color: colors.primaryText,
  },
  speedGroup: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  speedChip: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  speedChipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  speedChipText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  speedChipTextActive: {
    color: colors.primaryLight,
  },
  closeVlcButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    marginTop: spacing.md,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
  },
  closeVlcButtonText: {
    color: colors.dangerText,
    fontSize: 13,
    fontWeight: '700',
  },
  valueBadge: {
    color: colors.primaryLight,
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  volumeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconSquareBtn: {
    width: 38,
    height: 38,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSquareBtnDanger: {
    backgroundColor: colors.dangerSoft,
    borderColor: colors.dangerBorder,
  },
  stepBtnText: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
    lineHeight: 20,
  },
  volumeScaleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
    paddingLeft: 86,
    paddingRight: 46,
  },
  volumeScaleText: {
    color: colors.textMuted,
    fontSize: 10,
  },
  subLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  sectionDividerTop: {
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  trackSelectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 3,
  },
  trackSelectorIconWrap: {
    width: 34,
    height: 34,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackSelectorTextWrap: {
    flex: 1,
    gap: 2,
  },
  trackSelectorValue: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  trackSelectorValueMuted: {
    color: colors.textSecondary,
  },
  trackSelectorMeta: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  trackModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  trackModalCard: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '78%',
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  trackModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  trackModalTitleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  trackModalTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  trackModalSubtitle: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 1,
  },
  trackModalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackModalSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
  },
  trackModalSearchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
    paddingVertical: spacing.sm + 1,
  },
  trackModalFlatList: {
    flexGrow: 0,
  },
  trackModalListContent: {
    gap: spacing.xs + 2,
    paddingBottom: spacing.xs,
  },
  trackOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 3,
  },
  trackOptionRowActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  trackOptionTextWrap: {
    flex: 1,
    gap: 2,
  },
  trackOptionLabel: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  trackOptionLabelActive: {
    color: colors.primaryLight,
    fontWeight: '800',
  },
  trackOptionSubtitle: {
    color: colors.textMuted,
    fontSize: 11,
  },
  trackOptionRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  trackOptionBadge: {
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 2,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  trackOptionBadgeText: {
    color: colors.primaryLight,
    fontSize: 10,
    fontWeight: '800',
  },
  trackModalEmpty: {
    paddingVertical: spacing.xl,
    alignItems: 'center',
  },
  trackModalEmptyText: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
  },
  mutedCaption: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 18,
  },
  delayContainer: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  delayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  delayLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  delayControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  delayBtn: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs + 2,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  delayBtnText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
  },
  delayValuePill: {
    minWidth: 56,
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs + 2,
    borderRadius: radii.sm,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  delayValueText: {
    color: colors.primaryLight,
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  displayModesRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  displayModeBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  displayModeText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
  },
  powerRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  powerBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  powerBtnDanger: {
    backgroundColor: colors.dangerSoft,
    borderColor: colors.dangerBorder,
  },
  powerBtnText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  powerBtnDangerText: {
    color: colors.dangerText,
  },
  abortShutdownBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    marginTop: spacing.sm,
    paddingVertical: spacing.sm + 2,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
  },
  abortShutdownText: {
    color: colors.primaryText,
    fontSize: 13,
    fontWeight: '800',
  },
  toolbarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
    paddingVertical: spacing.sm + 2,
  },
  refreshIconBtn: {
    width: 42,
    height: 42,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listGap: {
    gap: spacing.md,
  },
  mediaCard: {
    flexDirection: 'row',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  posterThumb: {
    width: 68,
    height: 102,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceElevated,
  },
  posterPlaceholder: {
    width: 68,
    height: 102,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaInfo: {
    flex: 1,
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  mediaTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  mediaMeta: {
    color: colors.textSecondary,
    fontSize: 12,
  },
  mediaFilename: {
    color: colors.textMuted,
    fontSize: 11,
  },
  playVlcBtn: {
    alignSelf: 'flex-start',
    marginTop: spacing.xs,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 3,
    minWidth: 118,
    alignItems: 'center',
  },
  playVlcBtnText: {
    color: colors.primaryText,
    fontSize: 12,
    fontWeight: '800',
  },
  rootsRow: {
    gap: spacing.sm,
    paddingBottom: spacing.xs,
  },
  rootChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radii.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rootChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  rootChipText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  rootChipTextActive: {
    color: colors.primaryText,
  },
  pathBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.md,
  },
  pathEyebrow: {
    color: colors.textMuted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  pathValue: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  parentBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  parentBtnText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
  },
  fileGroup: {
    gap: spacing.sm,
  },
  groupHeader: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  fileRowTitle: {
    flex: 1,
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  fileRowMeta: {
    color: colors.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  openBadge: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '800',
  },
  subBadge: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  loadingBlock: {
    paddingVertical: spacing.xxl,
    alignItems: 'center',
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  emptySubtitle: {
    color: colors.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  flexOne: {
    flex: 1,
  },
  downloadsHeaderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  downloadsSubtitle: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  torrentCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  torrentHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  torrentTitleLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  torrentMatchedTitle: {
    flexShrink: 1,
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
  },
  torrentName: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  torrentRawName: {
    color: colors.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  torrentStateBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  torrentStateActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  torrentStateSuccess: {
    backgroundColor: colors.successSoft,
    borderColor: colors.successBorder,
  },
  torrentStateError: {
    backgroundColor: colors.dangerSoft,
    borderColor: colors.dangerBorder,
  },
  torrentStateMuted: {
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
  },
  torrentStateText: {
    fontSize: 11,
    fontWeight: '700',
  },
  torrentStateTextActive: {
    color: colors.primaryLight,
  },
  torrentStateTextSuccess: {
    color: colors.successText,
  },
  torrentStateTextError: {
    color: colors.dangerText,
  },
  torrentStateTextMuted: {
    color: colors.textSecondary,
  },
  torrentProgressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  torrentProgressTrack: {
    flex: 1,
    height: 8,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceElevated,
    overflow: 'hidden',
  },
  torrentProgressFill: {
    height: 8,
    borderRadius: radii.full,
  },
  torrentPctText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '800',
    minWidth: 42,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  torrentMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  torrentMetaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  torrentMetaText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  torrentMetaSize: {
    color: colors.textMuted,
    fontSize: 12,
    marginLeft: 'auto',
    fontVariant: ['tabular-nums'],
  },
  watchSuggestionCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    padding: spacing.md,
    gap: spacing.sm,
  },
  watchSuggestionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  watchSuggestionTitleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  watchSuggestionTitle: {
    flex: 1,
    color: colors.primaryLight,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  watchSuggestionCloseBtn: {
    padding: 2,
  },
  watchSuggestionMovie: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  watchSuggestionRatingRow: {
    gap: spacing.xs,
    paddingVertical: 2,
  },
  watchSuggestionRatingChip: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 6,
  },
  watchSuggestionRatingChipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  watchSuggestionRatingText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  watchSuggestionRatingTextActive: {
    color: colors.primaryLight,
  },
  watchSuggestionActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  watchSuggestionPrimaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.md,
  },
  watchSuggestionPrimaryText: {
    color: colors.primaryText,
    fontSize: 13,
    fontWeight: '800',
  },
  watchSuggestionSecondaryBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.md,
  },
  watchSuggestionSecondaryText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
  },
  disabledOpacity: {
    opacity: 0.45,
  },
  pressed: {
    opacity: 0.78,
  },
});
