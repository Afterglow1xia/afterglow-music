/**
 * 安卓版不依赖电脑。搜索、歌单、扫码和播放都在手机里完成。
 * 对外请求走 Capacitor 原生 HTTP，避免网页跨域限制。
 */

import { Capacitor } from '@capacitor/core';
import { dispatchAdmin } from '../admin/phone';
import type { PlaylistDetail, PlaylistSummary, PlaylistTrack } from '../../../shared/types';
import {
  computeStableTrackIdFromMeta,
  dedupeLocalTracks,
  isLocalTrackPlayable,
  isNativePlayableUrl,
} from '../playback-logic';
import { isNativePlaybackPlatform } from '../playback-native';
import {
  checkNativeAudioExists,
  getAudioBlobFromIdb,
  persistLocalAudioFile,
} from './local-audio-store';
import { phoneLyrics } from './phone-lyrics';
import { phoneCustomLyrics, phoneSourceMeta, resolvePhoneCustomPlayback, searchPhoneCustomSources } from './phone-sources';
import { matchesText } from './import-logic';
import { reorderPlaylistTrackList } from './playlist-order';

const PLAYLISTS = 'feimao.playlists.v1';
const LOCAL = 'feimao.local.tracks';

export interface PhoneLocalTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  url: string;
  /** 原生私有目录或持久授权 URI（file:// 或 content://） */
  nativeUri?: string;
  /** 网页端是否已将文件持久化到 IndexedDB */
  hasIdbBlob?: boolean;
  fileName?: string;
  fileSize?: number;
  /** 文件已丢失或权限失效，需要用户「重新关联」 */
  missing?: boolean;
  playable?: boolean;
}

const memoryAudio = new Map<string, string>();

function saveLocalList(list: PhoneLocalTrack[]): void {
  const persisted = list.map((item) => {
    const cleanUrl = item.url && !item.url.startsWith('blob:') ? item.url : '';
    const { playable: _playable, ...rest } = item;
    return { ...rest, url: cleanUrl };
  });
  localStorage.setItem(LOCAL, JSON.stringify(persisted));
}

export function rememberPhoneTrack(track: PhoneLocalTrack): string {
  const all = loadLocal();
  const { list, matchedId } = dedupeLocalTracks(all, track);
  saveLocalList(list);
  if (track.url) {
    memoryAudio.set(matchedId, track.url);
  }
  return matchedId;
}

/**
 * 持久化音频文件并写入本地曲库（原生复制到应用私有目录，网页存入 IndexedDB）。
 * 返回去重后的规范 trackId，保护已有歌单与收藏引用。
 */
export async function persistPhoneTrackAudio(
  track: Omit<PhoneLocalTrack, 'url'> & { url?: string },
  file: Blob,
  bytes?: Uint8Array,
): Promise<{ id: string; deduplicated: boolean; nativeUri?: string; hasIdbBlob: boolean }> {
  const all = loadLocal();
  const fileName = track.fileName || (file instanceof File ? file.name : `${track.title || 'audio'}.mp3`);
  const fileSize = track.fileSize ?? file.size;
  const baseId = track.id || computeStableTrackIdFromMeta(fileName, fileSize, file instanceof File ? file.lastModified : 0);
  const probe: PhoneLocalTrack = {
    ...track,
    id: baseId,
    url: track.url ?? '',
    fileName,
    fileSize,
    missing: false,
  };
  const { matchedId, deduplicated } = dedupeLocalTracks(all, probe);
  const persisted = await persistLocalAudioFile(matchedId, file, fileName, bytes);

  let runtimeUrl = persisted.nativeUri || '';
  if (!runtimeUrl) {
    const oldBlob = memoryAudio.get(matchedId);
    if (oldBlob && oldBlob.startsWith('blob:')) {
      try { URL.revokeObjectURL(oldBlob); } catch { /* ignore */ }
    }
    runtimeUrl = URL.createObjectURL(file);
  }

  rememberPhoneTrack({
    ...probe,
    id: matchedId,
    url: runtimeUrl,
    nativeUri: persisted.nativeUri,
    hasIdbBlob: persisted.hasIdbBlob,
    missing: false,
  });

  return {
    id: matchedId,
    deduplicated,
    nativeUri: persisted.nativeUri,
    hasIdbBlob: persisted.hasIdbBlob,
  };
}

/**
 * 重新关联已丢失或权限失效的本地曲目，保留原 trackId（不破坏歌单和收藏引用）。
 */
export async function relinkPhoneTrack(trackId: string, file: File): Promise<PhoneLocalTrack> {
  const all = loadLocal();
  const existing = all.find((item) => item.id === trackId);
  if (!existing) throw new Error('曲库中找不到这首歌');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength === 0) throw new Error('所选文件是空的，请选择有效音频文件');
  const persisted = await persistLocalAudioFile(trackId, file, file.name, bytes);

  let runtimeUrl = persisted.nativeUri || '';
  if (!runtimeUrl) {
    const oldBlob = memoryAudio.get(trackId);
    if (oldBlob && oldBlob.startsWith('blob:')) {
      try { URL.revokeObjectURL(oldBlob); } catch { /* ignore */ }
    }
    runtimeUrl = URL.createObjectURL(file);
    memoryAudio.set(trackId, runtimeUrl);
  }

  const updated: PhoneLocalTrack = {
    ...existing,
    url: runtimeUrl,
    nativeUri: persisted.nativeUri,
    hasIdbBlob: persisted.hasIdbBlob,
    fileName: file.name,
    fileSize: file.size,
    missing: false,
  };
  saveLocalList(all.map((item) => (item.id === trackId ? updated : item)));
  return updated;
}

export function markPhoneTrackMissing(trackId: string): void {
  const all = loadLocal();
  let changed = false;
  const next = all.map((item) => {
    if (item.id !== trackId) return item;
    changed = true;
    return { ...item, missing: true, url: '' };
  });
  const old = memoryAudio.get(trackId);
  if (old && old.startsWith('blob:')) {
    try { URL.revokeObjectURL(old); } catch { /* ignore */ }
  }
  memoryAudio.delete(trackId);
  if (changed) saveLocalList(next);
}

export function hasPhoneLocalTrack(trackId: string): boolean {
  return loadLocal().some((item) => item.id === trackId);
}

export async function resolvePhoneLocalPlayback(trackId: string): Promise<{ playable: true; streamUrl: string }> {
  const track = loadLocal().find((item) => item.id === trackId);
  if (!track) {
    throw new Error('曲库中找不到这首本地歌曲，请重新导入');
  }
  // 1. 原生持久化文件（file:// 或 content://）
  if (track.nativeUri && isNativePlayableUrl(track.nativeUri)) {
    if (isNativePlaybackPlatform()) {
      const ok = await checkNativeAudioExists(track.nativeUri);
      if (!ok) {
        markPhoneTrackMissing(trackId);
        throw new Error('本地音频文件已丢失或权限失效，请在「本地音乐」中点击「重新关联」');
      }
    }
    return { playable: true, streamUrl: track.nativeUri };
  }
  // 2. 当前会话内存中的 blob URL
  const cached = memoryAudio.get(trackId);
  if (cached) {
    return { playable: true, streamUrl: cached };
  }
  // 3. 网页端 IndexedDB 持久化音频（刷新或重启后恢复）
  const blob = await getAudioBlobFromIdb(trackId);
  if (blob && blob.size > 0) {
    const objectUrl = URL.createObjectURL(blob);
    memoryAudio.set(trackId, objectUrl);
    if (track.missing) {
      const all = loadLocal();
      saveLocalList(all.map((item) => (item.id === trackId ? { ...item, missing: false, hasIdbBlob: true } : item)));
    }
    return { playable: true, streamUrl: objectUrl };
  }
  // 4. 非 blob 的直连地址
  if (track.url && !track.url.startsWith('blob:')) {
    return { playable: true, streamUrl: track.url };
  }
  // 均不可用：标记为丢失并提示重新关联
  markPhoneTrackMissing(trackId);
  throw new Error('本地音频文件已丢失或尚未重新关联，请在「本地音乐」中点击「重新关联」');
}

function loadLocal(): PhoneLocalTrack[] {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL) || '[]') as PhoneLocalTrack[];
    return saved.map((track) => ({ ...track, url: memoryAudio.get(track.id) || track.url || '' }));
  } catch {
    return [];
  }
}

export function phoneTrackMemoryUrl(trackId: string): string | undefined {
  return memoryAudio.get(trackId);
}

export function isPhoneApp(): boolean {
  return Capacitor.isNativePlatform();
}

function loadPlaylists(): PlaylistDetail[] {
  try {
    return JSON.parse(localStorage.getItem(PLAYLISTS) || '[]') as PlaylistDetail[];
  } catch {
    return [];
  }
}

function savePlaylists(list: PlaylistDetail[]): void {
  localStorage.setItem(PLAYLISTS, JSON.stringify(list));
}

function summary(list: PlaylistDetail[]): PlaylistSummary[] {
  return list.map((playlist) => ({
    id: playlist.id,
    name: playlist.name,
    trackCount: playlist.tracks.length,
    createdAt: playlist.createdAt,
    updatedAt: playlist.updatedAt,
  }));
}

export async function dispatchPhone(path: string, init?: RequestInit): Promise<unknown> {
  const url = new URL(path, 'http://feimao.local');
  const method = (init?.method || 'GET').toUpperCase();
  const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};

  const admin = dispatchAdmin(url, method, body, phoneTrackMemoryUrl);
  if (admin !== undefined) return admin;
  if (url.pathname === '/api/health') return { ok: true, name: 'Afterglow', phase: 1 };
  if (url.pathname === '/api/sources' && method === 'GET') {
    return {
      sources: [
        {
          id: 'local',
          name: '本地',
          stability: 'demo',
          configured: true,
          enabled: true,
          description: '这台设备上选择的音乐文件。',
          stabilityNote: '文件在你自己的手机里，不经过其他平台。',
        },
        ...phoneSourceMeta(),
      ],
    };
  }
  if (url.pathname === '/api/search') {
    const query = url.searchParams.get('q') || '';
    const localHits = loadLocal()
      .filter((track) => matchesText(`${track.title} ${track.artist} ${track.album}`, query))
      .map((track) => {
        const playable = isLocalTrackPlayable(track, memoryAudio.get(track.id));
        return {
          key: `local|${track.id}`,
          title: track.title,
          artist: track.artist,
          album: track.album,
          durationMs: track.durationMs,
          coverSource: 'local',
          coverTrackId: track.id,
          sources: [
            {
              source: 'local',
              sourceName: '本地',
              sourceTrackId: track.id,
              playable,
              unavailableReason: playable ? undefined : '本地文件已失效，请在本地音乐中重新关联',
            },
          ],
        };
      });
    const custom = query.trim() ? await searchPhoneCustomSources(query.trim()) : { tracks: [], sourceErrors: [] };
    return { tracks: [...localHits, ...custom.tracks], sourceErrors: custom.sourceErrors };
  }
  if (url.pathname === '/api/lyrics') {
    const source = url.searchParams.get('source') || '';
    const trackId = url.searchParams.get('trackId') || '';
    if (source === 'local') return { source, trackId, lines: phoneLyrics(trackId) };
    try {
      return { source, trackId, lines: await phoneCustomLyrics(source, trackId) };
    } catch (error) {
      return { source, trackId, lines: [], warning: error instanceof Error ? error.message : '歌词读取失败' };
    }
  }
  if (url.pathname === '/api/playback') {
    const source = url.searchParams.get('source') || '';
    const trackId = url.searchParams.get('trackId') || '';
    if (source === 'local') {
      return resolvePhoneLocalPlayback(trackId);
    }
    // BIB-49 · 自定义音源：向用户配置的接口要播放地址。本地文件的地址解析仍在上面。
    if (source.startsWith('c-')) return resolvePhoneCustomPlayback(source, trackId);
    throw new Error('请先添加自己的音源，或播放本地音乐');
  }
  if (url.pathname === '/api/playlists' && method === 'GET') return { playlists: summary(loadPlaylists()) };
  if (url.pathname === '/api/playlists' && method === 'POST') {
    const name = String(body.name || '').trim();
    if (!name) throw new Error('请填写歌单名称');
    const now = new Date().toISOString();
    const playlist: PlaylistDetail = { id: crypto.randomUUID(), name, trackCount: 0, createdAt: now, updatedAt: now, tracks: [] };
    const all = [playlist, ...loadPlaylists()];
    savePlaylists(all);
    return { playlist };
  }
  const playlistMatch = url.pathname.match(/^\/api\/playlists\/([^/]+)$/);
  if (playlistMatch && method === 'GET') {
    const playlist = loadPlaylists().find((item) => item.id === playlistMatch[1]);
    if (!playlist) throw new Error('没有这个歌单');
    return { playlist };
  }
  if (playlistMatch && method === 'PATCH') {
    const all = loadPlaylists();
    const playlist = all.find((item) => item.id === playlistMatch[1]);
    if (!playlist) throw new Error('没有这个歌单');
    playlist.name = String(body.name || playlist.name);
    playlist.updatedAt = new Date().toISOString();
    savePlaylists(all);
    return { playlist };
  }
  if (playlistMatch && method === 'DELETE') {
    savePlaylists(loadPlaylists().filter((item) => item.id !== playlistMatch[1]));
    return { ok: true };
  }
  const trackAdd = url.pathname.match(/^\/api\/playlists\/([^/]+)\/tracks$/);
  if (trackAdd && method === 'POST') {
    const all = loadPlaylists();
    const playlist = all.find((item) => item.id === trackAdd[1]);
    if (!playlist) throw new Error('没有这个歌单');
    const track: PlaylistTrack = {
      id: crypto.randomUUID(),
      playlistId: playlist.id,
      source: String(body.source || ''),
      sourceTrackId: String(body.sourceTrackId || ''),
      title: String(body.title || ''),
      artist: String(body.artist || ''),
      album: String(body.album || ''),
      durationMs: Number(body.durationMs || 0),
      addedAt: new Date().toISOString(),
    };
    playlist.tracks.push(track);
    playlist.trackCount = playlist.tracks.length;
    savePlaylists(all);
    return { track, duplicate: false };
  }
  // v0.5.11 · 撤销「从歌单移除」后把歌曲放回原来的位置（与服务端 /tracks/reorder 一致）
  const trackReorder = url.pathname.match(/^\/api\/playlists\/([^/]+)\/tracks\/reorder$/);
  if (trackReorder && method === 'POST') {
    const all = loadPlaylists();
    const playlist = all.find((item) => item.id === trackReorder[1]);
    if (!playlist) throw new Error('没有这个歌单');
    const ids = Array.isArray(body.ids) ? (body.ids as unknown[]).filter((item): item is string => typeof item === 'string') : [];
    playlist.tracks = reorderPlaylistTrackList(playlist.tracks, ids);
    playlist.trackCount = playlist.tracks.length;
    playlist.updatedAt = new Date().toISOString();
    savePlaylists(all);
    return { playlist };
  }
  // v0.5.11 · 手机端此前没有「从歌单移除单曲」接口，歌单详情的移除在 APK 里会失败
  const trackRemove = url.pathname.match(/^\/api\/playlists\/([^/]+)\/tracks\/([^/]+)$/);
  if (trackRemove && method === 'DELETE') {
    const all = loadPlaylists();
    const playlist = all.find((item) => item.id === trackRemove[1]);
    if (!playlist) throw new Error('没有这个歌单');
    playlist.tracks = playlist.tracks.filter((track) => track.id !== trackRemove[2]);
    playlist.trackCount = playlist.tracks.length;
    playlist.updatedAt = new Date().toISOString();
    savePlaylists(all);
    return { ok: true };
  }
  if (url.pathname === '/api/local/tracks') {
    return {
      tracks: loadLocal().map((track) => ({
        ...track,
        playable: isLocalTrackPlayable(track, memoryAudio.get(track.id)),
      })),
    };
  }
  throw new Error('手机版暂时不能完成这个操作');
}
