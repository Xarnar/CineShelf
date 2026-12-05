import assert from 'node:assert/strict';
import test from 'node:test';
import type { TorrentsStatusResponse } from '@cineshelf/shared';
import { MediaLibraryService } from './media.ts';
import {
  mapQbittorrentTorrent,
  QbittorrentClient,
  sortTorrentProgressItems,
} from './qbittorrent.ts';
import { createRemoteServer } from './server.ts';
import { VlcClient } from './vlc.ts';

test('mapQbittorrentTorrent normalizes values and attaches matched movie metadata', () => {
  const item = mapQbittorrentTorrent(
    {
      hash: 'abc123',
      name: 'Inception.2010.1080p.BluRay.x264',
      state: 'downloading',
      progress: 0.654,
      size: 4_500_000_000,
      dlspeed: 5_242_880,
      eta: 320,
    },
    { tmdbId: 27205, title: 'Origen' }
  );

  assert.deepEqual(item, {
    hash: 'abc123',
    name: 'Inception.2010.1080p.BluRay.x264',
    state: 'downloading',
    progress: 0.654,
    sizeBytes: 4_500_000_000,
    downloadSpeedBytesPerSec: 5_242_880,
    etaSeconds: 320,
    matchedTmdbId: 27205,
    matchedTitle: 'Origen',
  });
});

test('sortTorrentProgressItems prioritizes active downloads over stalled, paused, and completed', () => {
  const sorted = sortTorrentProgressItems([
    {
      hash: '4',
      name: 'Completed Movie',
      state: 'uploading',
      progress: 1,
      sizeBytes: 2_000_000_000,
      downloadSpeedBytesPerSec: 0,
      etaSeconds: 8640000,
    },
    {
      hash: '3',
      name: 'Paused Movie',
      state: 'pausedDL',
      progress: 0.4,
      sizeBytes: 2_000_000_000,
      downloadSpeedBytesPerSec: 0,
      etaSeconds: 8640000,
    },
    {
      hash: '2',
      name: 'Slow Active Movie',
      state: 'downloading',
      progress: 0.2,
      sizeBytes: 2_000_000_000,
      downloadSpeedBytesPerSec: 500_000,
      etaSeconds: 1800,
    },
    {
      hash: '5',
      name: 'Stalled Movie',
      state: 'stalledDL',
      progress: 0.8,
      sizeBytes: 2_000_000_000,
      downloadSpeedBytesPerSec: 0,
      etaSeconds: 8640000,
    },
    {
      hash: '1',
      name: 'Fast Active Movie',
      state: 'forcedDL',
      progress: 0.1,
      sizeBytes: 2_000_000_000,
      downloadSpeedBytesPerSec: 4_000_000,
      etaSeconds: 400,
    },
  ]);

  assert.deepEqual(
    sorted.map((t) => t.hash),
    ['1', '2', '5', '3', '4']
  );
});

test('QbittorrentClient supports v5.2+ 204 login with QBT_SID cookie and 403 re-auth', async () => {
  const originalFetch = globalThis.fetch;
  let loginCalls = 0;
  let infoCalls = 0;

  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    if (url.endsWith('/api/v2/auth/login')) {
      loginCalls += 1;
      const headers = new Headers();
      headers.set('set-cookie', `QBT_SID_8080=token-${loginCalls}; HttpOnly; Path=/`);
      return new Response(null, { status: 204, headers });
    }
    if (url.endsWith('/api/v2/torrents/info')) {
      infoCalls += 1;
      const cookie = new Headers(init?.headers).get('cookie');
      if (infoCalls === 1) {
        assert.equal(cookie, 'QBT_SID_8080=token-1');
        return new Response('Forbidden', { status: 403 });
      }
      assert.equal(cookie, 'QBT_SID_8080=token-2');
      return new Response(
        JSON.stringify([
          {
            hash: 'h1',
            name: 'Dune.Part.Two.2024.1080p',
            state: 'downloading',
            progress: 0.5,
            size: 1000,
            dlspeed: 100,
            eta: 5,
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  }) as typeof fetch;

  try {
    const client = new QbittorrentClient({
      baseUrl: 'http://127.0.0.1:8080',
      username: 'admin',
      password: 'secret',
    });
    const torrents = await client.getTorrents();
    assert.equal(loginCalls, 2);
    assert.equal(infoCalls, 2);
    assert.equal(torrents.length, 1);
    assert.equal(torrents[0]?.hash, 'h1');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('GET /torrents requires token and returns enabled: false when qBittorrent is not configured', async () => {
  const server = createRemoteServer({
    remoteToken: 'test-secret',
    enablePowerControls: false,
    autoDisplaySwitch: false,
    vlcClient: new VlcClient({
      vlcPath: 'vlc.exe',
      httpPort: 8081,
      httpPassword: 'pwd',
    }),
    mediaService: new MediaLibraryService({ mediaDirs: [] }),
    qbittorrentClient: null,
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const unauthRes = await fetch(`${baseUrl}/torrents`);
    assert.equal(unauthRes.status, 401);

    const authRes = await fetch(`${baseUrl}/torrents`, {
      headers: { 'X-Remote-Token': 'test-secret' },
    });
    assert.equal(authRes.status, 200);
    const body = (await authRes.json()) as TorrentsStatusResponse;
    assert.deepEqual(body, { enabled: false, torrents: [] });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
