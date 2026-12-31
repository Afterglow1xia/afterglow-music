import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

const storage = new Map<string, string>();
const local = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => { storage.set(key, String(value)); },
  removeItem: (key: string) => { storage.delete(key); },
  clear: () => storage.clear(),
};
Object.defineProperty(globalThis, 'localStorage', { value: local, configurable: true, writable: true });

const audio = new Map<string, Blob>();
const covers = new Map<string, Blob>();
const broken = new Set<string>();

function fakeIndexedDB() {
  return {
    open(name: string) {
      const req: any = {};
      setTimeout(() => {
        req.result = {
          close() {},
          createObjectStore() {},
          objectStoreNames: { contains: () => true },
          transaction() {
            const tx: any = {};
            tx.objectStore = () => ({
              get(key: string) {
                const r: any = {};
                setTimeout(() => {
                  if (name === 'afterglow.local.audio.v1') {
                    if (broken.has(key)) {
                      r.error = new Error('read error');
                      r.onerror?.();
                      return;
                    }
                    const blob = audio.get(key);
                    r.result = blob ? { trackId: key, blob } : undefined;
                  } else {
                    r.result = covers.get(key);
                  }
                  r.onsuccess?.();
                }, 0);
                return r;
              },
            });
            return tx;
          },
        };
        req.onsuccess?.();
      }, 0);
      return req;
    },
  };
}
Object.defineProperty(globalThis, 'indexedDB', { value: fakeIndexedDB(), configurable: true, writable: true });

const { dispatchPhone, rememberPhoneTrack } = await import('../../client/src/standalone/dispatch');
const { exportSource, serializeSources, sourceImportNotice } = await import('../../shared/source-export');
import type { CustomSourceConfig } from '../../shared/types';

async function call<T = any>(path: string, body?: unknown, method?: string): Promise<T> {
  return await dispatchPhone(path, body === undefined
    ? { method: method ?? 'GET' }
    : { method: method ?? 'POST', body: JSON.stringify(body) }) as T;
}

function fixture(): CustomSourceConfig {
  return {
    id: 'c-faketest',
    name: '虚构测试音源',
    enabled: true,
    baseUrl: 'https://fake-user:FAKE-URL-PASS@example.com/api?token=FAKE-BASE-TOKEN&lang=zh',
    headers: {
      Accept: 'application/json',
      Authorization: 'Bearer FAKE-AUTH',
      Cookie: 'session=FAKE-COOKIE',
      'X-Api-Key': 'FAKE-KEY',
      'X-Custom': 'FAKE-CUSTOM',
    },
    search: {
      method: 'GET',
      path: '/search?keyword={keyword}&api_key=FAKE-SEARCH&page={page}',
      listPath: 'list',
    },
    getPlayUrl: {
      method: 'POST',
      path: '/play?id={id}',
      body: JSON.stringify({ id: '{id}', auth: { password: 'FAKE-BODY' }, extra: 'https://example.com/x?sig=FAKE-SIG' }),
      urlPath: 'url',
    },
    getLyric: {
      method: 'POST',
      path: '/lyric',
      body: 'id={id}&token=FAKE-FORM',
      lyricPath: 'lrc',
    },
  };
}

function secrets(): string[] {
  return ['FAKE-URL-PASS', 'fake-user', 'FAKE-BASE-TOKEN', 'FAKE-AUTH', 'FAKE-COOKIE', 'FAKE-KEY', 'FAKE-CUSTOM', 'FAKE-SEARCH', 'FAKE-BODY', 'FAKE-SIG', 'FAKE-FORM', 'FAKE-UNKNOWN', 'FAKE-CAPABILITY'];
}

function wav(seed = 1): Blob {
  const data = new Uint8Array(64);
  const view = new DataView(data.buffer);
  data.set(new TextEncoder().encode('RIFF'), 0);
  view.setUint32(4, 56, true);
  data.set(new TextEncoder().encode('WAVEfmt '), 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 16000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  data.set(new TextEncoder().encode('data'), 36);
  view.setUint32(40, 20, true);
  data[44] = seed;
  return new Blob([data], { type: 'audio/wav' });
}

function mp3WithCover(): Blob {
  const image = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(32).fill(7)];
  const body = [3, ...new TextEncoder().encode('image/png'), 0, 3, 0, ...image];
  const frame = [...new TextEncoder().encode('APIC'), 0, 0, 0, body.length, 0, 0, ...body];
  const data = new Uint8Array([...new TextEncoder().encode('ID3'), 3, 0, 0, 0, 0, 0, frame.length, ...frame, 0xff, 0xfb, 0x90, 0x64, 0, 0, 0, 0]);
  return new Blob([data], { type: 'audio/mpeg' });
}

function track(id: string, title: string) {
  return { id, title, artist: '测试歌手', album: '测试专辑', durationMs: 1000, url: '', hasIdbBlob: true, fileName: id + '.wav' };
}

describe('手机音源与曲库整改', () => {
  beforeEach(() => {
    storage.clear();
    audio.clear();
    covers.clear();
    broken.clear();
  });

  for (const endpoint of ['/api/custom-sources/export', '/api/admin/sources/export']) {
    it(endpoint + ' 只导出允许的字段，不修改原始记录', async () => {
      const source = fixture() as CustomSourceConfig & Record<string, unknown>;
      source.apiKey = 'FAKE-UNKNOWN';
      (source.search as unknown as Record<string, unknown>).token = 'FAKE-CAPABILITY';
      localStorage.setItem('feimao.admin.sources', JSON.stringify([source]));
      const before = localStorage.getItem('feimao.admin.sources');

      const result = await call(endpoint);
      const finalJson = serializeSources(result.sources);
      const directJson = JSON.stringify(result);
      for (const secret of secrets()) {
        assert.equal(directJson.includes(secret), false, endpoint + ' 接口返回了 ' + secret);
        assert.equal(finalJson.includes(secret), false, endpoint + ' JSON 包含 ' + secret);
      }
      const exported = result.sources[0] as CustomSourceConfig;
      assert.equal(result.secretsIncluded, false);
      assert.equal(exported.baseUrl, 'https://example.com/api?lang=zh');
      assert.deepEqual(exported.headers, { Accept: 'application/json' });
      assert.equal(exported.search?.path, '/search?keyword={keyword}&page={page}');
      assert.equal(exported.search?.listPath, 'list');
      assert.equal(localStorage.getItem('feimao.admin.sources'), before);

      const live = await call('/api/custom-sources');
      assert.equal(live.sources[0].headers.Authorization, 'Bearer FAKE-AUTH');
      assert.equal(live.sources[0].baseUrl, source.baseUrl);

      const reimported = JSON.parse(finalJson).sources;
      localStorage.removeItem('feimao.admin.sources');
      const imported = endpoint === '/api/admin/sources/export'
        ? await call('/api/admin/sources/import', { sources: reimported, mode: 'overwrite' })
        : await call('/api/custom-sources/import', { sources: reimported });
      assert.match(imported.notice, /需要补填/);
      assert.match(imported.notice, /Authorization/);
      assert.match(imported.notice, /Cookie/);
      assert.match(imported.notice, /X-Api-Key/);
      assert.match(imported.notice, /接口根地址/);
      assert.match(sourceImportNotice(reimported), /getPlayUrl|播放地址/);
    });
  }

  it('导出不修改传入对象，普通配置和模板保持不变', () => {
    const source = fixture();
    const copy = structuredClone(source);
    const out = exportSource(source);
    assert.notEqual(out, source);
    assert.notEqual(out.headers, source.headers);
    assert.deepEqual(source, copy);
    const plain: CustomSourceConfig = {
      id: 'c-plain', name: '普通', enabled: false, baseUrl: 'http://127.0.0.1:3000', headers: {},
      search: { method: 'POST', path: '/search', body: '{"keyword":"{keyword}","page":{page}}' },
    };
    assert.deepEqual(exportSource(plain), plain);
    assert.equal(sourceImportNotice([plain]), '');
    const templated = { ...plain, search: { method: 'POST' as const, path: '/search', body: '{"page":{page},"token":"FAKE-TEMPLATE"}' } };
    assert.equal(exportSource(templated).search?.body, '{"page":{page}}');
  });

  it('按实际文件识别封面、无封面、重复文件和不可读文件', async () => {
    const list = [
      track('covered', '有封面'),
      track('plain', '无封面'),
      track('duplicate', '另一名称'),
      track('unreadable', '无法读取'),
      track('corrupt', '损坏文件'),
      track('missing', '丢失文件'),
    ];
    audio.set('covered', mp3WithCover());
    audio.set('plain', wav(1));
    audio.set('duplicate', wav(1));
    audio.set('unreadable', wav(2));
    broken.add('unreadable');
    audio.set('corrupt', new Blob(['this is not audio at all']));
    localStorage.setItem('feimao.local.tracks', JSON.stringify(list));
    const before = localStorage.getItem('feimao.local.tracks');

    const library = await call('/api/admin/library?limit=100');
    const byId = Object.fromEntries(library.tracks.map((t: any) => [t.id, t]));
    assert.equal(library.total, 6);
    assert.equal(byId.covered.hasCover, true);
    assert.equal(byId.plain.hasCover, false);
    assert.equal(byId.covered.duplicate, false);
    assert.equal(byId.plain.duplicate, true);
    assert.equal(byId.duplicate.duplicateKind, 'confirmed');

    const filtered = await call('/api/admin/library?q=' + encodeURIComponent('无封面'));
    assert.equal(filtered.total, 1);
    assert.equal(filtered.tracks[0].duplicateKind, 'confirmed');

    const duplicates = await call('/api/admin/library/duplicates');
    assert.equal(duplicates.groups.length, 1);
    assert.deepEqual(duplicates.groups[0].tracks.map((t: any) => t.id).sort(), ['duplicate', 'plain']);

    const scan = await call('/api/admin/library/scan', {});
    assert.equal(scan.scanned, 6);
    assert.equal(scan.total, 6);
    assert.equal(scan.failed, 3);
    const failures = await call('/api/admin/library/failures');
    assert.deepEqual(failures.failures.map((f: any) => f.filePath).sort(), ['corrupt.wav', 'missing.wav', 'unreadable.wav']);
    assert.equal(localStorage.getItem('feimao.local.tracks'), before);

    covers.set('track:local:plain', new Blob([new Uint8Array(40)], { type: 'image/png' }));
    audio.set('missing', wav(3));
    const rescanned = await call('/api/admin/library/scan', {});
    assert.equal(rescanned.failed, 2);
    const again = await call('/api/admin/library');
    assert.equal(again.tracks.find((t: any) => t.id === 'plain').hasCover, true);
  });

  it('相同歌名但内容不同时标记为疑似重复', async () => {
    localStorage.setItem('feimao.local.tracks', JSON.stringify([track('a', '同一首歌'), track('b', '同一首歌')]));
    audio.set('a', wav(1));
    audio.set('b', wav(2));
    const result = await call('/api/admin/library/duplicates');
    assert.equal(result.groups[0].kind, 'suspected');
    const scan = await call('/api/admin/library/scan', {});
    assert.equal(scan.failed, 0);
  });

  it('不支持的功能和损坏的曲库不会返回虚假的成功结果', async () => {
    await assert.rejects(call('/api/admin/library/roots', { path: '/music' }), /暂不支持/);
    await assert.rejects(call('/api/admin/unknown'), /暂不支持/);
    localStorage.setItem('feimao.local.tracks', '{broken');
    await assert.rejects(call('/api/admin/library/scan', {}), /无法读取手机曲库/);
    await assert.rejects(call('/api/admin/library/failures'), /无法读取手机曲库/);
  });

  it('当前会话中仅保存在内存的音频也能读取', async () => {
    const url = URL.createObjectURL(wav(9));
    try {
      rememberPhoneTrack({ ...track('memory', '内存音频'), url });
      const scan = await call('/api/admin/library/scan', {});
      assert.equal(scan.failed, 0);
      assert.equal(scan.scanned, 1);
    } finally {
      URL.revokeObjectURL(url);
    }
  });
});
