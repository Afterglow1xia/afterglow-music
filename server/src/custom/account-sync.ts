/** 账号与歌单同步：只请求用户自己填写的自建 HTTP 接口，不内置任何第三方平台地址。 */

import type { CustomSourceConfig } from '../../../shared/types';
import { HttpError } from '../errors';
import type { NewTrack, PlaylistStore } from '../playlists';
import { kugouTemplate, neteaseTemplate } from './examples';
import type { CustomSourceStore } from './store';

export type SyncPlatform = 'netease' | 'kugou';

export interface SyncProfile {
  uid: string;
  nickname: string;
  avatarUrl: string;
}

export interface SyncPlaylist {
  id: string;
  name: string;
  trackCount: number;
  coverUrl: string;
}

const TIMEOUT_MS = 12000;

function platformName(platform: SyncPlatform): string {
  return platform === 'netease' ? '网易云' : '酷狗';
}

export function readPlatform(value: unknown): SyncPlatform {
  if (value === 'netease' || value === 'kugou') return value;
  throw new HttpError(400, '请选择平台：网易云或酷狗');
}

export function validateApiBase(value: unknown): string {
  const base = typeof value === 'string' ? value.trim().replace(/\/+$/, '') : '';
  if (!base) throw new HttpError(400, '请填写自建接口根地址，例如 http://127.0.0.1:3000');
  let parsed: URL;
  try {
    parsed = new URL(base);
  } catch {
    throw new HttpError(400, '自建接口根地址不是合法网址，需要以 http:// 或 https:// 开头');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new HttpError(400, '自建接口根地址只支持 http 或 https');
  }
  if (/unlock|unblock/i.test(base)) throw new HttpError(400, '根地址里不能包含解锁字样');
  return base;
}

function cleanCookie(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n]/g, ' ').trim().slice(0, 8000);
}

function cleanText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function pick(obj: unknown, keys: string[]): unknown {
  if (!obj || typeof obj !== 'object') return undefined;
  const record = obj as Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

async function callApi(base: string, path: string, cookie: string, platform: SyncPlatform): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (cookie) headers.Cookie = cookie;
  let response: Response;
  try {
    response = await fetch(base + path, { headers, signal: controller.signal });
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError';
    throw new HttpError(
      502,
      aborted
        ? '连接自建' + platformName(platform) + '接口超时，请确认接口已启动、地址和端口正确'
        : '连不上自建' + platformName(platform) + '接口（' + base + '）。请确认接口已启动；如果 Afterglow 服务和接口不在同一台机器，请把 127.0.0.1 换成那台机器的局域网 IP',
    );
  } finally {
    clearTimeout(timer);
  }
  if (response.status === 401 || response.status === 403) {
    throw new HttpError(401, '自建' + platformName(platform) + '接口提示未登录或无权限，请检查账号 Cookie 是否正确、是否已过期');
  }
  if (response.status === 404) {
    throw new HttpError(502, '自建接口没有 ' + path.split('?')[0] + ' 这个路径，请确认填写的是' + platformName(platform) + '兼容的自建 API 根地址');
  }
  const text = await response.text();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new HttpError(502, '自建接口返回的不是 JSON，请确认根地址指向的是' + platformName(platform) + '兼容 API 服务');
  }
  const record = asRecord(data);
  if (!Object.keys(record).length && !Array.isArray(data)) throw new HttpError(502, '自建接口返回了空数据');
  const code = typeof record.code === 'number' ? record.code : undefined;
  if (code === 301 || code === 401 || code === 403) {
    throw new HttpError(401, '自建' + platformName(platform) + '接口提示需要登录，请填写有效的账号 Cookie 后重试');
  }
  if (!response.ok) {
    throw new HttpError(502, '自建接口返回错误（HTTP ' + response.status + '），请检查接口日志');
  }
  return record;
}

function withCookieQuery(path: string, cookie: string): string {
  // 部分自建接口从查询参数读取 cookie，这里同时带上，兼容两种写法。
  if (!cookie) return path;
  return path + (path.includes('?') ? '&' : '?') + 'cookie=' + encodeURIComponent(cookie);
}

function neteaseProfile(detail: Record<string, unknown>, fallbackUid: string): SyncProfile {
  const profile = asRecord(detail.profile);
  return {
    uid: cleanText(pick(profile, ['userId'])) || fallbackUid,
    nickname: cleanText(pick(profile, ['nickname'])),
    avatarUrl: cleanText(pick(profile, ['avatarUrl'])),
  };
}

function mapNeteasePlaylists(body: Record<string, unknown>): SyncPlaylist[] {
  return asArray(body.playlist)
    .map((item) => {
      const row = asRecord(item);
      return {
        id: cleanText(pick(row, ['id'])),
        name: cleanText(pick(row, ['name'])) || '未命名歌单',
        trackCount: Number(pick(row, ['trackCount']) ?? 0) || 0,
        coverUrl: cleanText(pick(row, ['coverImgUrl', 'picUrl'])),
      };
    })
    .filter((item) => item.id);
}

function findKugouList(body: Record<string, unknown>): unknown[] {
  if (Array.isArray(body.data)) return body.data;
  const data = asRecord(body.data);
  for (const key of ['info', 'list', 'lists', 'playlist', 'special_list']) {
    if (Array.isArray(data[key])) return data[key] as unknown[];
  }
  for (const key of ['playlist', 'info', 'list']) {
    if (Array.isArray(body[key])) return body[key] as unknown[];
  }
  return [];
}

function kugouProfile(body: Record<string, unknown>, fallbackUid: string): SyncProfile {
  const data = Array.isArray(body.data) ? body : Object.keys(asRecord(body.data)).length ? asRecord(body.data) : body;
  const nested = asRecord(pick(data, ['userinfo', 'user_info']));
  const source = Object.keys(nested).length ? nested : data;
  return {
    uid: cleanText(pick(source, ['userid', 'user_id', 'uid', 'kugouid'])) || fallbackUid,
    nickname: cleanText(pick(source, ['nickname', 'username', 'nick_name', 'user_name'])),
    avatarUrl: cleanText(pick(source, ['pic', 'avatarUrl', 'avatar', 'user_pic', 'photo'])).replace('{size}', '240'),
  };
}

function mapKugouPlaylists(body: Record<string, unknown>): SyncPlaylist[] {
  return findKugouList(body)
    .map((item) => {
      const row = asRecord(item);
      return {
        id: cleanText(pick(row, ['global_collection_id', 'list_create_gid', 'listid', 'specialid', 'id'])),
        name: cleanText(pick(row, ['name', 'specialname', 'list_name'])) || '未命名歌单',
        trackCount: Number(pick(row, ['count', 'songcount', 'trackCount', 'total']) ?? 0) || 0,
        coverUrl: cleanText(pick(row, ['pic', 'imgurl', 'cover', 'img', 'image'])).replace('{size}', '240'),
      };
    })
    .filter((item) => item.id);
}

export async function previewAccount(input: Record<string, unknown>): Promise<{ profile: SyncProfile; playlists: SyncPlaylist[] }> {
  const platform = readPlatform(input.platform);
  const base = validateApiBase(input.apiBase);
  const cookie = cleanCookie(input.cookie);
  let uid = cleanText(input.uid);
  if (uid && !/^[A-Za-z0-9_-]{1,64}$/.test(uid)) throw new HttpError(400, 'UID 格式不对，只能包含字母、数字、下划线和短横线');
  if (!uid && !cookie) throw new HttpError(400, '请填写用户 UID，或填写账号 Cookie 后再读取');

  if (platform === 'netease') {
    let profile: SyncProfile | null = null;
    if (!uid) {
      const account = await callApi(base, withCookieQuery('/user/account', cookie), cookie, platform);
      const acc = Object.keys(asRecord(account.profile)).length ? asRecord(account.profile) : asRecord(account.account);
      uid = cleanText(pick(acc, ['userId', 'id']));
      if (!uid) throw new HttpError(401, '没能从 Cookie 里识别出网易云账号，请确认 Cookie 有效，或直接填写 UID');
      profile = {
        uid,
        nickname: cleanText(pick(acc, ['nickname', 'userName'])),
        avatarUrl: cleanText(pick(acc, ['avatarUrl'])),
      };
    }
    if (!profile || !profile.nickname) {
      try {
        const detail = await callApi(base, withCookieQuery('/user/detail?uid=' + encodeURIComponent(uid), cookie), cookie, platform);
        const parsed = neteaseProfile(detail, uid);
        profile = {
          uid,
          nickname: parsed.nickname || profile?.nickname || '',
          avatarUrl: parsed.avatarUrl || profile?.avatarUrl || '',
        };
      } catch (error) {
        if (!profile) throw error;
      }
    }
    const list = await callApi(base, withCookieQuery('/user/playlist?uid=' + encodeURIComponent(uid) + '&limit=50', cookie), cookie, platform);
    return { profile: profile ?? { uid, nickname: '', avatarUrl: '' }, playlists: mapNeteasePlaylists(list) };
  }

  let profile: SyncProfile = { uid, nickname: '', avatarUrl: '' };
  try {
    const detailPath = uid ? '/user/detail?userid=' + encodeURIComponent(uid) : '/user/detail';
    const detail = await callApi(base, withCookieQuery(detailPath, cookie), cookie, platform);
    profile = kugouProfile(detail, uid);
  } catch (error) {
    if (error instanceof HttpError && error.statusCode === 502 && /连不上|超时/.test(error.message)) throw error;
  }
  const listUid = profile.uid || uid;
  const listPath = listUid ? '/user/playlist?userid=' + encodeURIComponent(listUid) : '/user/playlist';
  const list = await callApi(base, withCookieQuery(listPath, cookie), cookie, platform);
  if (!profile.nickname && !profile.avatarUrl) {
    const guess = kugouProfile(list, listUid);
    profile = { uid: profile.uid || guess.uid, nickname: guess.nickname, avatarUrl: guess.avatarUrl };
  }
  return { profile, playlists: mapKugouPlaylists(list) };
}

function safeTrackId(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
}

function joinArtists(value: unknown): string {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === 'string' ? item : cleanText(pick(item, ['name']))))
      .filter(Boolean)
      .join(' / ');
  }
  return cleanText(value);
}

function mapNeteaseTracks(body: Record<string, unknown>, source: string): NewTrack[] {
  const direct = asArray(body.songs);
  const songs = direct.length ? direct : asArray(asRecord(body.data).songs);
  return songs
    .map((item) => {
      const row = asRecord(item);
      const album = Object.keys(asRecord(row.al)).length ? asRecord(row.al) : asRecord(row.album);
      return {
        source,
        sourceTrackId: safeTrackId(cleanText(row.id)),
        title: cleanText(row.name) || '未知歌曲',
        artist: joinArtists(row.ar ?? row.artists),
        album: cleanText(pick(album, ['name'])),
        durationMs: Number(row.dt ?? row.duration ?? 0) || 0,
      };
    })
    .filter((track) => track.sourceTrackId);
}

function mapKugouTracks(body: Record<string, unknown>, source: string): NewTrack[] {
  let list: unknown[] = Array.isArray(body.data) ? body.data : [];
  const data = asRecord(body.data);
  if (!list.length) {
    for (const key of ['info', 'songs', 'list', 'lists']) {
      if (Array.isArray(data[key])) {
        list = data[key] as unknown[];
        break;
      }
    }
  }
  return list
    .map((item) => {
      const row = asRecord(item);
      let title = cleanText(pick(row, ['songname', 'name', 'SongName', 'audio_name', 'filename']));
      let artist = cleanText(pick(row, ['singername', 'author_name', 'SingerName']));
      if (!artist && title.includes(' - ')) {
        const parts = title.split(' - ');
        artist = parts[0].trim();
        title = parts.slice(1).join(' - ').trim();
      }
      const albumInfo = Object.keys(asRecord(row.albuminfo)).length ? asRecord(row.albuminfo) : asRecord(row.album_info);
      let duration = Number(pick(row, ['duration', 'timelen', 'Duration']) ?? 0) || 0;
      if (duration > 0 && duration < 10000) duration *= 1000;
      return {
        source,
        sourceTrackId: safeTrackId(cleanText(pick(row, ['hash', 'FileHash', 'audio_id', 'id']))),
        title: title || '未知歌曲',
        artist,
        album: cleanText(pick(row, ['album_name', 'AlbumName'])) || cleanText(pick(albumInfo, ['name', 'album_name'])),
        durationMs: Math.round(duration),
      };
    })
    .filter((track) => track.sourceTrackId);
}

function clipPlaylistName(name: string): string {
  const trimmed = name.trim() || '导入歌单';
  return trimmed.length > 30 ? trimmed.slice(0, 30) : trimmed;
}

export async function importAccountPlaylists(
  input: Record<string, unknown>,
  deps: { store: PlaylistStore; custom: CustomSourceStore },
): Promise<{ importedPlaylists: number; importedTracks: number; details: { name: string; count: number }[] }> {
  const platform = readPlatform(input.platform);
  const base = validateApiBase(input.apiBase);
  const cookie = cleanCookie(input.cookie);
  if (!Array.isArray(input.playlists) || input.playlists.length === 0) throw new HttpError(400, '请至少勾选一个要导入的歌单');
  if (input.playlists.length > 50) throw new HttpError(400, '一次最多导入 50 个歌单');

  let source: string = platform;
  const sourceId = cleanText(input.sourceId);
  if (sourceId) {
    if (!/^[a-z0-9-]{1,32}$/.test(sourceId)) throw new HttpError(400, '音源编号无效');
    source = sourceId;
  } else {
    const templateId = platform === 'netease' ? 'c-neteaseapi' : 'c-kugouapi';
    if (deps.custom.list().some((item) => item.id === templateId)) source = templateId;
  }

  const details: { name: string; count: number }[] = [];
  let importedTracks = 0;
  for (const raw of input.playlists) {
    const item = asRecord(raw);
    const id = cleanText(item.id);
    if (!id || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new HttpError(400, '歌单编号无效');
    const name = clipPlaylistName(cleanText(item.name));
    const path =
      platform === 'netease'
        ? '/playlist/track/all?id=' + encodeURIComponent(id) + '&limit=200'
        : '/playlist/track/all?id=' + encodeURIComponent(id);
    const body = await callApi(base, withCookieQuery(path, cookie), cookie, platform);
    const tracks = platform === 'netease' ? mapNeteaseTracks(body, source) : mapKugouTracks(body, source);
    const created = deps.store.create(name);
    let count = 0;
    for (const track of tracks) {
      try {
        const saved = deps.store.addTrack(created.id, track);
        if (!saved.duplicate) count += 1;
      } catch {
        // 单首字段异常时跳过，不影响整个歌单。
      }
    }
    importedTracks += count;
    details.push({ name, count });
  }
  return { importedPlaylists: details.length, importedTracks, details };
}

export function quickSource(input: Record<string, unknown>, custom: CustomSourceStore): CustomSourceConfig {
  const platform = readPlatform(input.platform);
  const base = validateApiBase(input.apiBase);
  const cookie = cleanCookie(input.cookie);
  const template = platform === 'netease' ? neteaseTemplate() : kugouTemplate();
  const headers: Record<string, string> = { ...template.headers };
  if (cookie) headers.Cookie = cookie;
  return custom.save({ ...template, baseUrl: base, headers, enabled: true });
}
