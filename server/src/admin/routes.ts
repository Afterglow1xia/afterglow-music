/** 管理后台接口。和播放器共用这一套服务。 */

import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { CustomSourceConfig } from '../../../shared/types';
import { exportSources } from '../../../shared/source-export';
import type { CustomSourceStore } from '../custom/store';
import { normalizeCustomSource } from '../custom/store';
import { HttpError } from '../errors';
import {
  cacheBreakdown,
  clearCache,
  describeDuplicateFile,
  listDuplicates,
  listLibraryRoots,
  listScanFailures,
  queryLibrary,
  removeFromLibrary,
  undoLibraryRemove,
  removeLibraryRoot,
  resolveDuplicates,
  scanChosenRoots,
  scanLocalFolder,
  getScanProgress,
  updateLibraryTrack,
  type LibraryRow,
} from '../local/library';
import type { PlaylistStore } from '../playlists';
import type { Registry } from '../plugins/registry';
import type { AdminAuth } from './auth';
import { isLoopback } from './auth';

interface Deps {
  auth: AdminAuth;
  registry: Registry;
  store: PlaylistStore;
  custom: CustomSourceStore;
  pluginTimeoutMs: number;
}

function secretFree(config: CustomSourceConfig): CustomSourceConfig {
  const copy = structuredClone(config);
  if (copy.headers) {
    for (const key of Object.keys(copy.headers)) {
      if (/key|token|secret|password|auth/i.test(key)) delete copy.headers[key];
    }
  }
  return copy;
}

async function timed<T>(run: () => Promise<T>): Promise<{ ok: boolean; ms: number; detail: string }> {
  const started = Date.now();
  try {
    const value = await run();
    const detail = typeof value === 'string' ? value : '正常';
    return { ok: true, ms: Date.now() - started, detail };
  } catch (error) {
    return { ok: false, ms: Date.now() - started, detail: error instanceof Error ? error.message : '失败' };
  }
}

export function registerAdminRoutes(app: FastifyInstance, deps: Deps): void {
  app.addHook('onRequest', async (request) => {
    deps.auth.guardRequest(request);
  });

  const guard = (request: FastifyRequest) => deps.auth.authorize(request);

  app.get('/api/admin/bootstrap', async (request) => deps.auth.bootstrap(request));

  app.post('/api/admin/login', async (request, reply) => {
    const body = (request.body ?? {}) as { password?: string };
    deps.auth.login(request, reply, String(body.password ?? ''));
    return { ok: true };
  });

  app.post('/api/admin/logout', async (request, reply) => {
    guard(request);
    deps.auth.logout(request, reply);
    return { ok: true };
  });

  app.get('/api/admin/overview', async (request) => {
    guard(request);
    const library = queryLibrary('', 0, 1);
    const cache = cacheBreakdown();
    return {
      tracks: library.total,
      playlists: deps.store.list().length,
      sources: deps.registry.list().map((source) => ({
        id: source.id,
        name: source.name,
        enabled: source.enabled,
      })),
      cache: { ...cache, total: cache.cover + cache.lyric + cache.audio },
    };
  });

  app.post('/api/admin/cache/clear', async (request) => {
    guard(request);
    const body = (request.body ?? {}) as { kinds?: Array<'cover' | 'lyric' | 'audio'> };
    const kinds = (body.kinds ?? ['cover', 'lyric', 'audio']).filter((kind) =>
      kind === 'cover' || kind === 'lyric' || kind === 'audio',
    );
    return { freed: clearCache(kinds) };
  });

  app.get('/api/admin/sources', async (request) => {
    guard(request);
    const custom = new Map(deps.custom.list().map((item) => [item.id, item]));
    return {
      sources: deps.registry.list().map((source) => {
        const config = custom.get(source.id);
        return {
          ...source,
          baseUrl: config?.baseUrl ?? '',
          kind: source.id.startsWith('c-') ? 'custom' : 'built-in',
          searchPath: config?.search?.path ?? '',
          playPath: config?.getPlayUrl?.path ?? '',
          lyricPath: config?.getLyric?.path ?? '',
        };
      }),
    };
  });

  app.post('/api/admin/sources', async (request, reply) => {
    guard(request);
    const saved = deps.custom.save(request.body);
    return reply.code(201).send({ source: secretFree(saved) });
  });

  app.put('/api/admin/sources/:id', async (request) => {
    guard(request);
    const id = (request.params as { id: string }).id;
    const saved = deps.custom.save({ ...(request.body as object), id });
    return { source: secretFree(saved) };
  });

  app.post('/api/admin/sources/:id/enabled', async (request) => {
    guard(request);
    const id = (request.params as { id: string }).id;
    const enabled = Boolean((request.body as { enabled?: boolean })?.enabled);
    return { source: deps.registry.setEnabled(id, enabled) };
  });

  app.delete('/api/admin/sources/:id', async (request) => {
    guard(request);
    const id = (request.params as { id: string }).id;
    if (!id.startsWith('c-')) throw new HttpError(400, '内置音源不能删除，可以停用');
    deps.custom.remove(id);
    return { ok: true };
  });

  app.post('/api/admin/sources/:id/test', async (request) => {
    guard(request);
    const id = (request.params as { id: string }).id;
    const plugin = deps.registry.get(id);
    if (!plugin) throw new HttpError(404, '没有这个音源');
    const ctx = { signal: AbortSignal.timeout(deps.pluginTimeoutMs) };
    const search = await timed(async () => {
      const tracks = await plugin.search('晚风', ctx);
      return tracks[0] ? `找到 ${tracks.length} 首` : '没有结果';
    });
    let sampleId = '';
    try {
      const tracks = await plugin.search('a', ctx);
      sampleId = tracks[0]?.sourceTrackId ?? '';
    } catch {
      sampleId = '';
    }
    const play = await timed(async () => {
      if (!sampleId) throw new Error('没有可测试的歌曲');
      const result = await plugin.getPlayUrl(sampleId, ctx);
      if (!result.playable) throw new Error(result.reason || '没有播放地址');
      return '有播放地址';
    });
    const lyric = await timed(async () => {
      if (!sampleId) throw new Error('没有可测试的歌曲');
      const lines = await plugin.getLyric(sampleId, ctx);
      return lines.length ? `${lines.length} 行` : '没有歌词';
    });
    return { search, play, lyric };
  });

  app.post('/api/admin/sources/preview', async (request) => {
    guard(request);
    const incoming = ((request.body as { sources?: unknown[] })?.sources ?? []).map((item) => normalizeCustomSource(item));
    const names = new Map(deps.custom.list().map((item) => [item.name, item.id]));
    const conflicts = incoming.filter((item) => names.has(item.name)).map((item) => item.name);
    return { create: incoming.length - conflicts.length, conflicts };
  });

  app.post('/api/admin/sources/import', async (request) => {
    guard(request);
    const body = (request.body ?? {}) as { sources?: unknown[]; mode?: 'overwrite' | 'skip' | 'rename' };
    const mode = body.mode ?? 'skip';
    const existing = deps.custom.list();
    const byName = new Map(existing.map((item) => [item.name, item]));
    let created = 0;
    let skipped = 0;
    for (const raw of body.sources ?? []) {
      const config = normalizeCustomSource(raw);
      const clash = byName.get(config.name);
      if (!clash) {
        deps.custom.save(config);
        created += 1;
        continue;
      }
      if (mode === 'skip') {
        skipped += 1;
        continue;
      }
      if (mode === 'overwrite') {
        deps.custom.save({ ...config, id: clash.id });
        created += 1;
        continue;
      }
      let name = `${config.name} 2`;
      let n = 2;
      while (byName.has(name)) {
        n += 1;
        name = `${config.name} ${n}`;
      }
      const { id: _ignored, ...rest } = config;
      const saved = deps.custom.save({ ...rest, name });
      byName.set(saved.name, saved);
      created += 1;
    }
    return { created, skipped };
  });

  app.get('/api/admin/sources/export', async (request) => {
    guard(request);
    const secrets = (request.query as { secrets?: string }).secrets === '1';
    const sources = secrets ? deps.custom.list() : exportSources(deps.custom.list());
    return {
      sources,
      secretsIncluded: secrets,
      warning: secrets ? '这份导出包含密钥，请只保存在你自己的设备上' : '默认没有导出密钥字段',
    };
  });

  app.get('/api/admin/library', async (request) => {
    guard(request);
    const query = request.query as { q?: string; offset?: string; limit?: string };
    const offset = Math.max(0, Number(query.offset) || 0);
    const limit = Math.min(10000, Math.max(1, Number(query.limit) || 80));
    const page = queryLibrary(query.q ?? '', offset, limit);
    const duplicateKind = new Map<string, 'confirmed' | 'suspected'>();
    for (const group of listDuplicates()) {
      for (const track of group.tracks) duplicateKind.set(track.id, group.kind);
    }
    return {
      total: page.total,
      tracks: page.tracks.map((track) => ({
        ...track,
        duplicate: duplicateKind.has(track.id),
        duplicateKind: duplicateKind.get(track.id) ?? null,
      })),
    };
  });

  app.get('/api/admin/library/roots', async (request) => {
    guard(request);
    return { roots: listLibraryRoots() };
  });

  app.post('/api/admin/library/roots', async (request) => {
    guard(request);
    if (!isLoopback(request.ip)) throw new HttpError(403, '只能在这台设备上选择文件夹');
    const folder = String((request.body as { path?: string })?.path ?? '');
    const result = await scanLocalFolder(folder);
    return result;
  });

  app.delete('/api/admin/library/roots', async (request) => {
    guard(request);
    const folder = String((request.body as { path?: string })?.path ?? '');
    return { removed: removeLibraryRoot(folder) };
  });

  app.post('/api/admin/library/scan', async (request) => {
    guard(request);
    const folder = (request.body as { path?: string })?.path;
    return scanChosenRoots(folder || undefined);
  });

  app.get('/api/admin/library/scan', async (request) => {
    guard(request);
    return getScanProgress();
  });

  app.get('/api/admin/library/failures', async (request) => {
    guard(request);
    return { failures: listScanFailures() };
  });

  app.post('/api/admin/library/remove', async (request) => {
    guard(request);
    const ids = ((request.body as { ids?: string[] })?.ids ?? []).filter((id) => typeof id === 'string');
    const result = removeFromLibrary(ids);
    return { removed: result.removed, keptFiles: true, until: result.until };
  });

  app.post('/api/admin/library/undo', async (request) => {
    guard(request);
    return { restored: undoLibraryRemove() };
  });

  app.put('/api/admin/library/:id', async (request) => {
    guard(request);
    const id = (request.params as { id: string }).id;
    const body = (request.body ?? {}) as {
      title?: string;
      artist?: string;
      album?: string;
      writeTags?: boolean;
      coverBase64?: string;
      restoreCover?: boolean;
    };
    let cover: Buffer | null = null;
    if (body.coverBase64) {
      const raw = body.coverBase64.replace(/^data:[^,]+,/, '');
      cover = Buffer.from(raw, 'base64');
    }
    return updateLibraryTrack(id, {
      title: String(body.title ?? ''),
      artist: String(body.artist ?? ''),
      album: String(body.album ?? ''),
      writeTags: body.writeTags === true,
      cover,
      restoreCover: body.restoreCover === true,
    });
  });

  app.get('/api/admin/library/duplicates', async (request) => {
    guard(request);
    const groups = listDuplicates();
    for (const group of groups) {
      for (const track of group.tracks) {
        const facts = await describeDuplicateFile(track.filePath, track.fileSize);
        track.fileSize = facts.fileSize;
        track.bitrate = facts.bitrate;
      }
    }
    return { groups };
  });

  app.post('/api/admin/library/duplicates', async (request) => {
    guard(request);
    const body = (request.body ?? {}) as { action?: 'keep' | 'merge' | 'ignore'; ids?: string[]; keepId?: string };
    if (body.action !== 'keep' && body.action !== 'merge' && body.action !== 'ignore') {
      throw new HttpError(400, '请选择保留、合并或忽略');
    }
    resolveDuplicates(body.action, body.ids ?? [], body.keepId ?? '');
    return { ok: true };
  });

  app.get('/api/admin/playlists', async (request) => {
    guard(request);
    return { playlists: deps.store.list() };
  });

  app.post('/api/admin/playlists', async (request, reply) => {
    guard(request);
    const name = String((request.body as { name?: string })?.name ?? '');
    return reply.code(201).send({ playlist: deps.store.create(name) });
  });

  app.patch('/api/admin/playlists/:id', async (request) => {
    guard(request);
    const id = (request.params as { id: string }).id;
    return { playlist: deps.store.rename(id, String((request.body as { name?: string })?.name ?? '')) };
  });

  app.delete('/api/admin/playlists/:id', async (request) => {
    guard(request);
    const id = (request.params as { id: string }).id;
    return deps.store.removeWithUndo(id);
  });

  app.post('/api/admin/playlists/:id/undo', async (request) => {
    guard(request);
    const id = (request.params as { id: string }).id;
    return { playlist: deps.store.undoRemove(id) };
  });

  app.post('/api/admin/playlists/reorder', async (request) => {
    guard(request);
    const ids = ((request.body as { ids?: string[] })?.ids ?? []).filter((id) => typeof id === 'string');
    return { playlists: deps.store.reorder(ids) };
  });

  app.get('/api/admin/playlists/:id', async (request) => {
    guard(request);
    return { playlist: deps.store.get((request.params as { id: string }).id) };
  });

  app.post('/api/admin/playlists/:id/tracks/bulk', async (request) => {
    guard(request);
    const id = (request.params as { id: string }).id;
    const tracks = ((request.body as { tracks?: Array<Record<string, unknown>> })?.tracks ?? []);
    const saved = [];
    for (const track of tracks) {
      saved.push(
        deps.store.addTrack(id, {
          source: String(track.source ?? ''),
          sourceTrackId: String(track.sourceTrackId ?? ''),
          title: String(track.title ?? ''),
          artist: String(track.artist ?? ''),
          album: String(track.album ?? ''),
          durationMs: Number(track.durationMs ?? 0),
        }).track,
      );
    }
    return { tracks: saved };
  });

  app.post('/api/admin/playlists/:id/tracks/remove', async (request) => {
    guard(request);
    const id = (request.params as { id: string }).id;
    const ids = ((request.body as { ids?: string[] })?.ids ?? []).filter((item) => typeof item === 'string');
    return { playlist: deps.store.removeTracks(id, ids) };
  });

  app.post('/api/admin/playlists/:id/tracks/reorder', async (request) => {
    guard(request);
    const id = (request.params as { id: string }).id;
    const ids = ((request.body as { ids?: string[] })?.ids ?? []).filter((item) => typeof item === 'string');
    return { playlist: deps.store.reorderTracks(id, ids) };
  });

  app.get('/api/admin/playlists/export', async (request) => {
    guard(request);
    return { playlists: deps.store.list().map((item) => deps.store.get(item.id)) };
  });

  app.post('/api/admin/playlists/import', async (request) => {
    guard(request);
    const playlists = ((request.body as { playlists?: Array<{ name?: string; tracks?: Array<Record<string, unknown>> }> })
      ?.playlists ?? []);
    let created = 0;
    for (const playlist of playlists) {
      const saved = deps.store.create(String(playlist.name ?? '导入的歌单'));
      for (const track of playlist.tracks ?? []) {
        deps.store.addTrack(saved.id, {
          source: String(track.source ?? 'local'),
          sourceTrackId: String(track.sourceTrackId ?? track.id ?? 'x'),
          title: String(track.title ?? '未命名'),
          artist: String(track.artist ?? ''),
          album: String(track.album ?? ''),
          durationMs: Number(track.durationMs ?? 0),
        });
      }
      created += 1;
    }
    return { created };
  });

  app.get('/api/admin/access', async (request) => {
    guard(request);
    return deps.auth.accessView();
  });

  app.post('/api/admin/access/lan', async (request) => {
    guard(request);
    const body = (request.body ?? {}) as { enabled?: boolean; password?: string };
    return deps.auth.setLan(Boolean(body.enabled), body.password);
  });

  app.post('/api/admin/access/password', async (request) => {
    guard(request);
    deps.auth.setPassword(String((request.body as { password?: string })?.password ?? ''));
    return { ok: true };
  });

  app.delete('/api/admin/access/sessions/:id', async (request) => {
    guard(request);
    deps.auth.dropSession((request.params as { id: string }).id);
    return { ok: true };
  });
}

export type { LibraryRow };
