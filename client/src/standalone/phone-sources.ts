/** 手机上的自定义 HTTP 音源：配置存在本机，搜索、播放地址和歌词直接从手机请求对方接口。 */

import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { AggregatedTrack, CustomCapability, CustomSourceConfig, CustomTestResult, LyricLine, SourceMeta } from '../../../shared/types';

const KEY = 'feimao.admin.sources';
const BLOCKED = /unlock|unblock|\/song\/url\/v1/i;

type Stored = Partial<CustomSourceConfig> & { id: string; name: string; enabled: boolean; baseUrl: string; kind?: string };

function readStored(): Stored[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]') as Stored[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeStored(list: Stored[]): void {
  localStorage.setItem(KEY, JSON.stringify(list));
}

export function listPhoneCustomSources(): CustomSourceConfig[] {
  return readStored().map((item) => ({
    ...item,
    headers: item.headers && typeof item.headers === 'object' ? item.headers : {},
    enabled: item.enabled !== false,
  })) as CustomSourceConfig[];
}

function fail(message: string): never {
  throw new Error(message);
}

export function normalizePhoneSource(input: unknown, fallbackId?: string): CustomSourceConfig {
  if (!input || typeof input !== 'object') fail('音源配置不是一个对象');
  const raw = input as Record<string, unknown>;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name) fail('请填写音源名称');
  if (name.length > 20) fail('音源名称请控制在 20 个字以内');
  const baseUrl = typeof raw.baseUrl === 'string' ? raw.baseUrl.trim().replace(/\/$/, '') : '';
  if (!baseUrl) fail('请填写接口根地址');
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    fail('接口根地址不是合法的网址，需要以 http:// 或 https:// 开头');
  }
  if (parsed!.protocol !== 'http:' && parsed!.protocol !== 'https:') fail('接口根地址只支持 http 或 https');
  if (/unlock|unblock/i.test(baseUrl)) fail('根地址里不能包含解锁字样');
  const idRaw = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : fallbackId;
  const id = idRaw && /^c-[a-z0-9-]{4,40}$/.test(idRaw) ? idRaw : 'c-' + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
  const headers: Record<string, string> = {};
  if (raw.headers && typeof raw.headers === 'object' && !Array.isArray(raw.headers)) {
    for (const [key, value] of Object.entries(raw.headers as Record<string, unknown>)) {
      if (typeof value === 'string') headers[key] = value;
    }
  }
  const config: CustomSourceConfig = { id, name, enabled: raw.enabled !== false, baseUrl, headers };
  for (const key of ['search', 'getPlayUrl', 'getLyric', 'getCover', 'getPlaylist'] as const) {
    const cap = raw[key];
    if (cap && typeof cap === 'object' && typeof (cap as CustomCapability).path === 'string' && (cap as CustomCapability).path.trim()) {
      config[key] = { ...(cap as CustomCapability), method: (cap as CustomCapability).method === 'POST' ? 'POST' : 'GET', path: (cap as CustomCapability).path.trim() };
    }
  }
  return config;
}

export function savePhoneCustomSource(input: unknown, id?: string): CustomSourceConfig {
  const config = normalizePhoneSource(input, id);
  const list = readStored();
  const index = list.findIndex((item) => item.id === config.id);
  const stored = { ...config, kind: 'custom' };
  if (index >= 0) list[index] = { ...list[index], ...stored };
  else list.unshift(stored);
  writeStored(list);
  return config;
}

export function removePhoneCustomSource(id: string): void {
  writeStored(readStored().filter((item) => item.id !== id));
}

export function setPhoneCustomSourceEnabled(id: string, enabled: boolean): CustomSourceConfig | undefined {
  const list = readStored().map((item) => (item.id === id ? { ...item, enabled } : item));
  writeStored(list);
  return listPhoneCustomSources().find((item) => item.id === id);
}

export function phoneSourceMeta(): SourceMeta[] {
  return listPhoneCustomSources().map((source) => ({
    id: source.id,
    name: source.name,
    stability: 'unstable' as const,
    configured: /^https?:\/\//i.test(source.baseUrl),
    enabled: source.enabled,
    description: '你自己填写的 HTTP 接口。只播放对方返回的地址。',
    stabilityNote: '自定义接口。对方没给出可播放地址时，这首歌会显示为不可播。',
  }));
}

function fillTemplate(template: string, vars: Record<string, string>, encode: boolean): string {
  return template.replace(/\{(keyword|id|page)\}/g, (_raw, key: string) => {
    const value = vars[key] ?? '';
    return encode ? encodeURIComponent(value) : value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  });
}

export function getByPath(data: unknown, path: string | undefined): unknown {
  const trimmed = path?.trim() ?? '';
  if (!trimmed) return undefined;
  let current: unknown = data;
  for (const part of trimmed.split('.')) {
    if (current == null) return undefined;
    if (Array.isArray(current)) {
      const index = Number(part);
      if (!Number.isInteger(index)) return undefined;
      current = current[index];
    } else if (typeof current === 'object') {
      current = (current as Record<string, unknown>)[part];
    } else return undefined;
  }
  return current;
}

function asText(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim();
  if (!Array.isArray(value)) return '';
  return value
    .map((item) => (typeof item === 'string' || typeof item === 'number' ? String(item).trim() : item && typeof item === 'object' && 'name' in item ? String((item as { name?: unknown }).name ?? '').trim() : ''))
    .filter(Boolean)
    .join('、');
}

function readDuration(value: unknown, unit: CustomCapability['durationUnit']): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) return 0;
  return unit === 's' ? Math.round(numeric * 1000) : Math.round(numeric);
}

export function parseLrcText(lrc: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const raw of lrc.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const tags = [...raw.matchAll(/\[(\d+):(\d+)(?:[.:](\d+))?\]/g)];
    if (!tags.length) continue;
    const text = raw.replace(/\[[^\]]+\]/g, '').trim();
    if (!text) continue;
    for (const tag of tags) {
      const fraction = tag[3] ? Number('0.' + tag[3]) : 0;
      lines.push({ time: Number(tag[1]) * 60 + Number(tag[2]) + fraction, text });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

function readLyrics(value: unknown): LyricLine[] {
  if (typeof value === 'string') return parseLrcText(value);
  if (!Array.isArray(value)) return [];
  const lines: LyricLine[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const time = Number(record.time ?? record.t ?? 0);
    const text = asText(record.text ?? record.lineLyric ?? record.lyric);
    if (!text || !Number.isFinite(time) || time < 0) continue;
    lines.push({ time, text });
  }
  return lines.sort((a, b) => a.time - b.time);
}

function usable(cap: CustomCapability | undefined): cap is CustomCapability {
  return Boolean(cap && cap.path.trim());
}

async function httpText(url: string, method: 'GET' | 'POST', headers: Record<string, string>, body: string | undefined, timeoutMs: number): Promise<{ status: number; text: string }> {
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('CapacitorHttp')) {
    try {
      const response = await CapacitorHttp.request({
        url,
        method,
        headers,
        data: body,
        responseType: 'text',
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
      });
      const data = response.data as unknown;
      return { status: response.status, text: typeof data === 'string' ? data : JSON.stringify(data ?? '') };
    } catch (error) {
      throw new Error('连不上这个地址：' + (error instanceof Error ? error.message : '网络请求失败'));
    }
  }
  let response: Response;
  try {
    response = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') throw new Error('请求超时');
    throw new Error('连不上这个地址（网络不通，或对方不允许网页跨域访问）');
  }
  return { status: response.status, text: await response.text() };
}

async function requestJson(config: CustomSourceConfig, cap: CustomCapability, vars: Record<string, string>, timeoutMs = 8000): Promise<unknown> {
  if (BLOCKED.test(config.baseUrl) || BLOCKED.test(cap.path) || (cap.body && BLOCKED.test(cap.body))) {
    throw new Error('已拒绝带有解锁或会员音质字样的地址，请改用对方的普通接口');
  }
  const base = config.baseUrl.replace(/\/$/, '');
  const path = cap.path.startsWith('/') ? cap.path : '/' + cap.path;
  const url = new URL(fillTemplate(path, vars, true), base + '/').toString();
  const headers: Record<string, string> = { Accept: 'application/json,text/plain,*/*', ...config.headers };
  let body: string | undefined;
  if (cap.method === 'POST') {
    body = fillTemplate(cap.body?.trim() || '{}', { page: '1', ...vars }, false);
    headers['Content-Type'] = 'application/json';
  }
  const response = await httpText(url, cap.method, headers, body, timeoutMs);
  if (response.status < 200 || response.status >= 300) throw new Error('接口返回 ' + response.status);
  if (response.text.length > 2_000_000) throw new Error('接口返回的内容太大');
  try {
    return JSON.parse(response.text) as unknown;
  } catch {
    throw new Error('接口返回的不是 JSON，请核对地址是否填对');
  }
}

interface FoundTrack {
  sourceTrackId: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  playable: boolean | null;
  unavailableReason?: string;
}

function mapList(payload: unknown, cap: CustomCapability): FoundTrack[] {
  const list = getByPath(payload, cap.listPath || 'list');
  if (!Array.isArray(list)) throw new Error('没有找到歌曲列表。请检查「列表位置」是否和接口返回的 JSON 对得上');
  const out: FoundTrack[] = [];
  for (const item of list) {
    const id = asText(getByPath(item, cap.idPath || 'id'));
    const title = asText(getByPath(item, cap.titlePath || 'title'));
    if (!id || !title) continue;
    out.push({
      sourceTrackId: id.slice(0, 64),
      title: title.slice(0, 200),
      artist: (asText(getByPath(item, cap.artistPath || 'artist')) || '未知歌手').slice(0, 200),
      album: asText(getByPath(item, cap.albumPath || 'album')).slice(0, 200),
      durationMs: readDuration(getByPath(item, cap.durationPath || 'duration'), cap.durationUnit),
      playable: null,
    });
  }
  return out.slice(0, 30);
}

async function searchOne(config: CustomSourceConfig, query: string): Promise<FoundTrack[]> {
  if (!usable(config.search)) throw new Error('这个自定义音源还没有填写搜索');
  const tracks = mapList(await requestJson(config, config.search, { keyword: query, page: '1' }), config.search);
  if (!usable(config.getPlayUrl)) return tracks.map((track) => ({ ...track, playable: false, unavailableReason: '还没有填写播放地址' }));
  return tracks;
}

export async function searchPhoneCustomSources(query: string): Promise<{ tracks: AggregatedTrack[]; sourceErrors: { source: string; name: string; message: string }[] }> {
  const enabled = listPhoneCustomSources().filter((source) => source.enabled);
  const tracks: AggregatedTrack[] = [];
  const sourceErrors: { source: string; name: string; message: string }[] = [];
  const settled = await Promise.all(enabled.map(async (source) => {
    try {
      return { source, found: await searchOne(source, query) };
    } catch (error) {
      return { source, error: error instanceof Error ? error.message : '搜索失败' };
    }
  }));
  for (const item of settled) {
    if ('error' in item && item.error) {
      sourceErrors.push({ source: item.source.id, name: item.source.name, message: item.error });
      continue;
    }
    for (const track of item.found ?? []) {
      tracks.push({
        key: item.source.id + '|' + track.sourceTrackId,
        title: track.title,
        artist: track.artist,
        album: track.album,
        durationMs: track.durationMs,
        coverSource: item.source.id,
        coverTrackId: track.sourceTrackId,
        sources: [{ source: item.source.id, sourceName: item.source.name, sourceTrackId: track.sourceTrackId, playable: track.playable, ...(track.unavailableReason ? { unavailableReason: track.unavailableReason } : {}) }],
      });
    }
  }
  return { tracks, sourceErrors };
}

export async function resolvePhoneCustomPlayback(sourceId: string, trackId: string): Promise<{ playable: true; streamUrl: string }> {
  const config = listPhoneCustomSources().find((source) => source.id === sourceId);
  if (!config) throw new Error('请先添加自己的音源，或播放本地音乐');
  if (!config.enabled) throw new Error('音源「' + config.name + '」已停用');
  if (!usable(config.getPlayUrl)) throw new Error('这个音源没有配置播放地址');
  const payload = await requestJson(config, config.getPlayUrl, { id: trackId, page: '1' });
  const url = asText(getByPath(payload, config.getPlayUrl.urlPath || 'url'));
  if (!url) throw new Error('接口没有返回可播放地址（可能受版权或会员限制）');
  if (BLOCKED.test(url)) throw new Error('已拒绝带有解锁或会员音质字样的地址');
  if (!/^https?:\/\//i.test(url)) throw new Error('播放地址不是网页链接');
  return { playable: true, streamUrl: url };
}

export async function phoneCustomLyrics(sourceId: string, trackId: string): Promise<LyricLine[]> {
  const config = listPhoneCustomSources().find((source) => source.id === sourceId);
  if (!config || !config.enabled || !usable(config.getLyric)) return [];
  const payload = await requestJson(config, config.getLyric, { id: trackId, page: '1' });
  return readLyrics(getByPath(payload, config.getLyric.lyricPath || 'lyric'));
}

export async function testPhoneCustomSource(config: CustomSourceConfig, keyword: string): Promise<CustomTestResult> {
  try {
    const tracks = await searchOne(config, keyword.trim() || '晚风');
    return { ok: true, tracks: tracks.slice(0, 8).map((track) => ({ id: track.sourceTrackId, title: track.title, artist: track.artist, album: track.album, durationMs: track.durationMs })) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '测试失败' };
  }
}

export interface Probe {
  ok: boolean;
  ms: number;
  detail: string;
}

async function timed(task: () => Promise<string>): Promise<Probe> {
  const start = Date.now();
  try {
    const detail = await task();
    return { ok: true, ms: Date.now() - start, detail };
  } catch (error) {
    return { ok: false, ms: Date.now() - start, detail: error instanceof Error ? error.message : '失败' };
  }
}

/** 管理页的测试：分别测搜索、播放地址、歌词，如实记录耗时和失败原因。 */
export async function probePhoneSource(id: string): Promise<{ search: Probe; play: Probe; lyric: Probe }> {
  if (id === 'local') {
    const local = { ok: true, ms: 0, detail: '本机文件，不需要联网' };
    return { search: local, play: local, lyric: local };
  }
  const config = listPhoneCustomSources().find((source) => source.id === id);
  if (!config) throw new Error('没有这个音源');
  let sample: FoundTrack[] = [];
  const search = await timed(async () => {
    sample = await searchOne(config, '晚风');
    return sample.length ? '找到 ' + sample.length + ' 首' : '没有结果';
  });
  const sampleId = sample[0]?.sourceTrackId ?? '';
  const play = await timed(async () => {
    if (!sampleId) throw new Error(search.ok ? '没有可测试的歌曲' : '搜索失败，无法测试播放地址');
    const result = await resolvePhoneCustomPlayback(config.id, sampleId);
    if (!result.streamUrl) throw new Error('没有播放地址');
    return '有播放地址';
  });
  const lyric = await timed(async () => {
    if (!usable(config.getLyric)) throw new Error('没有填写歌词路径');
    if (!sampleId) throw new Error('没有可测试的歌曲');
    const lines = await phoneCustomLyrics(config.id, sampleId);
    return lines.length ? lines.length + ' 行' : '没有歌词';
  });
  return { search, play, lyric };
}

export function previewPhoneImport(input: unknown): { create: number; conflicts: string[] } {
  const incoming = (Array.isArray(input) ? input : []).map((item) => normalizePhoneSource(item));
  const names = new Set(listPhoneCustomSources().map((item) => item.name));
  const conflicts = incoming.filter((item) => names.has(item.name)).map((item) => item.name);
  return { create: incoming.length - conflicts.length, conflicts };
}

export function importPhoneSources(input: unknown, mode: 'overwrite' | 'skip' | 'rename'): { created: number; skipped: number } {
  const incoming = (Array.isArray(input) ? input : []).map((item) => normalizePhoneSource(item));
  let created = 0;
  let skipped = 0;
  for (const item of incoming) {
    const existing = listPhoneCustomSources().find((saved) => saved.name === item.name);
    if (existing && mode === 'skip') {
      skipped += 1;
      continue;
    }
    if (existing && mode === 'overwrite') {
      savePhoneCustomSource({ ...item, id: existing.id, enabled: existing.enabled });
      created += 1;
      continue;
    }
    if (existing && mode === 'rename') {
      savePhoneCustomSource({ ...item, id: undefined, name: (item.name + ' 副本').slice(0, 20) });
      created += 1;
      continue;
    }
    savePhoneCustomSource({ ...item, id: undefined });
    created += 1;
  }
  return { created, skipped };
}

export function phoneExamples(): { selfBase: string; demo: CustomSourceConfig; netease: CustomSourceConfig; kugou: CustomSourceConfig } {
  const demo: CustomSourceConfig = {
    id: 'c-demohttp', name: '演示接口示例', enabled: true, baseUrl: 'https://example.com', headers: {},
    search: { method: 'GET', path: '/search?keyword={keyword}', listPath: 'list' },
    getPlayUrl: { method: 'GET', path: '/play?id={id}', urlPath: 'url' },
    getLyric: { method: 'GET', path: '/lyric?id={id}', lyricPath: 'lrc' },
  };
  const netease: CustomSourceConfig = {
    id: 'c-neteaseapi', name: '网易云自建接口模板', enabled: false, baseUrl: 'http://127.0.0.1:3000', headers: {},
    search: { method: 'GET', path: '/search?keywords={keyword}&type=1&limit=20', listPath: 'result.songs', idPath: 'id', titlePath: 'name', artistPath: 'artists.0.name', albumPath: 'album.name', durationPath: 'duration' },
    getPlayUrl: { method: 'GET', path: '/song/url?id={id}', urlPath: 'data.0.url' },
    getLyric: { method: 'GET', path: '/lyric?id={id}', lyricPath: 'lrc.lyric' },
  };
  return { selfBase: '', demo, netease, kugou: { ...netease, id: 'c-kugouapi', name: '酷狗自建接口模板' } };
}
