import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { reorderPlaylistTrackList } from '../../client/src/standalone/playlist-order';
import { buildApp } from '../src/app';
import { createDemoPlugin } from '../src/plugins/demo';

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'feimao-reorder-'));
}

describe('歌单排序（撤销移除后放回原位）', () => {
  it('手机端排序：按给定顺序重排，未列出的接在后面，忽略未知和重复 id', () => {
    const tracks = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
    assert.deepEqual(reorderPlaylistTrackList(tracks, ['a', 'c', 'b', 'd']).map((t) => t.id), ['a', 'c', 'b', 'd']);
    assert.deepEqual(reorderPlaylistTrackList(tracks, ['d', 'x', 'd']).map((t) => t.id), ['d', 'a', 'b', 'c']);
    assert.deepEqual(reorderPlaylistTrackList(tracks, []).map((t) => t.id), ['a', 'b', 'c', 'd']);
  });

  it('服务端排序接口：移除中间一首再放回后能恢复原顺序', async () => {
    const app = await buildApp({ dataDir: tempDir(), plugins: [createDemoPlugin()], logger: false });
    try {
      const created = await app.inject({ method: 'POST', url: '/api/playlists', payload: { name: '排序' } });
      const id = created.json().playlist.id as string;
      const ids: string[] = [];
      for (const n of ['fm-night', 'fm-cat', 'fm-rain', 'fm-moon']) {
        const added = await app.inject({ method: 'POST', url: `/api/playlists/${id}/tracks`, payload: { source: 'demo', sourceTrackId: n, title: n, artist: '', album: '', durationMs: 1000 } });
        ids.push(added.json().track.id);
      }
      await app.inject({ method: 'DELETE', url: `/api/playlists/${id}/tracks/${ids[1]}` });
      const back = await app.inject({ method: 'POST', url: `/api/playlists/${id}/tracks`, payload: { source: 'demo', sourceTrackId: 'fm-cat', title: 'fm-cat', artist: '', album: '', durationMs: 1000 } });
      const backId = back.json().track.id as string;
      const order = [ids[0], backId, ids[2], ids[3]];
      const reordered = await app.inject({ method: 'POST', url: `/api/playlists/${id}/tracks/reorder`, payload: { ids: order } });
      assert.equal(reordered.statusCode, 200);
      const detail = await app.inject({ method: 'GET', url: `/api/playlists/${id}` });
      assert.deepEqual(detail.json().playlist.tracks.map((t: { id: string }) => t.id), order);
    } finally {
      await app.close();
    }
  });
});
