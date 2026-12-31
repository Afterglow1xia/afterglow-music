/** 手机没有本机网页服务时，管理后台仍用同一套页面，数据留在这台设备上。 */

import {
  importPhoneSources,
  listPhoneCustomSources,
  phoneExamples,
  previewPhoneImport,
  probePhoneSource,
  removePhoneCustomSource,
  savePhoneCustomSource,
  setPhoneCustomSourceEnabled,
  testPhoneCustomSource,
} from '../standalone/phone-sources';
import type { CustomSourceConfig } from '../../../shared/types';
import { phoneLibraryAdmin, type LibraryTrack } from './phone-library';
import { exportSources, sourceImportNotice } from '../../../shared/source-export';

const TOKEN = 'phone-local';
const SOURCES = 'feimao.admin.sources';
const ROOTS = 'feimao.admin.roots';

type PhoneTrack = LibraryTrack;

interface PhoneSource {
  id: string;
  name: string;
  enabled: boolean;
  baseUrl: string;
  kind: 'custom' | 'built-in';
}

function readJson<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || '') as T;
  } catch {
    return fallback;
  }
}

function tracks(): PhoneTrack[] {
  return readJson<PhoneTrack[]>('feimao.local.tracks', []);
}

function sources(): PhoneSource[] {
  const custom = listPhoneCustomSources().map((item) => ({
    ...item,
    kind: 'custom' as const,
    searchPath: item.search?.path ?? '',
    playPath: item.getPlayUrl?.path ?? '',
    lyricPath: item.getLyric?.path ?? '',
  }));
  return [
    { id: 'local', name: '本地', enabled: true, baseUrl: '', kind: 'built-in' },
    ...custom,
  ];
}

/** 「添加音源」页用的 /api/custom-sources 接口，手机上和后台共用同一份配置。 */
function customSourcesApi(url: URL, method: string, body: Record<string, unknown>): unknown | undefined {
  const path = url.pathname;
  if (!path.startsWith('/api/custom-sources')) return undefined;
  if (path === '/api/custom-sources' && method === 'GET') return { sources: listPhoneCustomSources() };
  if (path === '/api/custom-sources' && method === 'POST') return { source: savePhoneCustomSource(body) };
  if (path === '/api/custom-sources/test' && method === 'POST') {
    const config = (body.config ?? {}) as CustomSourceConfig;
    return testPhoneCustomSource({ ...config, headers: config.headers ?? {} }, typeof body.keyword === 'string' ? body.keyword : '');
  }
  if (path === '/api/custom-sources/examples') return phoneExamples();
  if (path === '/api/custom-sources/export') return { sources: exportSources(listPhoneCustomSources()), secretsIncluded: false };
  if (path === '/api/custom-sources/import' && method === 'POST') {
    const list = Array.isArray(body.sources) ? body.sources : [];
    importPhoneSources(list, body.replace ? 'overwrite' : 'rename');
    return { sources: listPhoneCustomSources(), notice: sourceImportNotice(list) };
  }
  const one = path.match(/^\/api\/custom-sources\/([^/]+)$/);
  if (one && method === 'PUT') return { source: savePhoneCustomSource(body, decodeURIComponent(one[1])) };
  if (one && method === 'DELETE') {
    removePhoneCustomSource(decodeURIComponent(one[1]));
    return { ok: true };
  }
  return { ok: true };
}

export function dispatchAdmin(url: URL, method: string, body: Record<string, unknown>, memoryLookup?: (id: string) => string | undefined): unknown | undefined {
  const path = url.pathname;
  const customApi = customSourcesApi(url, method, body);
  if (customApi !== undefined) return customApi;
  if (!path.startsWith('/api/admin/')) return undefined;
  if (path === '/api/admin/bootstrap') return { token: TOKEN, port: 0, localUrl: 'app://admin' };
  if (path === '/api/admin/overview') {
    const list = sources();
    return {
      tracks: tracks().length,
      playlists: readJson<unknown[]>('feimao.playlists.v1', []).length,
      sources: list.map((source) => ({ id: source.id, name: source.name, enabled: source.enabled })),
      cache: { cover: 0, lyric: 0, audio: 0, total: 0 },
    };
  }
  if (path === '/api/admin/cache/clear' && method === 'POST') return { freed: 0 };
  if (path === '/api/admin/sources' && method === 'GET') return { sources: sources() };
  if (path === '/api/admin/sources' && method === 'POST') {
    return { source: { ...savePhoneCustomSource(body), kind: 'custom' } };
  }
  const sourceId = path.match(/^\/api\/admin\/sources\/([^/]+)$/);
  if (sourceId && method === 'PUT') {
    const id = decodeURIComponent(sourceId[1]);
    const previous = listPhoneCustomSources().find((item) => item.id === id) ?? {};
    // 编辑时没重新填密钥就保留原来的请求头
    const headers = body.headers ?? (previous as { headers?: Record<string, string> }).headers ?? {};
    return { source: { ...savePhoneCustomSource({ ...previous, ...body, headers }, id), kind: 'custom' } };
  }
  if (sourceId && method === 'DELETE') {
    removePhoneCustomSource(decodeURIComponent(sourceId[1]));
    return { ok: true };
  }
  const enabled = path.match(/^\/api\/admin\/sources\/([^/]+)\/enabled$/);
  if (enabled && method === 'POST') {
    const id = decodeURIComponent(enabled[1]);
    if (id !== 'local') setPhoneCustomSourceEnabled(id, Boolean(body.enabled));
    return { source: sources().find((item) => item.id === id) };
  }
  const testMatch = path.match(/^\/api\/admin\/sources\/([^/]+)\/test$/);
  if (testMatch && method === 'POST') return probePhoneSource(decodeURIComponent(testMatch[1]));
  if (path === '/api/admin/sources/export') return { sources: exportSources(listPhoneCustomSources()), warning: '默认没有导出密钥字段', secretsIncluded: false };
  if (path === '/api/admin/sources/preview' && method === 'POST') return previewPhoneImport(body.sources);
  if (path === '/api/admin/sources/import' && method === 'POST') {
    const mode = body.mode === 'overwrite' || body.mode === 'rename' ? body.mode : 'skip';
    return { ...importPhoneSources(body.sources, mode), notice: sourceImportNotice(body.sources) };
  }
  if (path === '/api/admin/library' || path.startsWith('/api/admin/library/')) {
    return phoneLibraryAdmin(url, method, body, memoryLookup);
  }
  const playlistResult = playlistAdmin(path, method, body);
  if (playlistResult !== undefined) return playlistResult;
  if (path === '/api/admin/access') {
    return { lanEnabled: false, hasPassword: false, lockedUntil: null, port: 0, localUrl: '应用内', lanUrls: [], sessions: [] };
  }
  if (path === '/api/admin/access/lan') throw new Error('手机版没有局域网网页服务');
  if (path === '/api/admin/access/password') return { ok: true };
  throw new Error('手机版暂不支持这个管理功能');
}

interface PhonePlaylist {
  id: string;
  name: string;
  trackCount: number;
  createdAt: string;
  updatedAt: string;
  tracks: { id: string; title: string; artist: string; album: string; durationMs: number; source: string; sourceTrackId: string; addedAt: string; playlistId: string }[];
}

const undo = new Map<string, { playlist: PhonePlaylist; until: number }>();

function playlists(): PhonePlaylist[] {
  return readJson<PhonePlaylist[]>('feimao.playlists.v1', []);
}

function savePlaylists(list: PhonePlaylist[]): void {
  localStorage.setItem('feimao.playlists.v1', JSON.stringify(list));
}

function playlistAdmin(path: string, method: string, body: Record<string, unknown>): unknown | undefined {
  if (!path.startsWith('/api/admin/playlists')) return undefined;
  if (path === '/api/admin/playlists' && method === 'GET') {
    return { playlists: playlists().map(({ tracks: _tracks, ...item }) => ({ ...item, trackCount: item.trackCount })) };
  }
  if (path === '/api/admin/playlists' && method === 'POST') {
    const now = new Date().toISOString();
    const playlist: PhonePlaylist = {
      id: crypto.randomUUID(),
      name: String(body.name || '').trim(),
      trackCount: 0,
      createdAt: now,
      updatedAt: now,
      tracks: [],
    };
    if (!playlist.name) throw new Error('请填写歌单名称');
    savePlaylists([playlist, ...playlists()]);
    return { playlist };
  }
  if (path === '/api/admin/playlists/reorder' && method === 'POST') {
    const ids = (body.ids as string[]) || [];
    const byId = new Map(playlists().map((item) => [item.id, item]));
    savePlaylists(ids.map((id) => byId.get(id)).filter((item): item is PhonePlaylist => Boolean(item)));
    return { playlists: playlists() };
  }
  if (path === '/api/admin/playlists/export') return { playlists: playlists() };
  if (path === '/api/admin/playlists/import' && method === 'POST') return { created: 0 };
  const undoMatch = path.match(/^\/api\/admin\/playlists\/([^/]+)\/undo$/);
  if (undoMatch && method === 'POST') {
    const saved = undo.get(decodeURIComponent(undoMatch[1]));
    if (!saved || saved.until < Date.now()) throw new Error('撤销时间已过');
    savePlaylists([saved.playlist, ...playlists()]);
    return { playlist: saved.playlist };
  }
  const one = path.match(/^\/api\/admin\/playlists\/([^/]+)$/);
  if (!one) return { ok: true };
  const id = decodeURIComponent(one[1]);
  if (method === 'GET') {
    const playlist = playlists().find((item) => item.id === id);
    if (!playlist) throw new Error('没有这个歌单');
    return { playlist };
  }
  if (method === 'PATCH') {
    const list = playlists().map((item) => (item.id === id ? { ...item, name: String(body.name || item.name), updatedAt: new Date().toISOString() } : item));
    savePlaylists(list);
    return { playlist: list.find((item) => item.id === id) };
  }
  if (method === 'DELETE') {
    const playlist = playlists().find((item) => item.id === id);
    if (!playlist) throw new Error('没有这个歌单');
    undo.set(id, { playlist, until: Date.now() + 5000 });
    savePlaylists(playlists().filter((item) => item.id !== id));
    return { until: Date.now() + 5000 };
  }
  return { ok: true };
}
