import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertPathInMediaDirs,
  isPathInsideMediaDirs,
  isSubtitleFile,
  isVideoFile,
  MediaPathAccessError,
} from './media.ts';

const WINDOWS_MEDIA_DIRS = ['D:\\Peliculas', 'C:\\Descargas'];

test('isPathInsideMediaDirs accepts root directories and nested files on Windows', () => {
  assert.equal(
    isPathInsideMediaDirs('D:\\Peliculas', WINDOWS_MEDIA_DIRS, 'win32'),
    true
  );
  assert.equal(
    isPathInsideMediaDirs(
      'D:\\Peliculas\\Sci-Fi\\Arrival (2016)\\Arrival.mkv',
      WINDOWS_MEDIA_DIRS,
      'win32'
    ),
    true
  );
  assert.equal(
    isPathInsideMediaDirs(
      'd:\\peliculas\\subtitulos\\movie.srt',
      WINDOWS_MEDIA_DIRS,
      'win32'
    ),
    true
  );
  assert.equal(
    isPathInsideMediaDirs(
      'C:\\Descargas\\Dune.2021.1080p.mp4',
      WINDOWS_MEDIA_DIRS,
      'win32'
    ),
    true
  );
});

test('isPathInsideMediaDirs blocks path traversal and sibling directory prefixes', () => {
  assert.equal(
    isPathInsideMediaDirs(
      'D:\\Peliculas\\..\\Windows\\System32\\cmd.exe',
      WINDOWS_MEDIA_DIRS,
      'win32'
    ),
    false
  );
  assert.equal(
    isPathInsideMediaDirs(
      'D:\\PeliculasPrivadas\\secreto.mkv',
      WINDOWS_MEDIA_DIRS,
      'win32'
    ),
    false
  );
  assert.equal(
    isPathInsideMediaDirs('C:\\Users\\marco\\Desktop\\notes.txt', WINDOWS_MEDIA_DIRS, 'win32'),
    false
  );
  assert.equal(
    isPathInsideMediaDirs('D:\\Peliculas\\movie.mkv\0.txt', WINDOWS_MEDIA_DIRS, 'win32'),
    false
  );
  assert.equal(isPathInsideMediaDirs('', WINDOWS_MEDIA_DIRS, 'win32'), false);
  assert.equal(isPathInsideMediaDirs('D:\\Peliculas\\a.mkv', [], 'win32'), false);
});

test('isPathInsideMediaDirs handles drive root paths cleanly', () => {
  assert.equal(
    isPathInsideMediaDirs('E:\\Movies\\test.mkv', ['E:\\'], 'win32'),
    true
  );
  assert.equal(
    isPathInsideMediaDirs('C:\\Movies\\test.mkv', ['E:\\'], 'win32'),
    false
  );
});

test('assertPathInMediaDirs returns resolved path or throws MediaPathAccessError (403)', () => {
  const safe = assertPathInMediaDirs(
    'D:\\Peliculas\\Folder\\..\\Movie.mkv',
    WINDOWS_MEDIA_DIRS,
    'win32'
  );
  assert.equal(safe, 'D:\\Peliculas\\Movie.mkv');

  assert.throws(
    () =>
      assertPathInMediaDirs(
        'D:\\Peliculas\\..\\..\\secret.txt',
        WINDOWS_MEDIA_DIRS,
        'win32'
      ),
    (err: unknown) => {
      assert.ok(err instanceof MediaPathAccessError);
      assert.equal(err.statusCode, 403);
      return true;
    }
  );
});

test('video and subtitle extension helpers recognize supported formats', () => {
  for (const ext of ['.mkv', '.mp4', '.avi', '.mov', '.m4v', '.wmv', '.ts']) {
    assert.equal(isVideoFile(`movie${ext}`), true);
    assert.equal(isVideoFile(`MOVIE${ext.toUpperCase()}`), true);
  }
  assert.equal(isVideoFile('readme.txt'), false);

  for (const ext of ['.srt', '.ass', '.sub', '.vtt']) {
    assert.equal(isSubtitleFile(`movie.es${ext}`), true);
    assert.equal(isSubtitleFile(`MOVIE.ES${ext.toUpperCase()}`), true);
  }
  assert.equal(isSubtitleFile('movie.mkv'), false);
});
