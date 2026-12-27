/**
 * 每首歌的聆听统计：播放次数、最近一次播放时间、按小时（0..23）的播放分布。
 * 持久化在 localStorage（afterglow.trackStats.v1），供「规则动态歌单」做时段 / 次数 / 未听天数判断。
 * 同时保存一份歌曲元数据快照，这样即使歌曲从「最近播放」里掉出去，动态歌单依然能找到它。
 */

import { useSyncExternalStore } from 'react';

export const TRACK_STATS_KEY = 'afterglow.trackStats.v1';
export const TRACK_STATS_EVENT = 'afterglow:track-stats-changed';

export interface StatTrackLike {
  key?: string;
  id?: string;
  title?: string;
  artist?: string;
  album?: string;
  durationMs?: number;
  source?: string;
  sourceName?: string;
  sourceTrackId?: string;
}

export interface TrackSnapshot {
  key: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  source: string;
  sourceName: string;
  sourceTrackId: string;
}

export interface TrackStat {
  playCount: number;
  lastPlayedAt: number;
  playedHours: Record<number, number>;
  track?: TrackSnapshot;
}

export type TrackStatsMap = Record<string, TrackStat>;

/** 与分类 / 喜欢使用同一套 id：source:sourceTrackId。 */
export function statsTrackId(track: StatTrackLike): string {
  if (track.source && track.sourceTrackId) return track.source + ':' + track.sourceTrackId;
  if (track.sourceTrackId) return track.sourceTrackId;
  if (track.id) return track.id;
  if (track.key) return track.key;
  return (track.title ?? '') + '|' + (track.artist ?? '');
}

function sanitize(raw: unknown): TrackStatsMap {
  if (!raw || typeof raw !== 'object') return {};
  const out: TrackStatsMap = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const v = value as Partial<TrackStat>;
    const playedHours: Record<number, number> = {};
    if (v.playedHours && typeof v.playedHours === 'object') {
      for (const [h, c] of Object.entries(v.playedHours)) {
        const hour = Number(h);
        if (Number.isInteger(hour) && hour >= 0 && hour <= 23 && typeof c === 'number' && c > 0) playedHours[hour] = c;
      }
    }
    const stat: TrackStat = {
      playCount: typeof v.playCount === 'number' && v.playCount > 0 ? Math.floor(v.playCount) : 0,
      lastPlayedAt: typeof v.lastPlayedAt === 'number' && v.lastPlayedAt > 0 ? v.lastPlayedAt : 0,
      playedHours,
    };
    if (v.track && typeof v.track === 'object' && typeof v.track.sourceTrackId === 'string') {
      const t = v.track;
      stat.track = {
        key: String(t.key ?? id),
        title: String(t.title ?? ''),
        artist: String(t.artist ?? ''),
        album: String(t.album ?? ''),
        durationMs: Number(t.durationMs) || 0,
        source: String(t.source ?? ''),
        sourceName: String(t.sourceName ?? t.source ?? ''),
        sourceTrackId: String(t.sourceTrackId),
      };
    }
    out[id] = stat;
  }
  return out;
}

const EMPTY: TrackStatsMap = {};
let cache: TrackStatsMap | null = null;
let cacheRaw: string | null = null;

export function readTrackStats(): TrackStatsMap {
  if (typeof window === 'undefined') return EMPTY;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(TRACK_STATS_KEY);
  } catch {
    raw = null;
  }
  if (cache && raw === cacheRaw) return cache;
  let parsed: unknown = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  cache = sanitize(parsed);
  cacheRaw = raw;
  return cache;
}

function writeTrackStats(next: TrackStatsMap) {
  const raw = JSON.stringify(next);
  try {
    window.localStorage.setItem(TRACK_STATS_KEY, raw);
  } catch {
    /* 存储不可用时仅保留内存状态 */
  }
  cache = next;
  cacheRaw = raw;
  window.dispatchEvent(new CustomEvent(TRACK_STATS_EVENT));
}

export function getTrackStat(track: StatTrackLike, stats: TrackStatsMap = readTrackStats()): TrackStat | undefined {
  return stats[statsTrackId(track)];
}

/** 同一播放会话只记一次：以「代次 + 歌曲」为会话标识。 */
let lastSession = '';

export function recordTrackPlay(track: StatTrackLike, sessionKey?: string | number, at: number = Date.now()) {
  if (typeof window === 'undefined') return;
  if (!track || track.source === 'showcase') return;
  const id = statsTrackId(track);
  if (!id) return;
  const session = sessionKey === undefined ? '' : String(sessionKey) + '|' + id;
  if (session && session === lastSession) return;
  if (session) lastSession = session;

  const current = readTrackStats();
  const prev = current[id];
  const hour = new Date(at).getHours();
  const playedHours = { ...(prev?.playedHours ?? {}) };
  playedHours[hour] = (playedHours[hour] ?? 0) + 1;
  const snapshot: TrackSnapshot | undefined = track.sourceTrackId
    ? {
        key: String(track.key ?? id),
        title: String(track.title ?? ''),
        artist: String(track.artist ?? ''),
        album: String(track.album ?? ''),
        durationMs: Number(track.durationMs) || 0,
        source: String(track.source ?? ''),
        sourceName: String(track.sourceName ?? track.source ?? ''),
        sourceTrackId: String(track.sourceTrackId),
      }
    : prev?.track;
  const next: TrackStat = {
    playCount: (prev?.playCount ?? 0) + 1,
    lastPlayedAt: at,
    playedHours,
  };
  if (snapshot) next.track = snapshot;
  writeTrackStats({ ...current, [id]: next });
}

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key === TRACK_STATS_KEY) listener();
  };
  window.addEventListener(TRACK_STATS_EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(TRACK_STATS_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useTrackStats(): TrackStatsMap {
  return useSyncExternalStore(subscribe, readTrackStats, () => EMPTY);
}
