/**
 * 规则动态歌单（Smart Playlists）：按条件自动匹配曲库里的歌，随曲库与聆听记录自动刷新。
 * 持久化在 localStorage（afterglow.smartPlaylists.v1）。
 */

import { useSyncExternalStore } from 'react';
import { categoryOf, getCategoryState, type CategoryState, type ClassifiableTrack } from './categories';
import { readTrackStats, statsTrackId, type TrackStatsMap } from './trackStats';

export const SMART_PLAYLISTS_KEY = 'afterglow.smartPlaylists.v1';
export const SMART_PLAYLISTS_EVENT = 'afterglow:smart-playlists-changed';

export type MatchMode = 'all' | 'any';
export type SmartSortBy = 'recent' | 'playCount' | 'duration' | 'title' | 'random';
export type SortDir = 'desc' | 'asc';
export type TimeSlot = 'lateNight' | 'morning' | 'afternoon' | 'dusk';

export type SmartRule =
  | { id: string; field: 'category'; op: 'is' | 'isNot'; value: string }
  | { id: string; field: 'favorite'; op: 'is'; value: boolean }
  | { id: string; field: 'duration'; op: 'gte' | 'lte'; value: number }
  | { id: string; field: 'playCount'; op: 'gte' | 'lte' | 'eq'; value: number }
  | { id: string; field: 'timeSlot'; op: 'in'; value: TimeSlot }
  | { id: string; field: 'lastPlayedDays'; op: 'olderThan' | 'within'; value: number }
  | { id: string; field: 'keyword'; op: 'contains' | 'notContains'; value: string }
  | { id: string; field: 'source'; op: 'is'; value: string };

export type RuleField = SmartRule['field'];

export interface SmartPlaylist {
  id: string;
  name: string;
  builtin?: boolean;
  matchMode: MatchMode;
  rules: SmartRule[];
  sortBy: SmartSortBy;
  sortDir: SortDir;
  /** null = 不限 */
  limit: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface SmartTrack extends ClassifiableTrack {
  key: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  source: string;
  sourceName: string;
  sourceTrackId: string;
}

export interface EvalContext {
  stats?: TrackStatsMap;
  likedIds?: Iterable<string>;
  categories?: CategoryState;
  now?: number;
}

export const TIME_SLOTS: { id: TimeSlot; label: string; range: string; hours: number[] }[] = [
  { id: 'lateNight', label: '深夜', range: '22:00–05:00', hours: [22, 23, 0, 1, 2, 3, 4] },
  { id: 'morning', label: '清晨', range: '05:00–09:00', hours: [5, 6, 7, 8] },
  { id: 'afternoon', label: '午后', range: '12:00–18:00', hours: [12, 13, 14, 15, 16, 17] },
  { id: 'dusk', label: '黄昏', range: '18:00–22:00', hours: [18, 19, 20, 21] },
];

export const SOURCE_OPTIONS: { id: string; label: string }[] = [
  { id: 'local', label: '本地音乐' },
  { id: 'netease', label: '网易云' },
  { id: 'kugou', label: '酷狗' },
  { id: 'qq', label: 'QQ 音乐' },
  { id: 'kuwo', label: '酷我' },
  { id: 'migu', label: '咪咕' },
];

export const FIELD_META: { id: RuleField; label: string }[] = [
  { id: 'category', label: '分类' },
  { id: 'favorite', label: '喜欢' },
  { id: 'duration', label: '时长' },
  { id: 'playCount', label: '播放次数' },
  { id: 'timeSlot', label: '听歌时段' },
  { id: 'lastPlayedDays', label: '最近播放' },
  { id: 'keyword', label: '关键词' },
  { id: 'source', label: '来源' },
];

export const SORT_OPTIONS: { id: SmartSortBy; label: string }[] = [
  { id: 'recent', label: '最近播放' },
  { id: 'playCount', label: '播放次数' },
  { id: 'duration', label: '时长' },
  { id: 'title', label: '歌名' },
  { id: 'random', label: '随机' },
];

export const LIMIT_OPTIONS: (number | null)[] = [null, 10, 20, 30, 50, 100];

let seq = 0;
export function newId(prefix = 'sp'): string {
  seq += 1;
  return prefix + '-' + Date.now().toString(36) + '-' + seq.toString(36) + Math.random().toString(36).slice(2, 6);
}

export function defaultRule(field: RuleField = 'category'): SmartRule {
  const id = newId('r');
  switch (field) {
    case 'favorite':
      return { id, field, op: 'is', value: true };
    case 'duration':
      return { id, field, op: 'gte', value: 4 };
    case 'playCount':
      return { id, field, op: 'gte', value: 3 };
    case 'timeSlot':
      return { id, field, op: 'in', value: 'lateNight' };
    case 'lastPlayedDays':
      return { id, field, op: 'olderThan', value: 30 };
    case 'keyword':
      return { id, field, op: 'contains', value: '' };
    case 'source':
      return { id, field, op: 'is', value: 'local' };
    case 'category':
    default:
      return { id, field: 'category', op: 'is', value: '纯音乐' };
  }
}

function builtin(
  id: string,
  name: string,
  rules: SmartRule[],
  sortBy: SmartSortBy,
  sortDir: SortDir,
  matchMode: MatchMode = 'all',
): SmartPlaylist {
  return { id, name, builtin: true, matchMode, rules, sortBy, sortDir, limit: null, createdAt: 0, updatedAt: 0 };
}

export function builtinRecipes(): SmartPlaylist[] {
  return [
    builtin('builtin-late-night', '深夜常听', [{ id: 'b1-r1', field: 'timeSlot', op: 'in', value: 'lateNight' }], 'playCount', 'desc'),
    builtin('builtin-heavy-rotation', '高频循环', [{ id: 'b2-r1', field: 'playCount', op: 'gte', value: 3 }], 'playCount', 'desc'),
    builtin(
      'builtin-forgotten-gems',
      '久违的遗珠',
      [
        { id: 'b3-r1', field: 'favorite', op: 'is', value: true },
        { id: 'b3-r2', field: 'lastPlayedDays', op: 'olderThan', value: 30 },
      ],
      'recent',
      'asc',
    ),
    builtin('builtin-long-tracks', '长曲慢听', [{ id: 'b4-r1', field: 'duration', op: 'gte', value: 4 }], 'duration', 'desc'),
    builtin('builtin-instrumental', '纯音专注', [{ id: 'b5-r1', field: 'category', op: 'is', value: '纯音乐' }], 'title', 'asc'),
  ];
}

const FIELDS: RuleField[] = ['category', 'favorite', 'duration', 'playCount', 'timeSlot', 'lastPlayedDays', 'keyword', 'source'];
const SORTS: SmartSortBy[] = ['recent', 'playCount', 'duration', 'title', 'random'];

function sanitizeRule(raw: unknown): SmartRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const field = r.field as RuleField;
  if (!FIELDS.includes(field)) return null;
  const id = typeof r.id === 'string' && r.id ? r.id : newId('r');
  const op = String(r.op ?? '');
  const num = (fallback: number) => {
    const n = Number(r.value);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  switch (field) {
    case 'category':
      return { id, field, op: op === 'isNot' ? 'isNot' : 'is', value: typeof r.value === 'string' ? r.value : '流行' };
    case 'favorite':
      return { id, field, op: 'is', value: r.value !== false && r.value !== 'false' };
    case 'duration':
      return { id, field, op: op === 'lte' ? 'lte' : 'gte', value: num(4) };
    case 'playCount':
      return { id, field, op: op === 'lte' ? 'lte' : op === 'eq' ? 'eq' : 'gte', value: Math.floor(num(1)) };
    case 'timeSlot': {
      const v = TIME_SLOTS.some((s) => s.id === r.value) ? (r.value as TimeSlot) : 'lateNight';
      return { id, field, op: 'in', value: v };
    }
    case 'lastPlayedDays':
      return { id, field, op: op === 'within' ? 'within' : 'olderThan', value: Math.max(1, Math.floor(num(30))) };
    case 'keyword':
      return { id, field, op: op === 'notContains' ? 'notContains' : 'contains', value: typeof r.value === 'string' ? r.value : '' };
    case 'source':
      return { id, field, op: 'is', value: typeof r.value === 'string' ? r.value : 'local' };
  }
  return null;
}

function sanitizePlaylist(raw: unknown): SmartPlaylist | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== 'string' || !p.id) return null;
  const rules = Array.isArray(p.rules) ? p.rules.map(sanitizeRule).filter((r): r is SmartRule => Boolean(r)) : [];
  const limitNum = Number(p.limit);
  return {
    id: p.id,
    name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 30) : '未命名规则歌单',
    builtin: Boolean(p.builtin) || p.id.startsWith('builtin-'),
    matchMode: p.matchMode === 'any' ? 'any' : 'all',
    rules,
    sortBy: SORTS.includes(p.sortBy as SmartSortBy) ? (p.sortBy as SmartSortBy) : 'recent',
    sortDir: p.sortDir === 'asc' ? 'asc' : 'desc',
    limit: p.limit === null || p.limit === undefined || !Number.isFinite(limitNum) || limitNum <= 0 ? null : Math.floor(limitNum),
    createdAt: Number(p.createdAt) || 0,
    updatedAt: Number(p.updatedAt) || 0,
  };
}

interface StoredState {
  playlists: SmartPlaylist[];
}

const DEFAULT_STATE: StoredState = { playlists: builtinRecipes() };
let cache: StoredState | null = null;
let cacheRaw: string | null | undefined = undefined;

function readState(): StoredState {
  if (typeof window === 'undefined') return DEFAULT_STATE;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(SMART_PLAYLISTS_KEY);
  } catch {
    raw = null;
  }
  if (cache && raw === cacheRaw) return cache;
  if (!raw) {
    cache = DEFAULT_STATE;
    cacheRaw = raw;
    return cache;
  }
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  const list = parsed && typeof parsed === 'object' && Array.isArray((parsed as { playlists?: unknown }).playlists)
    ? (parsed as { playlists: unknown[] }).playlists
    : Array.isArray(parsed)
      ? (parsed as unknown[])
      : null;
  if (!list) {
    cache = DEFAULT_STATE;
  } else {
    cache = { playlists: list.map(sanitizePlaylist).filter((p): p is SmartPlaylist => Boolean(p)) };
  }
  cacheRaw = raw;
  return cache;
}

function writeState(next: StoredState) {
  const raw = JSON.stringify({ version: 1, playlists: next.playlists });
  try {
    window.localStorage.setItem(SMART_PLAYLISTS_KEY, raw);
  } catch {
    /* ignore */
  }
  cache = next;
  cacheRaw = raw;
  window.dispatchEvent(new CustomEvent(SMART_PLAYLISTS_EVENT));
}

export function listSmartPlaylists(): SmartPlaylist[] {
  return readState().playlists;
}

export function saveSmartPlaylist(input: Omit<SmartPlaylist, 'createdAt' | 'updatedAt'> & Partial<Pick<SmartPlaylist, 'createdAt'>>): SmartPlaylist {
  const state = readState();
  const now = Date.now();
  const existing = state.playlists.find((p) => p.id === input.id);
  const clean = sanitizePlaylist({ ...input, createdAt: existing?.createdAt ?? input.createdAt ?? now, updatedAt: now })!;
  clean.updatedAt = now;
  const playlists = existing ? state.playlists.map((p) => (p.id === input.id ? clean : p)) : [...state.playlists, clean];
  writeState({ playlists });
  return clean;
}

export function deleteSmartPlaylist(id: string) {
  const state = readState();
  writeState({ playlists: state.playlists.filter((p) => p.id !== id) });
}

/** 恢复 5 个内置配方（还原被修改的、补回被删除的），保留用户自建的规则歌单。 */
export function restoreBuiltinRecipes() {
  const state = readState();
  const recipes = builtinRecipes();
  const ids = new Set(recipes.map((r) => r.id));
  const custom = state.playlists.filter((p) => !ids.has(p.id) && !p.builtin);
  writeState({ playlists: [...recipes, ...custom] });
}

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key === SMART_PLAYLISTS_KEY) listener();
  };
  window.addEventListener(SMART_PLAYLISTS_EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(SMART_PLAYLISTS_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useSmartPlaylists() {
  const state = useSyncExternalStore(subscribe, readState, () => DEFAULT_STATE);
  return {
    playlists: state.playlists,
    save: saveSmartPlaylist,
    remove: deleteSmartPlaylist,
    restoreBuiltins: restoreBuiltinRecipes,
  };
}

/* ---------------- 评估 ---------------- */

const DAY_MS = 24 * 60 * 60 * 1000;

function readLikedIds(): Set<string> {
  const ids = new Set<string>();
  if (typeof window === 'undefined') return ids;
  for (const key of ['feimao.liked.v1']) {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(key) || '[]') as unknown;
      if (Array.isArray(parsed)) for (const id of parsed) if (typeof id === 'string') ids.add(id);
    } catch {
      /* ignore */
    }
  }
  try {
    const parsed = JSON.parse(window.localStorage.getItem('feimao.liked.tracks.v1') || '[]') as unknown;
    if (Array.isArray(parsed)) {
      for (const t of parsed) {
        if (t && typeof t === 'object') ids.add(statsTrackId(t as ClassifiableTrack));
      }
    }
  } catch {
    /* ignore */
  }
  return ids;
}

export function buildEvalContext(partial: EvalContext = {}): Required<EvalContext> {
  return {
    stats: partial.stats ?? readTrackStats(),
    likedIds: partial.likedIds ?? readLikedIds(),
    categories: partial.categories ?? getCategoryState(),
    now: partial.now ?? Date.now(),
  };
}

function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function matchRule(rule: SmartRule, track: SmartTrack, ctx: Required<EvalContext>, liked: Set<string>): boolean {
  const id = statsTrackId(track);
  const stat = ctx.stats[id];
  switch (rule.field) {
    case 'category': {
      const cat = categoryOf(track, ctx.categories);
      return rule.op === 'is' ? cat === rule.value : cat !== rule.value;
    }
    case 'favorite': {
      const fav = liked.has(id) || liked.has(track.key);
      return fav === rule.value;
    }
    case 'duration': {
      const minutes = (track.durationMs || 0) / 60000;
      if (!track.durationMs) return false;
      return rule.op === 'gte' ? minutes >= rule.value : minutes <= rule.value;
    }
    case 'playCount': {
      const count = stat?.playCount ?? 0;
      if (rule.op === 'gte') return count >= rule.value;
      if (rule.op === 'lte') return count <= rule.value;
      return count === rule.value;
    }
    case 'timeSlot': {
      const slot = TIME_SLOTS.find((s) => s.id === rule.value);
      if (!slot || !stat) return false;
      return slot.hours.some((h) => (stat.playedHours[h] ?? 0) > 0);
    }
    case 'lastPlayedDays': {
      const last = stat?.lastPlayedAt ?? 0;
      const threshold = ctx.now - rule.value * DAY_MS;
      if (rule.op === 'olderThan') return !last || last <= threshold;
      return Boolean(last) && last >= threshold;
    }
    case 'keyword': {
      const kw = rule.value.trim().toLowerCase();
      if (!kw) return true;
      const text = [track.title, track.artist, track.album].filter(Boolean).join(' ').toLowerCase();
      const hit = text.includes(kw);
      return rule.op === 'contains' ? hit : !hit;
    }
    case 'source': {
      const src = (track.source || '').toLowerCase();
      const want = rule.value.toLowerCase();
      if (src === want) return true;
      // 自定义音源常以 c- 前缀保存，名称里可能带平台名
      const name = (track.sourceName || '').toLowerCase();
      const label = SOURCE_OPTIONS.find((s) => s.id === want)?.label.toLowerCase() ?? '';
      return Boolean(want) && (src.includes(want) || (label ? name.includes(label) : false));
    }
  }
  return false;
}

export function evaluateSmartPlaylist(playlist: SmartPlaylist, tracks: SmartTrack[], context: EvalContext = {}): SmartTrack[] {
  const ctx = buildEvalContext(context);
  const liked = ctx.likedIds instanceof Set ? (ctx.likedIds as Set<string>) : new Set<string>(ctx.likedIds as Iterable<string>);
  const seen = new Set<string>();
  const unique: SmartTrack[] = [];
  for (const track of tracks) {
    if (!track || track.source === 'showcase') continue;
    const id = statsTrackId(track);
    if (seen.has(id)) continue;
    seen.add(id);
    unique.push(track);
  }
  const rules = playlist.rules;
  let matched = unique.filter((track) => {
    if (rules.length === 0) return true;
    return playlist.matchMode === 'any'
      ? rules.some((rule) => matchRule(rule, track, ctx, liked))
      : rules.every((rule) => matchRule(rule, track, ctx, liked));
  });

  const dir = playlist.sortDir === 'asc' ? 1 : -1;
  const statOf = (t: SmartTrack) => ctx.stats[statsTrackId(t)];
  const byTitle = (a: SmartTrack, b: SmartTrack) => a.title.localeCompare(b.title, 'zh-Hans-CN');
  switch (playlist.sortBy) {
    case 'playCount':
      matched.sort((a, b) => ((statOf(a)?.playCount ?? 0) - (statOf(b)?.playCount ?? 0)) * dir || byTitle(a, b));
      break;
    case 'duration':
      matched.sort((a, b) => ((a.durationMs || 0) - (b.durationMs || 0)) * dir || byTitle(a, b));
      break;
    case 'title':
      matched.sort((a, b) => byTitle(a, b) * dir);
      break;
    case 'random': {
      const seed = playlist.updatedAt || 1;
      matched.sort((a, b) => hashString(statsTrackId(a) + seed) - hashString(statsTrackId(b) + seed));
      if (playlist.sortDir === 'asc') matched.reverse();
      break;
    }
    case 'recent':
    default:
      matched.sort((a, b) => {
        const la = statOf(a)?.lastPlayedAt ?? 0;
        const lb = statOf(b)?.lastPlayedAt ?? 0;
        if (la === lb) return byTitle(a, b);
        // 从未播放的排在最后（降序）或最前（升序）
        return (la - lb) * dir;
      });
      break;
  }
  if (playlist.limit && playlist.limit > 0) matched = matched.slice(0, playlist.limit);
  return matched;
}

/* ---------------- 中文描述 ---------------- */

function sourceLabel(id: string): string {
  return SOURCE_OPTIONS.find((s) => s.id === id)?.label ?? id;
}

function fmtNum(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}

export function formatRuleSummary(rule: SmartRule): string {
  switch (rule.field) {
    case 'category':
      return (rule.op === 'is' ? '分类是「' : '分类不是「') + rule.value + '」';
    case 'favorite':
      return rule.value ? '已喜欢' : '未喜欢';
    case 'duration':
      return '时长 ' + (rule.op === 'gte' ? '≥ ' : '≤ ') + fmtNum(rule.value) + ' 分钟';
    case 'playCount':
      return '播放次数 ' + (rule.op === 'gte' ? '≥ ' : rule.op === 'lte' ? '≤ ' : '= ') + fmtNum(rule.value);
    case 'timeSlot': {
      const slot = TIME_SLOTS.find((s) => s.id === rule.value);
      return slot ? slot.label + ' ' + slot.range + ' 听过' : '指定时段听过';
    }
    case 'lastPlayedDays':
      return rule.op === 'olderThan' ? '超过 ' + rule.value + ' 天未听（含从未播放）' : rule.value + ' 天内听过';
    case 'keyword':
      return (rule.op === 'contains' ? '包含「' : '不包含「') + (rule.value || '…') + '」';
    case 'source':
      return '来源是' + sourceLabel(rule.value);
  }
  return '';
}

export function formatSortSummary(playlist: SmartPlaylist): string {
  const label = SORT_OPTIONS.find((s) => s.id === playlist.sortBy)?.label ?? '';
  const dir = playlist.sortBy === 'random' ? '' : playlist.sortDir === 'desc' ? '降序' : '升序';
  const limit = playlist.limit ? ' · 取前 ' + playlist.limit + ' 首' : '';
  return '按' + label + dir + limit;
}

export function formatPlaylistSummary(playlist: SmartPlaylist): string {
  if (playlist.rules.length === 0) return '全部歌曲';
  return playlist.rules.map(formatRuleSummary).join(playlist.matchMode === 'any' ? ' 或 ' : ' 且 ');
}
