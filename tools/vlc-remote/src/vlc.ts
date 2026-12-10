import { execFile, spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import type {
  VlcCommandRequest,
  VlcPlaybackState,
  VlcPlaybackStatus,
  VlcTrack,
} from '@cineshelf/shared';

const execFileAsync = promisify(execFile);

export interface VlcClientConfig {
  vlcPath: string;
  httpPort: number;
  httpPassword: string;
  host?: string;
  requestTimeoutMs?: number;
  launchTimeoutMs?: number;
  closeWaitMs?: number;
  killVlcProcess?: () => Promise<void>;
}

export interface RawVlcStatusJson {
  state?: string;
  time?: number;
  length?: number;
  position?: number;
  volume?: number;
  fullscreen?: boolean | number;
  rate?: number;
  audiodelay?: number;
  subtitledelay?: number;
  audio_track?: number;
  subtitle_track?: number;
  information?: {
    category?: Record<string, Record<string, unknown>>;
  };
}

export interface ParseVlcStatusOptions {
  matchedTmdbId?: number | null;
  selectedAudioTrackId?: number | null;
  selectedSubtitleTrackId?: number | null;
}

const STREAM_KEY_PATTERN = /(\d+)\s*$/;

function getStringField(
  record: Record<string, unknown> | undefined,
  key: string
): string | null {
  if (!record) {
    return null;
  }

  const direct = record[key];
  if (typeof direct === 'string' && direct.trim().length > 0) {
    return direct.trim();
  }

  const lowerKey = key.toLowerCase();
  for (const [k, v] of Object.entries(record)) {
    if (k.toLowerCase() === lowerKey && typeof v === 'string' && v.trim().length > 0) {
      return v.trim();
    }
  }

  return null;
}

function toFiniteNumber(value: unknown, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function stripFileExtension(filename: string): string {
  return filename.replace(/\.[^./\\]+$/, '');
}

/**
 * Normalizes VLC's 0..512 volume scale (where 256 = 100%) to a 0..200 percentage.
 */
export function normalizeVlcVolume(rawVolume: unknown): number {
  const numeric = toFiniteNumber(rawVolume, 256);
  const percent = Math.round((numeric / 256) * 100);
  return clamp(percent, 0, 200);
}

/**
 * Converts a 0..200 volume percentage to VLC's 0..512 integer scale.
 */
export function percentToVlcVolume(volumePercent: number): number {
  const clamped = clamp(volumePercent, 0, 200);
  return Math.round((clamped / 100) * 256);
}

function parsePlaybackState(rawState: unknown): VlcPlaybackState {
  if (rawState === 'playing' || rawState === 'paused' || rawState === 'stopped') {
    return rawState;
  }
  return 'stopped';
}

function buildTrackName(
  streamId: number,
  kind: 'audio' | 'subtitle',
  streamInfo: Record<string, unknown>,
  language: string | null
): string {
  const description =
    getStringField(streamInfo, 'Description') ??
    getStringField(streamInfo, 'Descripción') ??
    getStringField(streamInfo, 'Descripcion') ??
    getStringField(streamInfo, 'Title') ??
    getStringField(streamInfo, 'Título') ??
    getStringField(streamInfo, 'Titulo');
  const codec =
    getStringField(streamInfo, 'Codec') ??
    getStringField(streamInfo, 'Códec');
  const channels =
    getStringField(streamInfo, 'Channels') ??
    getStringField(streamInfo, 'Canales');

  const parts: string[] = [];
  if (language) {
    parts.push(language);
  }
  if (description && description.toLowerCase() !== language?.toLowerCase()) {
    parts.push(description);
  } else if (kind === 'audio') {
    const technical = [codec, channels].filter(Boolean).join(' · ');
    if (technical) {
      parts.push(technical);
    }
  } else if (codec) {
    parts.push(codec);
  }

  if (parts.length > 0) {
    return parts.join(' — ');
  }

  return kind === 'audio' ? `Audio #${streamId}` : `Subtítulo #${streamId}`;
}

function isSubtitleStreamType(typeValue: string | undefined): boolean {
  if (!typeValue) {
    return false;
  }
  const normalized = typeValue.trim();
  return (
    normalized.startsWith('subtit') ||
    normalized.includes('subtit') ||
    normalized === 'spu' ||
    normalized.startsWith('spu ') ||
    normalized.includes('subpicture') ||
    normalized === 'text' ||
    normalized === 'texto' ||
    normalized.startsWith('text ') ||
    normalized.startsWith('texto ')
  );
}

const ACTIVE_AUDIO_DECODE_KEYS = new Set([
  'decoded_channels',
  'decoded channels',
  'formato_decodificado',
  'formato decodificado',
  'decoded_format',
  'decoded format',
  'decoded_bits_per_sample',
  'decoded bits per sample',
]);

function hasActiveAudioDecodingFields(
  streamInfo: Record<string, unknown>
): boolean {
  for (const [key, value] of Object.entries(streamInfo)) {
    if (!ACTIVE_AUDIO_DECODE_KEYS.has(key.trim().toLowerCase())) {
      continue;
    }
    if (typeof value === 'string' && value.trim().length > 0) {
      return true;
    }
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      return true;
    }
  }
  return false;
}

function isStreamSelected(
  streamId: number,
  streamInfo: Record<string, unknown>,
  explicitSelectedId: number | null | undefined,
  rawSelectedId: number | undefined
): boolean {
  if (explicitSelectedId !== undefined && explicitSelectedId !== null) {
    return streamId === explicitSelectedId;
  }
  if (typeof rawSelectedId === 'number' && Number.isFinite(rawSelectedId)) {
    return streamId === rawSelectedId;
  }
  const selectedField = streamInfo.Selected ?? streamInfo.selected;
  return selectedField === true || selectedField === 'true' || selectedField === 1;
}

/**
 * Builds a clean disconnected/idle status object when VLC HTTP API is not reachable.
 */
export function buildDisconnectedVlcStatus(): VlcPlaybackStatus {
  return {
    connected: true,
    vlcRunning: false,
    state: 'stopped',
    title: null,
    filename: null,
    timeSeconds: 0,
    durationSeconds: 0,
    position: 0,
    volume: 100,
    muted: false,
    fullscreen: false,
    rate: 1,
    audioDelaySeconds: 0,
    subtitleDelaySeconds: 0,
    audioTracks: [],
    subtitleTracks: [],
    matchedTmdbId: null,
  };
}

/**
 * Maps VLC's `/requests/status.json` payload to CineShelf's `VlcPlaybackStatus`.
 */
export function parseVlcStatus(
  raw: RawVlcStatusJson,
  options?: ParseVlcStatusOptions
): VlcPlaybackStatus {
  const categories = raw.information?.category ?? {};
  const meta = categories.meta;

  const filename = getStringField(meta, 'filename');
  const metaTitle = getStringField(meta, 'title');
  const title = metaTitle ?? (filename ? stripFileExtension(filename) : null);

  const timeSeconds = Math.max(0, Math.floor(toFiniteNumber(raw.time, 0)));
  const durationSeconds = Math.max(0, Math.floor(toFiniteNumber(raw.length, 0)));
  const position = clamp(toFiniteNumber(raw.position, 0), 0, 1);
  const volume = normalizeVlcVolume(raw.volume);
  const muted = volume === 0;
  const fullscreen = Boolean(raw.fullscreen);
  const rate = toFiniteNumber(raw.rate, 1);
  const audioDelaySeconds = toFiniteNumber(raw.audiodelay, 0);
  const subtitleDelaySeconds = toFiniteNumber(raw.subtitledelay, 0);

  const audioTracks: VlcTrack[] = [];
  const subtitleTracks: VlcTrack[] = [];
  const decodedAudioTrackIds = new Set<number>();

  for (const [key, streamObj] of Object.entries(categories)) {
    if (!streamObj || typeof streamObj !== 'object' || key.toLowerCase() === 'meta') {
      continue;
    }

    const match = STREAM_KEY_PATTERN.exec(key);
    if (!match) {
      continue;
    }

    const streamId = Number(match[1]);
    if (!Number.isFinite(streamId)) {
      continue;
    }

    const rawType =
      getStringField(streamObj, 'Type') ?? getStringField(streamObj, 'Tipo');
    const typeValue = rawType
      ? rawType
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
      : undefined;
    if (typeValue === 'audio' || typeValue === 'sonido') {
      const language =
        getStringField(streamObj, 'Language') ?? getStringField(streamObj, 'Idioma');
      if (hasActiveAudioDecodingFields(streamObj)) {
        decodedAudioTrackIds.add(streamId);
      }
      audioTracks.push({
        id: streamId,
        name: buildTrackName(streamId, 'audio', streamObj, language),
        language,
        selected: isStreamSelected(
          streamId,
          streamObj,
          options?.selectedAudioTrackId,
          raw.audio_track
        ),
      });
    } else if (isSubtitleStreamType(typeValue)) {
      const language =
        getStringField(streamObj, 'Language') ?? getStringField(streamObj, 'Idioma');
      subtitleTracks.push({
        id: streamId,
        name: buildTrackName(streamId, 'subtitle', streamObj, language),
        language,
        selected: isStreamSelected(
          streamId,
          streamObj,
          options?.selectedSubtitleTrackId,
          raw.subtitle_track
        ),
      });
    }
  }

  audioTracks.sort((a, b) => a.id - b.id);
  subtitleTracks.sort((a, b) => a.id - b.id);

  const state = parsePlaybackState(raw.state);
  const hasExplicitAudioSelection =
    (options?.selectedAudioTrackId !== undefined &&
      options.selectedAudioTrackId !== null) ||
    (typeof raw.audio_track === 'number' && Number.isFinite(raw.audio_track));

  if (!hasExplicitAudioSelection && !audioTracks.some((track) => track.selected)) {
    const decodedTrack = audioTracks.find((track) =>
      decodedAudioTrackIds.has(track.id)
    );
    if (decodedTrack) {
      decodedTrack.selected = true;
    } else if (state === 'playing' || state === 'paused') {
      const firstAudioTrack = audioTracks[0];
      if (firstAudioTrack) {
        firstAudioTrack.selected = true;
      }
    }
  }

  return {
    connected: true,
    vlcRunning: true,
    state,
    title,
    filename,
    timeSeconds,
    durationSeconds,
    position,
    volume,
    muted,
    fullscreen,
    rate: rate > 0 ? rate : 1,
    audioDelaySeconds,
    subtitleDelaySeconds,
    audioTracks,
    subtitleTracks,
    matchedTmdbId: options?.matchedTmdbId ?? null,
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Terminates `vlc.exe` on Windows via `taskkill /IM vlc.exe /F`.
 * Ignores exit code 128 ("process not found") since VLC is already closed.
 */
export async function killVlcProcess(): Promise<void> {
  if (process.platform !== 'win32') {
    return;
  }

  try {
    await execFileAsync('taskkill.exe', ['/IM', 'vlc.exe', '/F'], {
      windowsHide: true,
      timeout: 5000,
    });
  } catch (err) {
    const exitCode =
      err && typeof err === 'object' && 'code' in err
        ? (err as { code?: unknown }).code
        : undefined;
    if (exitCode === 128) {
      return;
    }

    const stderr =
      err &&
      typeof err === 'object' &&
      'stderr' in err &&
      typeof (err as { stderr?: unknown }).stderr === 'string'
        ? (err as { stderr: string }).stderr
        : '';
    if (/not found|no se encontr[oó]/i.test(stderr)) {
      return;
    }

    throw err;
  }
}

/**
 * PowerShell script that brings VLC's main window to the foreground on Windows.
 *
 * Why this is needed: Windows' foreground lock only lets a process call
 * SetForegroundWindow() if it (or its parent) owns the foreground or received the
 * last input event. vlc-remote runs hidden in the background (iniciar-oculto.vbs),
 * so VLC is created without activation rights and opens behind other windows.
 *
 * The script (1) injects an empty SendInput() event so this helper becomes the
 * "last input" process, (2) attaches its input queue to the current foreground
 * thread, (3) raises + activates VLC, falling back to the Alt-key trick, and
 * (4) verifies GetForegroundWindow() === VLC MainWindowHandle, retrying if needed.
 * It prints `VLC_FOCUS_OK ...` or `VLC_FOCUS_FAIL ...` on stdout.
 *
 * It is passed via -EncodedCommand (UTF-16LE base64) so no argument quoting can
 * corrupt it (the previous inline -Command version failed to parse Add-Type).
 */
export function buildVlcForegroundScript(targetPid?: number | null): string {
  const pid =
    typeof targetPid === 'number' && Number.isInteger(targetPid) && targetPid > 0
      ? targetPid
      : 0;

  return `$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$targetPid = ${pid}
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class CineShelfVlcFocus {
  [StructLayout(LayoutKind.Sequential)]
  struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)]
  struct INPUT { public uint type; public MOUSEINPUT mi; }
  [DllImport("user32.dll")] static extern uint SendInput(uint nInputs, INPUT[] inputs, int cbSize);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hWnd, int nIndex);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool attach);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();

  public static IntPtr Foreground() { return GetForegroundWindow(); }

  public static bool Activate(IntPtr h, bool useAltKey) {
    if (IsIconic(h)) { ShowWindow(h, 9); }
    IntPtr fg = GetForegroundWindow();
    if (fg == h) { return true; }
    uint ignored;
    uint self = GetCurrentThreadId();
    uint fgThread = fg == IntPtr.Zero ? 0 : GetWindowThreadProcessId(fg, out ignored);
    uint targetThread = GetWindowThreadProcessId(h, out ignored);
    bool attachedFg = fgThread != 0 && fgThread != self && AttachThreadInput(self, fgThread, true);
    bool attachedTarget = targetThread != 0 && targetThread != self && targetThread != fgThread && AttachThreadInput(self, targetThread, true);
    try {
      INPUT[] empty = new INPUT[1];
      SendInput(1, empty, Marshal.SizeOf(typeof(INPUT)));
      if (useAltKey) { keybd_event(0x12, 0, 0, UIntPtr.Zero); }
      bool wasTopmost = (GetWindowLong(h, -20) & 0x8) != 0;
      if (!wasTopmost) {
        SetWindowPos(h, new IntPtr(-1), 0, 0, 0, 0, 0x0043);
        SetWindowPos(h, new IntPtr(-2), 0, 0, 0, 0, 0x0043);
      }
      BringWindowToTop(h);
      bool result = SetForegroundWindow(h);
      if (useAltKey) { keybd_event(0x12, 0, 2, UIntPtr.Zero); }
      return result;
    } finally {
      if (attachedTarget) { AttachThreadInput(self, targetThread, false); }
      if (attachedFg) { AttachThreadInput(self, fgThread, false); }
    }
  }
}
"@

function Get-VlcWindowProcess {
  $candidates = @()
  if ($targetPid -gt 0) { $candidates += @(Get-Process -Id $targetPid -ErrorAction SilentlyContinue) }
  $candidates += @(Get-Process -Name vlc -ErrorAction SilentlyContinue)
  foreach ($candidate in $candidates) {
    $candidate.Refresh()
    if ($candidate.MainWindowHandle -ne [IntPtr]::Zero) { return $candidate }
  }
  return $null
}

$vlc = $null
for ($i = 0; $i -lt 50 -and -not $vlc; $i++) {
  $vlc = Get-VlcWindowProcess
  if (-not $vlc) { Start-Sleep -Milliseconds 150 }
}
if (-not $vlc) { Write-Output 'VLC_FOCUS_NOWINDOW'; exit 2 }

$ok = $false
$attempt = 0
for ($attempt = 1; $attempt -le 8; $attempt++) {
  $vlc = Get-VlcWindowProcess
  if (-not $vlc) { Start-Sleep -Milliseconds 200; continue }
  [void][CineShelfVlcFocus]::Activate($vlc.MainWindowHandle, $attempt -gt 3)
  Start-Sleep -Milliseconds 250
  $vlc = Get-VlcWindowProcess
  if ($vlc -and [CineShelfVlcFocus]::Foreground() -eq $vlc.MainWindowHandle) { $ok = $true; break }
}

$fg = [CineShelfVlcFocus]::Foreground()
if ($ok) {
  Write-Output ('VLC_FOCUS_OK pid=' + $vlc.Id + ' hwnd=' + $vlc.MainWindowHandle + ' attempt=' + $attempt)
  exit 0
}
$hwnd = if ($vlc) { $vlc.MainWindowHandle } else { 0 }
Write-Output ('VLC_FOCUS_FAIL hwnd=' + $hwnd + ' foreground=' + $fg)
exit 1
`;
}

/**
 * Encodes a PowerShell script for `powershell.exe -EncodedCommand` (UTF-16LE base64).
 */
export function encodePowerShellCommand(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64');
}

function bringVlcWindowToFront(targetPid?: number | null): void {
  if (process.platform !== 'win32') {
    return;
  }

  try {
    const helper = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-WindowStyle',
        'Hidden',
        '-EncodedCommand',
        encodePowerShellCommand(buildVlcForegroundScript(targetPid)),
      ],
      { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
    );

    let output = '';
    let errorOutput = '';
    helper.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString();
    });
    helper.stderr?.on('data', (chunk: Buffer) => {
      errorOutput += chunk.toString();
    });
    helper.on('error', () => {
      // Best-effort foreground focus on Windows
    });
    helper.on('close', (code) => {
      const line = output.trim().split(/\r?\n/).pop() ?? '';
      if (code === 0) {
        console.log(`[vlc] Ventana de VLC en primer plano (${line}).`);
      } else {
        console.warn(
          `[vlc] No se pudo poner VLC en primer plano (código ${code}): ${line || errorOutput.trim()}`
        );
      }
    });
  } catch {
    // Best-effort foreground focus on Windows
  }
}

export class VlcClient {
  private readonly vlcPath: string;
  private readonly httpPort: number;
  private readonly httpPassword: string;
  private readonly baseUrl: string;
  private readonly authHeader: string;
  private readonly requestTimeoutMs: number;
  private readonly launchTimeoutMs: number;
  private readonly closeWaitMs: number;
  private readonly killProcess: () => Promise<void>;

  private lastNonZeroVolume = 100;
  private lastFilename: string | null = null;
  private selectedAudioTrackId: number | null = null;
  private selectedSubtitleTrackId: number | null = null;

  constructor(config: VlcClientConfig) {
    this.vlcPath = config.vlcPath;
    this.httpPort = config.httpPort;
    this.httpPassword = config.httpPassword;
    const host = config.host ?? '127.0.0.1';
    this.baseUrl = `http://${host}:${this.httpPort}`;
    this.authHeader = `Basic ${Buffer.from(`:${this.httpPassword}`).toString('base64')}`;
    this.requestTimeoutMs = config.requestTimeoutMs ?? 3000;
    this.launchTimeoutMs = config.launchTimeoutMs ?? 3500;
    this.closeWaitMs = config.closeWaitMs ?? 250;
    this.killProcess = config.killVlcProcess ?? killVlcProcess;
  }

  private async fetchRawStatus(
    params?: Record<string, string | number>
  ): Promise<RawVlcStatusJson> {
    const url = new URL('/requests/status.json', this.baseUrl);
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        url.searchParams.set(key, String(value));
      }
    }

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: this.authHeader,
      },
      signal: AbortSignal.timeout(this.requestTimeoutMs),
    });

    if (response.status === 401) {
      throw new Error(
        'VLC rechazó la autenticación HTTP (401). Verifica VLC_HTTP_PASSWORD.'
      );
    }

    if (!response.ok) {
      throw new Error(`VLC devolvió HTTP ${response.status}`);
    }

    return (await response.json()) as RawVlcStatusJson;
  }

  private resetTrackMemory(): void {
    this.lastFilename = null;
    this.selectedAudioTrackId = null;
    this.selectedSubtitleTrackId = null;
  }

  private syncTrackMemory(raw: RawVlcStatusJson): void {
    const currentFilename = getStringField(raw.information?.category?.meta, 'filename');
    if (currentFilename !== this.lastFilename) {
      this.lastFilename = currentFilename;
      this.selectedAudioTrackId = null;
      this.selectedSubtitleTrackId = null;
    }

    const normalizedVol = normalizeVlcVolume(raw.volume);
    if (normalizedVol > 0) {
      this.lastNonZeroVolume = normalizedVol;
    }
  }

  async isRunning(): Promise<boolean> {
    try {
      await this.fetchRawStatus();
      return true;
    } catch {
      return false;
    }
  }

  async getStatus(): Promise<VlcPlaybackStatus> {
    try {
      const raw = await this.fetchRawStatus();
      this.syncTrackMemory(raw);
      return parseVlcStatus(raw, {
        selectedAudioTrackId: this.selectedAudioTrackId,
        selectedSubtitleTrackId: this.selectedSubtitleTrackId,
      });
    } catch (err) {
      if (err instanceof Error && err.message.includes('(401)')) {
        throw err;
      }
      return buildDisconnectedVlcStatus();
    }
  }

  private async launchVlcWithFile(
    filePath: string,
    fullscreen: boolean
  ): Promise<VlcPlaybackStatus> {
    const args = [
      '--extraintf',
      'http',
      '--http-port',
      String(this.httpPort),
      '--http-password',
      this.httpPassword,
    ];

    if (fullscreen) {
      args.push('--fullscreen');
    }

    args.push(filePath);

    const child = spawn(this.vlcPath, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();

    this.selectedAudioTrackId = null;
    this.selectedSubtitleTrackId = null;

    const deadline = Date.now() + this.launchTimeoutMs;
    while (Date.now() < deadline) {
      await delay(250);
      try {
        const raw = await this.fetchRawStatus();
        this.syncTrackMemory(raw);
        bringVlcWindowToFront(child.pid);
        return parseVlcStatus(raw);
      } catch {
        // VLC is still starting up
      }
    }

    return buildDisconnectedVlcStatus();
  }

  async playFile(filePath: string, fullscreen = true): Promise<VlcPlaybackStatus> {
    const running = await this.isRunning();
    if (!running) {
      return this.launchVlcWithFile(filePath, fullscreen);
    }

    const fileUri = pathToFileURL(filePath).href;
    let raw = await this.fetchRawStatus({
      command: 'in_play',
      input: fileUri,
    });
    bringVlcWindowToFront();

    this.selectedAudioTrackId = null;
    this.selectedSubtitleTrackId = null;

    if (fullscreen && !Boolean(raw.fullscreen)) {
      raw = await this.fetchRawStatus({ command: 'fullscreen' });
    }

    this.syncTrackMemory(raw);
    return parseVlcStatus(raw);
  }

  async closeVlc(): Promise<VlcPlaybackStatus> {
    this.resetTrackMemory();

    let httpQuitAttempted = false;
    try {
      await this.fetchRawStatus({ command: 'quit' });
      httpQuitAttempted = true;
    } catch {
      // VLC may close the connection immediately on quit, or HTTP may not be reachable
    }

    if (httpQuitAttempted && this.closeWaitMs > 0) {
      await delay(this.closeWaitMs);
    }

    const stillRunning = await this.isRunning();
    if (stillRunning || !httpQuitAttempted) {
      await this.killProcess();
      const deadline = Date.now() + Math.max(this.closeWaitMs * 6, 1500);
      const pollStepMs = Math.max(10, Math.min(150, this.closeWaitMs));
      while (Date.now() < deadline) {
        if (!(await this.isRunning())) {
          break;
        }
        await delay(pollStepMs);
      }
    }

    this.resetTrackMemory();
    return buildDisconnectedVlcStatus();
  }

  async executeCommand(command: VlcCommandRequest): Promise<VlcPlaybackStatus> {
    if (command.action === 'play_file') {
      return this.playFile(command.path, command.fullscreen ?? true);
    }

    if (command.action === 'close_vlc') {
      return this.closeVlc();
    }

    const currentStatus = await this.getStatus();
    if (!currentStatus.vlcRunning) {
      throw new Error('VLC no está en ejecución en este momento.');
    }

    let raw: RawVlcStatusJson;

    switch (command.action) {
      case 'play':
        raw = await this.fetchRawStatus({
          command: currentStatus.state === 'paused' ? 'pl_forceresume' : 'pl_play',
        });
        break;

      case 'pause':
        raw = await this.fetchRawStatus({ command: 'pl_forcepause' });
        break;

      case 'toggle_pause':
        raw = await this.fetchRawStatus({ command: 'pl_pause' });
        break;

      case 'stop':
        raw = await this.fetchRawStatus({ command: 'pl_stop' });
        break;

      case 'seek': {
        const rounded = Math.round(command.seconds);
        const val = command.relative
          ? rounded >= 0
            ? `+${rounded}`
            : `${rounded}`
          : String(Math.max(0, rounded));
        raw = await this.fetchRawStatus({ command: 'seek', val });
        break;
      }

      case 'seek_position': {
        const clampedPos = clamp(command.position, 0, 1);
        const val =
          currentStatus.durationSeconds > 0
            ? String(Math.round(clampedPos * currentStatus.durationSeconds))
            : `${Math.round(clampedPos * 100)}%`;
        raw = await this.fetchRawStatus({ command: 'seek', val });
        break;
      }

      case 'set_volume': {
        const clampedVol = clamp(Math.round(command.volume), 0, 200);
        if (clampedVol > 0) {
          this.lastNonZeroVolume = clampedVol;
        }
        raw = await this.fetchRawStatus({
          command: 'volume',
          val: percentToVlcVolume(clampedVol),
        });
        break;
      }

      case 'toggle_mute': {
        if (currentStatus.muted || currentStatus.volume === 0) {
          const restoreVol = this.lastNonZeroVolume > 0 ? this.lastNonZeroVolume : 100;
          raw = await this.fetchRawStatus({
            command: 'volume',
            val: percentToVlcVolume(restoreVol),
          });
        } else {
          this.lastNonZeroVolume = currentStatus.volume;
          raw = await this.fetchRawStatus({ command: 'volume', val: 0 });
        }
        break;
      }

      case 'set_mute': {
        if (command.muted) {
          if (currentStatus.volume > 0) {
            this.lastNonZeroVolume = currentStatus.volume;
          }
          raw = await this.fetchRawStatus({ command: 'volume', val: 0 });
        } else if (currentStatus.volume === 0) {
          const restoreVol = this.lastNonZeroVolume > 0 ? this.lastNonZeroVolume : 100;
          raw = await this.fetchRawStatus({
            command: 'volume',
            val: percentToVlcVolume(restoreVol),
          });
        } else {
          raw = await this.fetchRawStatus();
        }
        break;
      }

      case 'toggle_fullscreen':
        raw = await this.fetchRawStatus({ command: 'fullscreen' });
        break;

      case 'set_fullscreen':
        if (currentStatus.fullscreen !== command.fullscreen) {
          raw = await this.fetchRawStatus({ command: 'fullscreen' });
        } else {
          raw = await this.fetchRawStatus();
        }
        break;

      case 'set_rate': {
        const clampedRate = clamp(command.rate, 0.25, 4);
        raw = await this.fetchRawStatus({ command: 'rate', val: clampedRate });
        break;
      }

      case 'set_audio_track':
        this.selectedAudioTrackId = command.trackId;
        raw = await this.fetchRawStatus({
          command: 'audio_track',
          val: command.trackId,
        });
        break;

      case 'set_subtitle_track':
        this.selectedSubtitleTrackId = command.trackId;
        raw = await this.fetchRawStatus({
          command: 'subtitle_track',
          val: command.trackId,
        });
        break;

      case 'add_subtitle':
        this.selectedSubtitleTrackId = null;
        raw = await this.fetchRawStatus({
          command: 'addsubtitle',
          val: command.path,
        });
        break;

      case 'set_audio_delay':
        raw = await this.fetchRawStatus({
          command: 'audiodelay',
          val: command.seconds,
        });
        break;

      case 'set_subtitle_delay':
        raw = await this.fetchRawStatus({
          command: 'subdelay',
          val: command.seconds,
        });
        break;
    }

    this.syncTrackMemory(raw);
    return parseVlcStatus(raw, {
      selectedAudioTrackId: this.selectedAudioTrackId,
      selectedSubtitleTrackId: this.selectedSubtitleTrackId,
    });
  }
}
