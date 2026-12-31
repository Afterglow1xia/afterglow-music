import { Capacitor } from '@capacitor/core';
import CryptoJS from 'crypto-js';
import { getAudioBlobFromIdb } from '../standalone/local-audio-store';
import { isNativePlaybackPlatform } from '../playback-native';
import { checkNativeAudioExists } from '../standalone/local-audio-store';
import { pictureFromAudio } from '../covers/embedded';
import { blobUrl, readCoverCache } from '../covers/cache';

const LOCAL = 'feimao.local.tracks';

export interface LibraryTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  ignored?: boolean;
  url?: string;
  nativeUri?: string;
  fileName?: string;
  filePath?: string;
  fileSize?: number;
  cover?: string;
  coverUrl?: string;
}

type Analyzed = LibraryTrack & {
  hasCover: boolean;
  coverSrc?: string;
  duplicate: boolean;
  duplicateKind: 'confirmed' | 'suspected' | null;
  error?: string;
};
interface Snapshot {
  tracks: Analyzed[];
  failures: { filePath: string; reason: string }[];
  groups: { kind: 'confirmed' | 'suspected'; tracks: Analyzed[] }[];
}
type MemoryLookup = (id: string) => string | undefined;

function readTracks(): LibraryTrack[] {
  const raw = localStorage.getItem(LOCAL);
  if (!raw) return [];
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error('无法读取手机曲库记录，曲库数据已损坏'); }
  if (!Array.isArray(value)) throw new Error('无法读取手机曲库记录，曲库数据格式不正确');
  return value as LibraryTrack[];
}
function writeTracks(list: LibraryTrack[]): void {
  localStorage.setItem(LOCAL, JSON.stringify(list));
}

export function isAudioData(bytes: Uint8Array): boolean {
  const at = (offset: number, value: string) => [...value].every((ch, i) => bytes[offset + i] === ch.charCodeAt(0));
  if (bytes.length < 4) return false;
  if (at(0, 'ID3')) {
    if (bytes.length < 12) return false;
    const size = ((bytes[6] & 127) << 21) | ((bytes[7] & 127) << 14) | ((bytes[8] & 127) << 7) | (bytes[9] & 127);
    return 10 + size < bytes.length;
  }
  if (at(0, 'fLaC')) return bytes.length >= 8;
  if (at(0, 'OggS')) return bytes.length >= 27;
  if (at(0, 'RIFF')) return at(8, 'WAVE');
  if (at(4, 'ftyp')) return true;
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return true;
  return false;
}

async function loadBytes(track: LibraryTrack, memoryUrl?: string): Promise<Uint8Array> {
  let blob: Blob | null = null;
  if (track.nativeUri && isNativePlaybackPlatform()) {
    if (!(await checkNativeAudioExists(track.nativeUri))) throw new Error('文件已丢失或没有读取权限，请重新关联');
    const response = await fetch(Capacitor.convertFileSrc(track.nativeUri));
    if (!response.ok) throw new Error('无法读取本地文件（' + response.status + '）');
    blob = await response.blob();
  } else {
    blob = await getAudioBlobFromIdb(track.id);
    const url = memoryUrl || track.url;
    if (!blob && url) {
      const response = await fetch(url);
      if (!response.ok) throw new Error('无法读取本地文件（' + response.status + '）');
      blob = await response.blob();
    }
  }
  if (!blob) throw new Error('文件已丢失或无法读取，请重新关联');
  if (blob.size === 0) throw new Error('文件是空的');
  return new Uint8Array(await blob.arrayBuffer());
}

async function hash(bytes: Uint8Array): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const hasher = CryptoJS.algo.SHA256.create();
  for (let offset = 0; offset < bytes.length; offset += 65536) {
    const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + 65536));
    const words = new Array<number>(Math.ceil(chunk.length / 4)).fill(0);
    for (let i = 0; i < chunk.length; i += 1) words[i >>> 2] |= chunk[i] << (24 - (i % 4) * 8);
    hasher.update(CryptoJS.lib.WordArray.create(words, chunk.length));
  }
  return hasher.finalize().toString();
}

function explicitCover(track: LibraryTrack): string | undefined {
  for (const value of [track.cover, track.coverUrl]) {
    if (typeof value === 'string' && value.trim() && !value.includes('/icons/cover-fallback.')) return value.trim();
  }
  return undefined;
}

async function analyze(memory?: MemoryLookup): Promise<Snapshot> {
  const list = readTracks();
  const tracks: Analyzed[] = [];
  const failures: Snapshot['failures'] = [];
  const hashes = new Map<number, string>();
  for (const [index, track] of list.entries()) {
    if (!track || typeof track !== 'object') throw new Error('无法读取手机曲库记录，第 ' + (index + 1) + ' 条数据格式不正确');
    const item: Analyzed = { ...track, hasCover: false, duplicate: false, duplicateKind: null };
    const filePath = track.filePath || track.fileName || track.title || track.id;
    item.filePath = filePath;
    let bytes: Uint8Array | null = null;
    try {
      bytes = await loadBytes(track, memory?.(track.id));
      if (!isAudioData(bytes)) {
        bytes = null;
        throw new Error('文件已损坏或不是可读取的音频');
      }
      hashes.set(index, await hash(bytes));
    } catch (error) {
      bytes = null;
      item.error = error instanceof Error && error.message ? error.message : '读取文件失败';
      failures.push({ filePath, reason: item.error });
    }
    const key = 'track:local:' + track.id;
    const cached = await readCoverCache(key);
    let cover = explicitCover(track);
    if (!cover && cached && cached.size >= 32) cover = blobUrl(key, cached);
    if (!cover && bytes) {
      try {
        const embedded = pictureFromAudio(bytes);
        if (embedded) cover = blobUrl(key, embedded);
      } catch {
        // 封面解析失败不影响音频本身
      }
    }
    item.hasCover = Boolean(cover);
    if (cover) item.coverSrc = cover;
    tracks.push(item);
  }

  const groups: Snapshot['groups'] = [];
  const byHash = new Map<string, Analyzed[]>();
  for (const [index, digest] of hashes) {
    const track = tracks[index];
    if (track.ignored) continue;
    const group = byHash.get(digest) ?? [];
    group.push(track);
    byHash.set(digest, group);
  }
  const mark = (kind: 'confirmed' | 'suspected', group: Analyzed[]) => {
    groups.push({ kind, tracks: group });
    for (const track of group) {
      track.duplicate = true;
      if (track.duplicateKind !== 'confirmed') track.duplicateKind = kind;
    }
  };
  for (const group of byHash.values()) if (group.length > 1) mark('confirmed', group);

  const byName = new Map<string, Analyzed[]>();
  for (const track of tracks) {
    const title = String(track.title || '').trim().toLocaleLowerCase();
    if (track.ignored || !title) continue;
    const key = JSON.stringify([title, String(track.artist || '').trim().toLocaleLowerCase()]);
    const group = byName.get(key) ?? [];
    group.push(track);
    byName.set(key, group);
  }
  for (const group of byName.values()) {
    const clusters: Analyzed[][] = [];
    for (const track of group) {
      const cluster = clusters.find((items) => items.some((item) => Math.abs((Number(item.durationMs) || 0) - (Number(track.durationMs) || 0)) <= 2000));
      if (cluster) cluster.push(track);
      else clusters.push([track]);
    }
    for (const cluster of clusters) {
      if (cluster.length < 2) continue;
      const alreadyConfirmed = groups.some((g) => g.kind === 'confirmed' && cluster.every((track) => g.tracks.includes(track)));
      if (!alreadyConfirmed) mark('suspected', cluster);
    }
  }
  return { tracks, failures, groups };
}

let pending: Promise<Snapshot> | null = null;
function snapshot(memory?: MemoryLookup, fresh = false): Promise<Snapshot> {
  if (pending && !fresh) return pending;
  const previous = pending;
  const run = (fresh && previous ? previous.catch(() => undefined) : Promise.resolve()).then(() => analyze(memory));
  pending = run;
  void run.finally(() => { if (pending === run) pending = null; }).catch(() => undefined);
  return run;
}

function unsupported(feature: string): never {
  throw new Error('手机版暂不支持' + feature);
}

export async function phoneLibraryAdmin(url: URL, method: string, body: Record<string, unknown>, memory?: MemoryLookup): Promise<unknown | undefined> {
  const path = url.pathname;
  if (path !== '/api/admin/library' && !path.startsWith('/api/admin/library/')) return undefined;

  if (path === '/api/admin/library' && method === 'GET') {
    const q = (url.searchParams.get('q') || '').trim().toLocaleLowerCase();
    const offset = Math.max(0, Number(url.searchParams.get('offset') || 0));
    const limit = Number(url.searchParams.get('limit') || 80);
    const data = await snapshot(memory);
    const all = data.tracks.filter((track) => (String(track.title || '') + ' ' + String(track.artist || '') + ' ' + String(track.album || '')).toLocaleLowerCase().includes(q));
    return { phone: true, total: all.length, tracks: all.slice(offset, offset + limit) };
  }
  if (path === '/api/admin/library/roots') {
    if (method !== 'GET') return unsupported('扫描文件夹，请在本地音乐中导入文件');
    return { phone: true, roots: [], unsupported: true, message: '暂不支持' };
  }
  if (path === '/api/admin/library/scan') {
    if (method !== 'GET' && method !== 'POST') return unsupported('这个操作');
    const data = await snapshot(memory, method === 'POST');
    return { phone: true, running: false, scanned: data.tracks.length, added: 0, failed: data.failures.length, total: data.tracks.length, failures: data.failures };
  }
  if (path === '/api/admin/library/failures') {
    const data = await snapshot(memory);
    return { phone: true, failures: data.failures };
  }
  if (path === '/api/admin/library/remove' && method === 'POST') {
    const ids = new Set(Array.isArray(body.ids) ? body.ids : []);
    const before = readTracks();
    const after = before.filter((track) => !ids.has(track.id));
    localStorage.setItem('feimao.admin.library.undo', JSON.stringify(before));
    writeTracks(after);
    return { removed: before.length - after.length, keptFiles: true };
  }
  if (path === '/api/admin/library/undo' && method === 'POST') {
    const raw = localStorage.getItem('feimao.admin.library.undo');
    if (!raw) throw new Error('没有可以撤销的移除操作');
    const previous = JSON.parse(raw) as LibraryTrack[];
    const current = readTracks();
    const currentIds = new Set(current.map((track) => track.id));
    const previousIds = new Set(previous.map((track) => track.id));
    writeTracks([
      ...current.filter((track) => !previousIds.has(track.id)),
      ...previous.map((track) => currentIds.has(track.id) ? current.find((item) => item.id === track.id)! : track),
    ]);
    localStorage.removeItem('feimao.admin.library.undo');
    return { ok: true };
  }
  if (path === '/api/admin/library/duplicates') {
    if (method === 'GET') {
      const data = await snapshot(memory);
      return { phone: true, groups: data.groups };
    }
    if (method === 'POST') {
      const ids = new Set(Array.isArray(body.ids) ? body.ids.map(String) : []);
      const keepId = typeof body.keepId === 'string' ? body.keepId : '';
      if (!keepId || !ids.has(keepId)) throw new Error('请选择要保留的歌曲');
      const list = readTracks();
      if (!list.some((track) => track.id === keepId)) throw new Error('要保留的歌曲不存在');
      if (body.action === 'ignore') {
        writeTracks(list.map((track) => ids.has(track.id) ? { ...track, ignored: true } : track));
        return { ok: true };
      }
      if (body.action === 'keep') {
        localStorage.setItem('feimao.admin.library.undo', JSON.stringify(list));
        writeTracks(list.filter((track) => track.id === keepId || !ids.has(track.id)));
        return { ok: true };
      }
      return unsupported('合并重复歌曲');
    }
  }

  const edit = path.match(/^\/api\/admin\/library\/([^/]+)$/);
  if (edit && method === 'PUT') {
    const id = decodeURIComponent(edit[1]);
    const list = readTracks();
    if (!list.some((track) => track.id === id)) throw new Error('曲库中找不到这首歌');
    if (body.writeTags) return unsupported('写回文件标签');
    if (body.coverBase64 || body.restoreCover) return unsupported('在管理页面更换封面');
    const next = list.map((track) => track.id === id ? {
      ...track,
      title: String(body.title || track.title),
      artist: String(body.artist || track.artist),
      album: String(body.album || track.album),
    } : track);
    writeTracks(next);
    return { track: next.find((track) => track.id === id), tags: { written: false, reason: '手机上只改曲库记录' } };
  }
  return unsupported('这个曲库操作');
}
