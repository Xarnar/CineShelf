import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  DownloadStatus,
  LocalDirectoryEntry,
  LocalDirectoryListing,
  LocalMediaFile,
  MatchedMovieMedia,
  UserMovieWithDetails,
} from '@cineshelf/shared';
import { findMatchingMovie } from '@cineshelf/shared/media/matcher';

export const VIDEO_EXTENSIONS = new Set([
  '.mkv',
  '.mp4',
  '.avi',
  '.mov',
  '.m4v',
  '.wmv',
  '.ts',
]);

export const SUBTITLE_EXTENSIONS = new Set(['.srt', '.ass', '.sub', '.vtt']);

const IGNORED_DIRECTORY_NAMES = new Set([
  '$recycle.bin',
  'system volume information',
  'node_modules',
  '.git',
]);

const SUBTITLE_SUBFOLDER_NAMES = new Set(['subs', 'subtitles', 'subtitulos']);

export class MediaPathAccessError extends Error {
  readonly statusCode = 403;

  constructor(message: string) {
    super(message);
    this.name = 'MediaPathAccessError';
  }
}

export function isVideoFile(filePath: string): boolean {
  return VIDEO_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

export function isSubtitleFile(filePath: string): boolean {
  return SUBTITLE_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

function getPathModule(platform: NodeJS.Platform): typeof path.win32 | typeof path.posix {
  return platform === 'win32' ? path.win32 : path.posix;
}

/**
 * Parses and normalizes configured `MEDIA_DIRS` entries (separated by `;` in `.env`).
 */
export function normalizeMediaDirs(
  dirs: string[],
  platform: NodeJS.Platform = process.platform
): string[] {
  const pathMod = getPathModule(platform);
  const seen = new Set<string>();
  const result: string[] = [];

  for (const rawDir of dirs) {
    const trimmed = rawDir.trim();
    if (!trimmed || trimmed.includes('\0')) {
      continue;
    }
    const resolved = pathMod.resolve(trimmed);
    const dedupeKey = platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      result.push(resolved);
    }
  }

  return result;
}

/**
 * Strictly validates that `targetPath` is inside (or equal to) at least one allowed root
 * in `mediaDirs`, preventing path traversal (`..`), sibling prefix bypasses and null bytes.
 */
export function isPathInsideMediaDirs(
  targetPath: string,
  mediaDirs: string[],
  platform: NodeJS.Platform = process.platform
): boolean {
  if (!targetPath || targetPath.trim().length === 0 || targetPath.includes('\0')) {
    return false;
  }

  const normalizedRoots = normalizeMediaDirs(mediaDirs, platform);
  if (normalizedRoots.length === 0) {
    return false;
  }

  const pathMod = getPathModule(platform);
  const resolvedTarget = pathMod.resolve(targetPath.trim());
  const compareTarget =
    platform === 'win32' ? resolvedTarget.toLowerCase() : resolvedTarget;

  for (const root of normalizedRoots) {
    const compareRoot = platform === 'win32' ? root.toLowerCase() : root;
    if (compareTarget === compareRoot) {
      return true;
    }

    const rootWithSep = compareRoot.endsWith(pathMod.sep)
      ? compareRoot
      : `${compareRoot}${pathMod.sep}`;

    if (compareTarget.startsWith(rootWithSep)) {
      return true;
    }
  }

  return false;
}

/**
 * Resolves `targetPath` and throws `MediaPathAccessError` (403) if outside `mediaDirs`.
 */
export function assertPathInMediaDirs(
  targetPath: string,
  mediaDirs: string[],
  platform: NodeJS.Platform = process.platform
): string {
  if (!isPathInsideMediaDirs(targetPath, mediaDirs, platform)) {
    throw new MediaPathAccessError(
      'Acceso denegado: la ruta solicitada está fuera de MEDIA_DIRS.'
    );
  }
  const pathMod = getPathModule(platform);
  return pathMod.resolve(targetPath.trim());
}

function makeFileId(filePath: string): string {
  return crypto.createHash('sha1').update(filePath.toLowerCase()).digest('hex').slice(0, 16);
}

function computeRelativePath(filePath: string, mediaDirs: string[]): string {
  const lowerTarget = filePath.toLowerCase();
  for (const root of mediaDirs) {
    const lowerRoot = root.toLowerCase();
    const prefix = lowerRoot.endsWith(path.sep) ? lowerRoot : `${lowerRoot}${path.sep}`;
    if (lowerTarget.startsWith(prefix)) {
      return path.relative(root, filePath);
    }
  }
  return path.basename(filePath);
}

async function collectSubtitlesInSubfolders(dirPath: string): Promise<string[]> {
  const subtitles: string[] = [];
  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return subtitles;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    if (!SUBTITLE_SUBFOLDER_NAMES.has(entry.name.toLowerCase())) {
      continue;
    }

    const subDir = path.join(dirPath, entry.name);
    try {
      const subEntries = await fs.readdir(subDir, { withFileTypes: true });
      for (const subEntry of subEntries) {
        if (subEntry.isFile() && isSubtitleFile(subEntry.name)) {
          subtitles.push(path.join(subDir, subEntry.name));
        }
      }
    } catch {
      // Ignore unreadable subtitle subfolder
    }
  }

  return subtitles;
}

async function scanDirectoryRecursive(
  dirPath: string,
  mediaDirs: string[],
  results: LocalMediaFile[]
): Promise<void> {
  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return;
  }

  const videoEntries: string[] = [];
  const localSubtitles: string[] = [];
  const subdirs: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED_DIRECTORY_NAMES.has(entry.name.toLowerCase())) {
        subdirs.push(fullPath);
      }
      continue;
    }

    if (!entry.isFile()) {
      continue;
    }

    if (isVideoFile(entry.name)) {
      videoEntries.push(fullPath);
    } else if (isSubtitleFile(entry.name)) {
      localSubtitles.push(fullPath);
    }
  }

  if (videoEntries.length > 0) {
    const subfolderSubtitles = await collectSubtitlesInSubfolders(dirPath);
    const allSubtitles = [...localSubtitles, ...subfolderSubtitles].sort((a, b) =>
      a.localeCompare(b)
    );

    for (const videoPath of videoEntries) {
      try {
        const stat = await fs.stat(videoPath);
        results.push({
          id: makeFileId(videoPath),
          name: path.basename(videoPath),
          path: videoPath,
          relativePath: computeRelativePath(videoPath, mediaDirs),
          directory: dirPath,
          extension: path.extname(videoPath).toLowerCase(),
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          subtitleFiles: allSubtitles,
        });
      } catch {
        // Skip files that disappeared or cannot be stat'd
      }
    }
  }

  for (const subdir of subdirs) {
    await scanDirectoryRecursive(subdir, mediaDirs, results);
  }
}

export interface MediaLibraryConfig {
  mediaDirs: string[];
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  cineshelfEmail?: string;
  cineshelfPassword?: string;
  cacheTtlMs?: number;
}

export class MediaLibraryService {
  readonly mediaDirs: string[];
  private readonly supabaseConfig: {
    url: string;
    anonKey: string;
    email: string;
    password: string;
  } | null;
  private readonly cacheTtlMs: number;

  private supabase: SupabaseClient | null = null;
  private userId: string | null = null;
  private cachedLibrary: UserMovieWithDetails[] = [];
  private cachedMatched: MatchedMovieMedia[] = [];
  private lastRefreshedAt = 0;
  private refreshPromise: Promise<MatchedMovieMedia[]> | null = null;

  constructor(config: MediaLibraryConfig) {
    this.mediaDirs = normalizeMediaDirs(config.mediaDirs);
    this.cacheTtlMs = config.cacheTtlMs ?? 60_000;

    if (
      config.supabaseUrl &&
      config.supabaseAnonKey &&
      config.cineshelfEmail &&
      config.cineshelfPassword
    ) {
      this.supabaseConfig = {
        url: config.supabaseUrl,
        anonKey: config.supabaseAnonKey,
        email: config.cineshelfEmail,
        password: config.cineshelfPassword,
      };
    } else {
      this.supabaseConfig = null;
    }
  }

  async init(): Promise<void> {
    if (!this.supabaseConfig) {
      console.warn(
        '[WARN] Credenciales de Supabase no configuradas; el emparejamiento de biblioteca permanecerá vacío.'
      );
      return;
    }

    this.supabase = createClient(
      this.supabaseConfig.url,
      this.supabaseConfig.anonKey,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: true,
        },
      }
    );

    const { data, error } = await this.supabase.auth.signInWithPassword({
      email: this.supabaseConfig.email,
      password: this.supabaseConfig.password,
    });

    if (error || !data.user) {
      throw new Error(
        `Error al iniciar sesión en Supabase: ${error?.message ?? 'usuario no devuelto'}`
      );
    }

    this.userId = data.user.id;
    console.log(
      `Sesión iniciada en Supabase como ${data.user.email ?? this.userId}.`
    );

    if (this.mediaDirs.length > 0) {
      void this.refreshMatchedLibrary().catch((err) => {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(
          `[WARN] No se pudo precargar la biblioteca local al iniciar: ${message}`
        );
      });
    }
  }

  assertSafePath(targetPath: string): string {
    return assertPathInMediaDirs(targetPath, this.mediaDirs);
  }

  async scanAllVideoFiles(): Promise<LocalMediaFile[]> {
    const files: LocalMediaFile[] = [];
    for (const root of this.mediaDirs) {
      await scanDirectoryRecursive(root, this.mediaDirs, files);
    }
    return files;
  }

  private async fetchSupabaseLibrary(): Promise<UserMovieWithDetails[]> {
    if (!this.supabase || !this.userId) {
      return [];
    }

    const { data, error } = await this.supabase
      .from('user_movies')
      .select('*, movie:movies(*)')
      .eq('user_id', this.userId);

    if (error) {
      throw new Error(`Error al consultar biblioteca en Supabase: ${error.message}`);
    }

    return (data ?? []).filter(
      (row): row is UserMovieWithDetails =>
        row !== null &&
        typeof row === 'object' &&
        'movie' in row &&
        row.movie !== null
    );
  }

  private refreshMatchedLibrary(): Promise<MatchedMovieMedia[]> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    const promise = (async () => {
      const [library, videoFiles] = await Promise.all([
        this.fetchSupabaseLibrary(),
        this.scanAllVideoFiles(),
      ]);

      this.cachedLibrary = library;

      const matchedByTmdb = new Map<number, MatchedMovieMedia>();

      for (const file of videoFiles) {
        if (/\bsample\b/i.test(file.name) && file.sizeBytes < 100 * 1024 * 1024) {
          continue;
        }

        let matched = findMatchingMovie(file.name, library);
        if (!matched) {
          const parentDirName = path.basename(file.directory);
          if (parentDirName) {
            matched = findMatchingMovie(parentDirName, library);
          }
        }

        if (!matched) {
          continue;
        }

        const existing = matchedByTmdb.get(matched.tmdb_id);
        if (existing && existing.file.sizeBytes >= file.sizeBytes) {
          continue;
        }

        matchedByTmdb.set(matched.tmdb_id, {
          tmdbId: matched.tmdb_id,
          userMovieId: matched.id,
          title: matched.movie.title,
          originalTitle: matched.movie.original_title,
          releaseYear: matched.movie.release_year,
          posterPath: matched.movie.poster_path,
          file,
        });
      }

      this.cachedMatched = Array.from(matchedByTmdb.values()).sort((a, b) =>
        a.title.localeCompare(b.title, 'es')
      );
      this.lastRefreshedAt = Date.now();

      return this.cachedMatched;
    })().finally(() => {
      this.refreshPromise = null;
    });

    this.refreshPromise = promise;
    return promise;
  }

  async getMatchedLibrary(forceRefresh = false): Promise<MatchedMovieMedia[]> {
    if (forceRefresh) {
      return this.refreshMatchedLibrary();
    }

    if (this.lastRefreshedAt > 0) {
      const isStale = Date.now() - this.lastRefreshedAt >= this.cacheTtlMs;
      if (isStale && !this.refreshPromise) {
        void this.refreshMatchedLibrary().catch((err) => {
          const message = err instanceof Error ? err.message : String(err);
          console.warn(
            `[WARN] Error al refrescar la biblioteca local en segundo plano: ${message}`
          );
        });
      }
      return this.cachedMatched;
    }

    return this.refreshMatchedLibrary();
  }

  async findCachedMatchByTmdbId(
    tmdbId: number,
    forceRefresh = false
  ): Promise<MatchedMovieMedia | null> {
    const matched = await this.getMatchedLibrary(forceRefresh);
    return matched.find((item) => item.tmdbId === tmdbId) ?? null;
  }

  async findMatchedByTmdbId(tmdbId: number): Promise<MatchedMovieMedia | null> {
    const matched = await this.getMatchedLibrary(false);
    const found = matched.find((item) => item.tmdbId === tmdbId);
    if (found) {
      return found;
    }

    const refreshed = await this.getMatchedLibrary(true);
    return refreshed.find((item) => item.tmdbId === tmdbId) ?? null;
  }

  async getLoadedLibrary(): Promise<UserMovieWithDetails[]> {
    if (this.cachedLibrary.length === 0 && this.supabase && this.userId) {
      try {
        this.cachedLibrary = await this.fetchSupabaseLibrary();
      } catch {
        return [];
      }
    }
    return this.cachedLibrary;
  }

  hasSupabaseAuth(): boolean {
    return Boolean(this.supabase && this.userId);
  }

  async refreshSupabaseLibrary(): Promise<UserMovieWithDetails[]> {
    if (!this.supabase || !this.userId) {
      return [];
    }
    this.cachedLibrary = await this.fetchSupabaseLibrary();
    return this.cachedLibrary;
  }

  async updateMovieDownloadStatus(
    userMovieId: string,
    downloadStatus: DownloadStatus
  ): Promise<void> {
    if (!this.supabase || !this.userId) {
      return;
    }

    const { error } = await this.supabase
      .from('user_movies')
      .update({ download_status: downloadStatus })
      .eq('id', userMovieId)
      .eq('user_id', this.userId);

    if (error) {
      throw new Error(
        `Error al actualizar estado de descarga en Supabase: ${error.message}`
      );
    }

    this.cachedLibrary = this.cachedLibrary.map((entry) =>
      entry.id === userMovieId
        ? { ...entry, download_status: downloadStatus }
        : entry
    );
    if (this.lastRefreshedAt > 0) {
      this.lastRefreshedAt = 1;
    }
  }

  async findMatchedTmdbIdForFilename(
    filename: string | null
  ): Promise<number | null> {
    if (!filename) {
      return null;
    }

    if (this.lastRefreshedAt === 0 && this.supabase && this.userId) {
      if (!this.refreshPromise) {
        void this.refreshMatchedLibrary().catch(() => {
          // Non-blocking warmup during status polling
        });
      }
      if (this.cachedLibrary.length === 0) {
        return null;
      }
    }

    const lowerFilename = filename.toLowerCase();
    const matchedByFile = this.cachedMatched.find(
      (item) => item.file.name.toLowerCase() === lowerFilename
    );
    if (matchedByFile) {
      return matchedByFile.tmdbId;
    }

    if (this.cachedLibrary.length === 0) {
      return null;
    }

    const matched = findMatchingMovie(filename, this.cachedLibrary);
    return matched?.tmdb_id ?? null;
  }

  async listDirectory(requestedDir?: string): Promise<LocalDirectoryListing> {
    const roots = this.mediaDirs;

    if (!requestedDir || requestedDir.trim().length === 0) {
      if (roots.length === 0) {
        return {
          currentPath: '',
          parentPath: null,
          roots: [],
          directories: [],
          files: [],
          subtitles: [],
        };
      }

      if (roots.length > 1) {
        return {
          currentPath: '',
          parentPath: null,
          roots,
          directories: roots.map((root) => ({
            name: path.basename(root) || root,
            path: root,
          })),
          files: [],
          subtitles: [],
        };
      }

      requestedDir = roots[0];
    }

    const safeDir = this.assertSafePath(requestedDir ?? '');
    const entries = await fs.readdir(safeDir, { withFileTypes: true });

    const directories: LocalDirectoryEntry[] = [];
    const files: LocalMediaFile[] = [];
    const subtitles: LocalMediaFile[] = [];

    const subfolderSubtitles = await collectSubtitlesInSubfolders(safeDir);
    const localSubtitlePaths: string[] = [];

    for (const entry of entries) {
      const fullPath = path.join(safeDir, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_DIRECTORY_NAMES.has(entry.name.toLowerCase())) {
          directories.push({ name: entry.name, path: fullPath });
        }
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      if (isSubtitleFile(entry.name)) {
        localSubtitlePaths.push(fullPath);
        try {
          const stat = await fs.stat(fullPath);
          subtitles.push({
            id: makeFileId(fullPath),
            name: entry.name,
            path: fullPath,
            relativePath: computeRelativePath(fullPath, roots),
            directory: safeDir,
            extension: path.extname(entry.name).toLowerCase(),
            sizeBytes: stat.size,
            modifiedAt: stat.mtime.toISOString(),
          });
        } catch {
          // Skip unreadable file
        }
      }
    }

    const allSubtitlesForDir = [...localSubtitlePaths, ...subfolderSubtitles].sort(
      (a, b) => a.localeCompare(b)
    );

    for (const entry of entries) {
      if (!entry.isFile() || !isVideoFile(entry.name)) {
        continue;
      }
      const fullPath = path.join(safeDir, entry.name);
      try {
        const stat = await fs.stat(fullPath);
        files.push({
          id: makeFileId(fullPath),
          name: entry.name,
          path: fullPath,
          relativePath: computeRelativePath(fullPath, roots),
          directory: safeDir,
          extension: path.extname(entry.name).toLowerCase(),
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          subtitleFiles: allSubtitlesForDir,
        });
      } catch {
        // Skip unreadable file
      }
    }

    directories.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    files.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    subtitles.sort((a, b) => a.name.localeCompare(b.name, 'es'));

    const isRootDir = roots.some(
      (root) => root.toLowerCase() === safeDir.toLowerCase()
    );
    let parentPath: string | null;
    if (isRootDir) {
      parentPath = roots.length > 1 ? '' : null;
    } else {
      const candidateParent = path.dirname(safeDir);
      parentPath = isPathInsideMediaDirs(candidateParent, roots)
        ? candidateParent
        : roots.length > 1
          ? ''
          : null;
    }

    return {
      currentPath: safeDir,
      parentPath,
      roots,
      directories,
      files,
      subtitles,
    };
  }
}
