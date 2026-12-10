import assert from 'node:assert/strict';
import test from 'node:test';
import { MediaLibraryService } from './media.ts';
import { createRemoteServer } from './server.ts';
import {
  buildVlcForegroundScript,
  encodePowerShellCommand,
  buildDisconnectedVlcStatus,
  normalizeVlcVolume,
  parseVlcStatus,
  percentToVlcVolume,
  VlcClient,
} from './vlc.ts';

test('normalizeVlcVolume maps VLC 0..512 scale to 0..200%', () => {
  assert.equal(normalizeVlcVolume(0), 0);
  assert.equal(normalizeVlcVolume(128), 50);
  assert.equal(normalizeVlcVolume(256), 100);
  assert.equal(normalizeVlcVolume(384), 150);
  assert.equal(normalizeVlcVolume(512), 200);
  assert.equal(normalizeVlcVolume(999), 200);
  assert.equal(normalizeVlcVolume(-20), 0);
});

test('percentToVlcVolume maps 0..200% to VLC 0..512 scale', () => {
  assert.equal(percentToVlcVolume(0), 0);
  assert.equal(percentToVlcVolume(100), 256);
  assert.equal(percentToVlcVolume(200), 512);
  assert.equal(percentToVlcVolume(250), 512);
  assert.equal(percentToVlcVolume(-10), 0);
});

test('parseVlcStatus extracts playback fields, audio tracks, and subtitle tracks', () => {
  const status = parseVlcStatus(
    {
      state: 'playing',
      time: 1245,
      length: 7200,
      position: 0.1729,
      volume: 320, // 125%
      fullscreen: 1,
      rate: 1.25,
      audiodelay: -0.25,
      subtitledelay: 0.5,
      information: {
        category: {
          meta: {
            filename: 'Dune.Part.Two.2024.1080p.BluRay.mkv',
            title: 'Dune: Part Two',
          },
          'Stream 0': {
            Type: 'Video',
            Codec: 'H265',
          },
          'Stream 2': {
            Type: 'Audio',
            Language: 'Spanish',
            Codec: 'AC3',
            Channels: '5.1',
          },
          'Stream 1': {
            Type: 'Audio',
            Language: 'English',
            Description: 'Original Atmos',
            Codec: 'TrueHD',
          },
          'Stream 4': {
            Type: 'Subtitle',
            Language: 'English',
            Codec: 'SRT',
          },
          'Stream 3': {
            Type: 'Subtitle',
            Language: 'Spanish',
            Description: 'Latinoamérica',
          },
        },
      },
    },
    {
      matchedTmdbId: 693134,
      selectedAudioTrackId: 1,
      selectedSubtitleTrackId: 3,
    }
  );

  assert.equal(status.connected, true);
  assert.equal(status.vlcRunning, true);
  assert.equal(status.state, 'playing');
  assert.equal(status.title, 'Dune: Part Two');
  assert.equal(status.filename, 'Dune.Part.Two.2024.1080p.BluRay.mkv');
  assert.equal(status.timeSeconds, 1245);
  assert.equal(status.durationSeconds, 7200);
  assert.equal(status.position, 0.1729);
  assert.equal(status.volume, 125);
  assert.equal(status.muted, false);
  assert.equal(status.fullscreen, true);
  assert.equal(status.rate, 1.25);
  assert.equal(status.audioDelaySeconds, -0.25);
  assert.equal(status.subtitleDelaySeconds, 0.5);
  assert.equal(status.matchedTmdbId, 693134);

  assert.equal(status.audioTracks.length, 2);
  assert.deepEqual(status.audioTracks[0], {
    id: 1,
    name: 'English — Original Atmos',
    language: 'English',
    selected: true,
  });
  assert.deepEqual(status.audioTracks[1], {
    id: 2,
    name: 'Spanish — AC3 · 5.1',
    language: 'Spanish',
    selected: false,
  });

  assert.equal(status.subtitleTracks.length, 2);
  assert.deepEqual(status.subtitleTracks[0], {
    id: 3,
    name: 'Spanish — Latinoamérica',
    language: 'Spanish',
    selected: true,
  });
  assert.deepEqual(status.subtitleTracks[1], {
    id: 4,
    name: 'English — SRT',
    language: 'English',
    selected: false,
  });
});

test('parseVlcStatus detects muted state, falls back title to filename, and clamps position', () => {
  const status = parseVlcStatus({
    state: 'paused',
    volume: 0,
    fullscreen: false,
    position: 1.5,
    information: {
      category: {
        meta: {
          filename: 'Interstellar.2014.mkv',
        },
      },
    },
  });

  assert.equal(status.state, 'paused');
  assert.equal(status.volume, 0);
  assert.equal(status.muted, true);
  assert.equal(status.fullscreen, false);
  assert.equal(status.position, 1);
  assert.equal(status.title, 'Interstellar.2014');
  assert.equal(status.filename, 'Interstellar.2014.mkv');
  assert.equal(status.rate, 1);
  assert.equal(status.matchedTmdbId, null);
});

test('buildDisconnectedVlcStatus returns stopped status with vlcRunning=false', () => {
  const status = buildDisconnectedVlcStatus();
  assert.equal(status.connected, true);
  assert.equal(status.vlcRunning, false);
  assert.equal(status.state, 'stopped');
  assert.deepEqual(status.audioTracks, []);
  assert.deepEqual(status.subtitleTracks, []);
});

test('parseVlcStatus recognizes localized Spanish stream categories (Emisión X, Sonido, Subtítulo)', () => {
  const status = parseVlcStatus({
    state: 'playing',
    information: {
      category: {
        'Emisión 0': {
          Tipo: 'Video',
        },
        'Emisión 1': {
          Tipo: 'Sonido',
          Idioma: 'Inglés',
          Descripción: 'DTS-HD Master Audio.5.1',
        },
        'Emisión 3': {
          Tipo: 'Subtítulo',
          Idioma: 'Inglés',
          Descripción: 'Universal Studios USA UHD Blu-ray',
        },
        'Emisión 4': {
          Tipo: 'Subtítulo',
          Idioma: 'Español',
        },
      },
    },
  });

  assert.equal(status.audioTracks.length, 1);
  assert.equal(status.audioTracks[0]?.id, 1);
  assert.equal(status.subtitleTracks.length, 2);
  assert.equal(status.subtitleTracks[0]?.id, 3);
  assert.equal(status.subtitleTracks[1]?.id, 4);
});

test('parseVlcStatus detects active audio track via VLC decoded fields (Formato_decodificado / Decoded_channels)', () => {
  const status = parseVlcStatus({
    state: 'playing',
    information: {
      category: {
        'Emisión 0': {
          Tipo: 'Video',
        },
        'Emisión 1': {
          Tipo: 'Sonido',
          Idioma: 'Inglés',
          Descripción: 'DTS-HD Master Audio.5.1',
          Formato_decodificado: '32 bits',
          Decoded_channels: '3F2M/LFE',
        },
        'Emisión 2': {
          Tipo: 'Sonido',
          Idioma: 'Español',
          Descripción: 'AC3 5.1',
        },
        'Emisión 3': {
          Tipo: 'Subtítulo',
          Idioma: 'Español',
        },
      },
    },
  });

  assert.equal(status.audioTracks.length, 2);
  assert.equal(status.audioTracks[0]?.id, 1);
  assert.equal(status.audioTracks[0]?.selected, true);
  assert.equal(status.audioTracks[1]?.id, 2);
  assert.equal(status.audioTracks[1]?.selected, false);
  // Subtitles remain unselected by default
  assert.equal(status.subtitleTracks[0]?.selected, false);

  // Also detects non-first track when Emisión 2 has Decoded_format / Decoded_bits_per_sample
  const secondActiveStatus = parseVlcStatus({
    state: 'paused',
    information: {
      category: {
        'Emisión 1': {
          Tipo: 'Sonido',
          Idioma: 'Inglés',
        },
        'Emisión 2': {
          Tipo: 'Sonido',
          Idioma: 'Español',
          Decoded_format: 'PCM S16 LE',
          Decoded_bits_per_sample: 16,
        },
      },
    },
  });

  assert.equal(secondActiveStatus.audioTracks[0]?.selected, false);
  assert.equal(secondActiveStatus.audioTracks[1]?.selected, true);
});

test('parseVlcStatus falls back to first audio track when playing/paused without selection metadata', () => {
  const playingStatus = parseVlcStatus({
    state: 'playing',
    information: {
      category: {
        'Emisión 1': { Tipo: 'Sonido', Idioma: 'Inglés' },
        'Emisión 2': { Tipo: 'Sonido', Idioma: 'Español' },
        'Emisión 3': { Tipo: 'Subtítulo', Idioma: 'Español' },
      },
    },
  });

  assert.equal(playingStatus.audioTracks[0]?.selected, true);
  assert.equal(playingStatus.audioTracks[1]?.selected, false);
  assert.equal(playingStatus.subtitleTracks[0]?.selected, false);

  const stoppedStatus = parseVlcStatus({
    state: 'stopped',
    information: {
      category: {
        'Emisión 1': { Tipo: 'Sonido', Idioma: 'Inglés' },
      },
    },
  });

  assert.equal(stoppedStatus.audioTracks[0]?.selected, false);
});

test('buildVlcForegroundScript targets the spawned VLC pid and verifies the foreground window', () => {
  const script = buildVlcForegroundScript(4321);
  assert.match(script, /\$targetPid = 4321\n/);
  assert.match(script, /SetForegroundWindow/);
  assert.match(script, /AttachThreadInput/);
  assert.match(script, /SendInput/);
  assert.match(script, /Foreground\(\) -eq \$vlc\.MainWindowHandle/);

  assert.match(buildVlcForegroundScript(), /\$targetPid = 0\n/);
  assert.match(buildVlcForegroundScript(-5), /\$targetPid = 0\n/);
});

test('encodePowerShellCommand produces UTF-16LE base64 for -EncodedCommand', () => {
  const script = 'Write-Output "Emisión \\"1\\""';
  const encoded = encodePowerShellCommand(script);
  assert.equal(Buffer.from(encoded, 'base64').toString('utf16le'), script);
  assert.match(encoded, /^[A-Za-z0-9+/]+=*$/);
});

test('parseVlcStatus detects localized and technical subtitle stream types (subtit*, spu, text/texto, subpicture)', () => {
  const status = parseVlcStatus(
    {
      state: 'playing',
      information: {
        category: {
          'Stream 0': { Type: 'Video', Codec: 'H264' },
          'Stream 1': { Type: 'Audio', Language: 'English' },
          'Stream 2': { Type: 'Subtitle', Language: 'English' },
          'Emisión 3': { Tipo: 'Subtítulos', Idioma: 'Español', Título: 'Forzados' },
          'Stream 4': { Type: 'SPU', Language: 'Japanese', Codec: 'PGS' },
          'Stream 5': { Type: 'Text', Language: 'French', Codec: 'SRT' },
          'Emisión 6': { Tipo: 'Texto', Idioma: 'Español (Latinoamérica)' },
          'Stream 7': { Type: 'Subpicture', Language: 'Portuguese', Codec: 'VobSub' },
          'Stream 8': { Type: 'Text subtitle', Language: 'German' },
        },
      },
    },
    {
      selectedSubtitleTrackId: -1,
    }
  );

  assert.equal(status.audioTracks.length, 1);
  assert.equal(status.subtitleTracks.length, 7);
  assert.deepEqual(
    status.subtitleTracks.map((t) => t.id),
    [2, 3, 4, 5, 6, 7, 8]
  );
  assert.equal(status.subtitleTracks[1]?.name, 'Español — Forzados');
  assert.equal(
    status.subtitleTracks.every((t) => t.selected === false),
    true
  );
});

test('GET /library/match validates tmdbId and returns cached match payload', async () => {
  const mediaService = new MediaLibraryService({ mediaDirs: [] });
  const fakeMatch = {
    tmdbId: 693134,
    userMovieId: 'um-1',
    title: 'Dune: Part Two',
    originalTitle: 'Dune: Part Two',
    releaseYear: 2024,
    posterPath: '/poster.jpg',
    file: {
      id: 'abc123',
      name: 'Dune.Part.Two.2024.mkv',
      path: 'D:\\Peliculas\\Dune.Part.Two.2024.mkv',
      relativePath: 'Dune.Part.Two.2024.mkv',
      directory: 'D:\\Peliculas',
      extension: '.mkv',
      sizeBytes: 2_000_000_000,
      modifiedAt: '2026-01-01T00:00:00.000Z',
      subtitleFiles: ['D:\\Peliculas\\Dune.Part.Two.2024.es.srt'],
    },
  };

  mediaService.getMatchedLibrary = async () => [fakeMatch];

  const server = createRemoteServer({
    remoteToken: 'match-secret',
    enablePowerControls: false,
    autoDisplaySwitch: false,
    vlcClient: new VlcClient({
      vlcPath: 'vlc.exe',
      httpPort: 8081,
      httpPassword: 'pwd',
    }),
    mediaService,
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const badRes = await fetch(`${baseUrl}/library/match?tmdbId=abc`, {
      headers: { 'X-Remote-Token': 'match-secret' },
    });
    assert.equal(badRes.status, 400);

    const hitRes = await fetch(`${baseUrl}/library/match?tmdbId=693134`, {
      headers: { 'X-Remote-Token': 'match-secret' },
    });
    assert.equal(hitRes.status, 200);
    const hitBody = (await hitRes.json()) as { match: typeof fakeMatch | null };
    assert.deepEqual(hitBody.match, fakeMatch);

    const missRes = await fetch(`${baseUrl}/library/match?tmdbId=999999`, {
      headers: { 'X-Remote-Token': 'match-secret' },
    });
    assert.equal(missRes.status, 200);
    const missBody = (await missRes.json()) as { match: unknown };
    assert.equal(missBody.match, null);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('VlcClient.closeVlc falls back to killVlcProcess when HTTP quit is ignored and clears selected tracks', async () => {
  const originalFetch = globalThis.fetch;
  let vlcAlive = true;
  let killCalls = 0;
  const commandsSeen: string[] = [];

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const cmd = url.searchParams.get('command');
    if (cmd) {
      commandsSeen.push(cmd);
    }

    if (!vlcAlive) {
      throw new Error('ECONNREFUSED');
    }

    return new Response(
      JSON.stringify({
        state: 'playing',
        information: {
          category: {
            meta: { filename: 'Movie.mkv' },
            'Stream 1': { Type: 'Audio', Language: 'English' },
            'Stream 2': { Type: 'Subtitle', Language: 'Spanish' },
          },
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const client = new VlcClient({
      vlcPath: 'vlc.exe',
      httpPort: 8081,
      httpPassword: 'pwd',
      closeWaitMs: 10,
      killVlcProcess: async () => {
        killCalls += 1;
        vlcAlive = false;
      },
    });

    // Select a subtitle track first so we can verify track memory is cleared after closeVlc
    const beforeClose = await client.executeCommand({
      action: 'set_subtitle_track',
      trackId: 2,
    });
    assert.equal(beforeClose.subtitleTracks[0]?.selected, true);

    const closed = await client.executeCommand({ action: 'close_vlc' });
    assert.equal(closed.vlcRunning, false);
    assert.equal(closed.state, 'stopped');
    assert.equal(killCalls, 1);
    assert.equal(commandsSeen.includes('quit'), true);

    // Simulate VLC starting again on the same file; previous track selection must be cleared
    vlcAlive = true;
    const afterReopen = await client.getStatus();
    assert.equal(afterReopen.vlcRunning, true);
    assert.equal(afterReopen.subtitleTracks[0]?.selected, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('VlcClient.closeVlc skips killVlcProcess when HTTP quit stops VLC cleanly', async () => {
  const originalFetch = globalThis.fetch;
  let vlcAlive = true;
  let killCalls = 0;

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const cmd = url.searchParams.get('command');
    if (cmd === 'quit') {
      vlcAlive = false;
      return new Response(JSON.stringify({ state: 'stopped' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (!vlcAlive) {
      throw new Error('ECONNREFUSED');
    }
    return new Response(JSON.stringify({ state: 'stopped' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const client = new VlcClient({
      vlcPath: 'vlc.exe',
      httpPort: 8081,
      httpPassword: 'pwd',
      closeWaitMs: 10,
      killVlcProcess: async () => {
        killCalls += 1;
      },
    });

    const closed = await client.closeVlc();
    assert.equal(closed.vlcRunning, false);
    assert.equal(killCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('POST /command close_vlc and POST /system/display cleanly close stopped VLC before switching display', async () => {
  const events: string[] = [];
  let vlcState: 'stopped' | 'playing' | 'off' = 'stopped';

  const vlcClient = new VlcClient({
    vlcPath: 'vlc.exe',
    httpPort: 8081,
    httpPassword: 'pwd',
    closeWaitMs: 5,
    killVlcProcess: async () => {},
  });

  vlcClient.getStatus = async () => {
    if (vlcState === 'off') {
      return buildDisconnectedVlcStatus();
    }
    return {
      ...buildDisconnectedVlcStatus(),
      vlcRunning: true,
      state: vlcState,
    };
  };

  vlcClient.closeVlc = async () => {
    events.push('close_vlc');
    vlcState = 'off';
    return buildDisconnectedVlcStatus();
  };

  const server = createRemoteServer({
    remoteToken: 'display-secret',
    enablePowerControls: false,
    autoDisplaySwitch: false,
    vlcClient,
    mediaService: new MediaLibraryService({ mediaDirs: [] }),
    displaySwitchDelayMs: 25,
    switchDisplay: async (mode) => {
      events.push(`display:${mode}`);
      return { mode, flag: `/${mode}` };
    },
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Stopped VLC is closed before switching display, and endpoint waits for settle delay
    const start = Date.now();
    const displayRes = await fetch(`${baseUrl}/system/display`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Remote-Token': 'display-secret',
      },
      body: JSON.stringify({ mode: 'external' }),
    });
    const elapsed = Date.now() - start;
    assert.equal(displayRes.status, 200);
    const displayBody = (await displayRes.json()) as {
      ok: boolean;
      mode: string;
      vlcClosed: boolean;
    };
    assert.equal(displayBody.ok, true);
    assert.equal(displayBody.mode, 'external');
    assert.equal(displayBody.vlcClosed, true);
    assert.deepEqual(events, ['close_vlc', 'display:external']);
    assert.ok(elapsed >= 20, `Expected settle delay >= 20ms, got ${elapsed}ms`);

    // 2. Playing VLC is NOT closed during manual display switch
    events.length = 0;
    vlcState = 'playing';
    const playingDisplayRes = await fetch(`${baseUrl}/system/display`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Remote-Token': 'display-secret',
      },
      body: JSON.stringify({ mode: 'internal' }),
    });
    assert.equal(playingDisplayRes.status, 200);
    const playingBody = (await playingDisplayRes.json()) as {
      ok: boolean;
      vlcClosed: boolean;
    };
    assert.equal(playingBody.vlcClosed, false);
    assert.deepEqual(events, ['display:internal']);

    // 3. Explicit close_vlc command terminates VLC and returns vlcRunning=false
    events.length = 0;
    const closeRes = await fetch(`${baseUrl}/command`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Remote-Token': 'display-secret',
      },
      body: JSON.stringify({ action: 'close_vlc' }),
    });
    assert.equal(closeRes.status, 200);
    const closeBody = (await closeRes.json()) as {
      vlcRunning: boolean;
      state: string;
    };
    assert.equal(closeBody.vlcRunning, false);
    assert.equal(closeBody.state, 'stopped');
    assert.deepEqual(events, ['close_vlc']);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('POST /play with autoDisplaySwitch closes existing VLC before switching to external display and launching playback', async () => {
  const events: string[] = [];
  let vlcRunning = true;

  const vlcClient = new VlcClient({
    vlcPath: 'vlc.exe',
    httpPort: 8081,
    httpPassword: 'pwd',
    closeWaitMs: 5,
    killVlcProcess: async () => {},
  });

  vlcClient.getStatus = async () => ({
    ...buildDisconnectedVlcStatus(),
    vlcRunning,
    state: vlcRunning ? 'paused' : 'stopped',
  });

  vlcClient.closeVlc = async () => {
    events.push('close_vlc');
    vlcRunning = false;
    return buildDisconnectedVlcStatus();
  };

  vlcClient.playFile = async (filePath) => {
    events.push(`play:${filePath}`);
    vlcRunning = true;
    return {
      ...buildDisconnectedVlcStatus(),
      vlcRunning: true,
      state: 'playing',
      filename: 'test.ts',
    };
  };

  const mediaService = new MediaLibraryService({ mediaDirs: [process.cwd()] });
  const existingFile = new URL('./vlc.test.ts', import.meta.url);
  const existingPath = decodeURIComponent(existingFile.pathname).replace(/^\/([A-Za-z]:)/, '$1');
  mediaService.assertSafePath = () => existingPath;

  const server = createRemoteServer({
    remoteToken: 'play-secret',
    enablePowerControls: false,
    autoDisplaySwitch: true,
    vlcClient,
    mediaService,
    displaySwitchDelayMs: 25,
    switchDisplay: async (mode) => {
      events.push(`display:${mode}`);
      return { mode, flag: `/${mode}` };
    },
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const start = Date.now();
    const res = await fetch(`${baseUrl}/play`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Remote-Token': 'play-secret',
      },
      body: JSON.stringify({ path: existingPath, fullscreen: true }),
    });
    const elapsed = Date.now() - start;
    assert.equal(res.status, 200);
    assert.deepEqual(events, [
      'close_vlc',
      'display:external',
      `play:${existingPath}`,
    ]);
    assert.ok(elapsed >= 20, `Expected settle delay >= 20ms, got ${elapsed}ms`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
