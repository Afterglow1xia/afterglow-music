import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { buildApp } from '../src/app';

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'feimao-admin-'));
}

describe('管理后台', () => {
  it('本机令牌才能改数据，移出曲库不删文件，重复歌曲按哈希和歌名区分', async () => {
    const dir = tempDir();
    const music = tempDir();
    fs.writeFileSync(path.join(music, 'a.wav'), Buffer.from('same-bytes'));
    fs.writeFileSync(path.join(music, 'b.wav'), Buffer.from('same-bytes'));
    const app = await buildApp({ dataDir: dir, plugins: [], logger: false });
    const boot = await app.inject({ method: 'GET', url: '/api/admin/bootstrap' });
    assert.equal(boot.statusCode, 200);
    const token = boot.json().token as string;
    const headers = { 'x-feimao-token': token };

    const blocked = await app.inject({ method: 'GET', url: '/api/admin/overview' });
    assert.equal(blocked.statusCode, 401);
    const evil = await app.inject({
      method: 'POST',
      url: '/api/admin/playlists',
      headers: { host: 'evil.example', 'x-feimao-token': token },
      payload: { name: '不该建成' },
    });
    assert.equal(evil.statusCode, 403);

    const scanned = await app.inject({
      method: 'POST',
      url: '/api/admin/library/roots',
      headers,
      payload: { path: music },
    });
    assert.equal(scanned.statusCode, 200);
    const library = await app.inject({ method: 'GET', url: '/api/admin/library?limit=20', headers });
    const tracks = library.json().tracks as { id: string; title: string }[];
    assert.equal(tracks.length, 2);
    const fileA = path.join(music, 'a.wav');
    await app.inject({
      method: 'PUT',
      url: `/api/admin/library/${tracks[0].id}`,
      headers,
      payload: { title: '晚风邮局', artist: '林小北', album: '单曲', writeTags: false },
    });
    await app.inject({
      method: 'PUT',
      url: `/api/admin/library/${tracks[1].id}`,
      headers,
      payload: { title: '晚风邮局', artist: '林小北', album: '单曲', writeTags: false },
    });
    const dup = await app.inject({ method: 'GET', url: '/api/admin/library/duplicates', headers });
    const groups = dup.json().groups as { kind: string }[];
    assert.equal(groups.some((group) => group.kind === 'confirmed'), true);

    const removed = await app.inject({
      method: 'POST',
      url: '/api/admin/library/remove',
      headers,
      payload: { ids: [tracks[0].id] },
    });
    assert.equal(removed.json().keptFiles, true);
    assert.equal(fs.existsSync(fileA), true);

    const outside = await app.inject({
      method: 'POST',
      url: '/api/admin/library/scan',
      headers,
      payload: { path: dir },
    });
    assert.equal(outside.statusCode, 400);

    const short = await app.inject({
      method: 'POST',
      url: '/api/admin/access/lan',
      headers,
      payload: { enabled: true, password: '123' },
    });
    assert.equal(short.statusCode, 400);
    const opened = await app.inject({
      method: 'POST',
      url: '/api/admin/access/lan',
      headers,
      payload: { enabled: true, password: 'correct-horse' },
    });
    assert.equal(opened.json().lanEnabled, true);
    await app.close();
  });
});
