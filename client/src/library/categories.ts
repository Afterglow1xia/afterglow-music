/**
 * 歌曲分类：内置分类 + 用户自定义分类 + 每首歌的手动归类。
 * 持久化在 localStorage（afterglow.categories.v1），通过自定义事件让所有打开的视图即时同步。
 */

import { useCallback, useSyncExternalStore } from 'react';

export const ALL_CATEGORY = '全部';

export const BUILTIN_CATEGORIES: readonly string[] = [
  '流行',
  '摇滚',
  '民谣',
  '电子',
  '纯音乐',
  '古风',
  '说唱',
  '日韩',
  '欧美',
  '深夜氛围',
];

export const CATEGORY_STORAGE_KEY = 'afterglow.categories.v1';
export const CATEGORY_EVENT = 'afterglow:categories-changed';

export interface CategoryState {
  customCategories: string[];
  /** trackId → 手动指定的分类 */
  overrides: Record<string, string>;
}

export interface ClassifiableTrack {
  key?: string;
  id?: string;
  source?: string;
  sourceTrackId?: string;
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  sourceName?: string;
}

const EMPTY: CategoryState = { customCategories: [], overrides: {} };

/** 同一首歌在资料库 / 本地音乐 / 最近播放里用同一个 id，保证手动分类处处一致。 */
export function categoryTrackId(track: ClassifiableTrack): string {
  if (track.source && track.sourceTrackId) return `${track.source}:${track.sourceTrackId}`;
  if (track.sourceTrackId) return track.sourceTrackId;
  if (track.id) return track.id;
  if (track.key) return track.key;
  return `${track.title ?? ''}|${track.artist ?? ''}`;
}

function sanitize(raw: unknown): CategoryState {
  if (!raw || typeof raw !== 'object') return EMPTY;
  const obj = raw as Partial<CategoryState>;
  const custom = Array.isArray(obj.customCategories)
    ? obj.customCategories.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];
  const overrides: Record<string, string> = {};
  if (obj.overrides && typeof obj.overrides === 'object') {
    for (const [id, value] of Object.entries(obj.overrides)) {
      if (typeof value === 'string' && value) overrides[id] = value;
    }
  }
  return { customCategories: [...new Set(custom.map((item) => item.trim()))], overrides };
}

let cache: CategoryState | null = null;
let cacheRaw: string | null = null;

function readState(): CategoryState {
  if (typeof window === 'undefined') return EMPTY;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(CATEGORY_STORAGE_KEY);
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

function writeState(next: CategoryState) {
  const raw = JSON.stringify(next);
  try {
    window.localStorage.setItem(CATEGORY_STORAGE_KEY, raw);
  } catch {
    /* 存储不可用时仅保留内存状态 */
  }
  cache = next;
  cacheRaw = raw;
  window.dispatchEvent(new CustomEvent(CATEGORY_EVENT));
}

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key === CATEGORY_STORAGE_KEY) listener();
  };
  window.addEventListener(CATEGORY_EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CATEGORY_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function getCategoryState(): CategoryState {
  return readState();
}

export function listCategories(state: CategoryState = readState()): string[] {
  return [ALL_CATEGORY, ...BUILTIN_CATEGORIES, ...state.customCategories.filter((c) => !BUILTIN_CATEGORIES.includes(c))];
}

export function addCustomCategory(name: string): { ok: boolean; name: string; reason?: string } {
  const clean = name.trim().replace(/\s+/g, ' ').slice(0, 12);
  if (!clean) return { ok: false, name: clean, reason: '请输入分类名称' };
  if (clean === ALL_CATEGORY || BUILTIN_CATEGORIES.includes(clean)) return { ok: false, name: clean, reason: '这个分类已经存在' };
  const state = readState();
  if (state.customCategories.includes(clean)) return { ok: false, name: clean, reason: '这个分类已经存在' };
  writeState({ ...state, customCategories: [...state.customCategories, clean] });
  return { ok: true, name: clean };
}

export function removeCustomCategory(name: string) {
  const state = readState();
  if (!state.customCategories.includes(name)) return;
  const overrides: Record<string, string> = {};
  for (const [id, value] of Object.entries(state.overrides)) {
    if (value !== name) overrides[id] = value;
  }
  writeState({ customCategories: state.customCategories.filter((item) => item !== name), overrides });
}

/** 手动指定分类；传 null 恢复自动识别。 */
export function assignCategory(track: ClassifiableTrack, category: string | null) {
  const state = readState();
  const id = categoryTrackId(track);
  const overrides = { ...state.overrides };
  if (!category || category === ALL_CATEGORY) delete overrides[id];
  else overrides[id] = category;
  writeState({ ...state, overrides });
}

const has = (text: string, words: string[]) => words.some((word) => text.includes(word));

const KANA = /[\u3040-\u30ff\u31f0-\u31ff]/;
const HANGUL = /[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/;
const HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const LATIN = /[a-z]/i;

/** 没有手动分类时，根据 genre / 专辑 / 歌名 / 歌手 自动归类。 */
export function classifyTrack(track: ClassifiableTrack): string {
  const genre = (track.genre ?? '').toLowerCase();
  const text = [track.genre, track.album, track.title, track.artist]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const names = `${track.title ?? ''} ${track.artist ?? ''}`;

  // genre 字段直接写了内置分类名时优先采用
  for (const category of BUILTIN_CATEGORIES) {
    if (genre && genre.trim() === category) return category;
  }

  if (has(text, ['piano', 'instrumental', '伴奏', '纯音乐', 'ost', '钢琴', '弦乐', '轻音乐', 'soundtrack'])) return '纯音乐';
  if (has(text, ['lofi', 'lo-fi', 'ambient', '深夜', '余晖', '晚安', '雨夜', 'synth', 'chill'])) return '深夜氛围';
  if (has(text, ['rock', 'band', '摇滚', '乐队', 'punk', 'metal'])) return '摇滚';
  if (has(text, ['folk', '民谣', '吉他', 'acoustic'])) return '民谣';
  if (has(text, ['edm', 'dj', 'remix', 'electro', '电子', 'house', 'techno'])) return '电子';
  if (has(text, ['rap', 'hip-hop', 'hiphop', 'hip hop', '说唱', '嘻哈'])) return '说唱';
  if (has(text, ['古风', '戏腔', '国风', '江湖', '江南', '笛', '古筝'])) return '古风';
  if (has(text, ['j-pop', 'jpop', 'k-pop', 'kpop', '日语', '韩语', '日文', '韩文'])) return '日韩';

  if (KANA.test(names) || HANGUL.test(names)) return '日韩';
  if (LATIN.test(names) && !HAN.test(names) && !KANA.test(names) && !HANGUL.test(names)) return '欧美';
  return '流行';
}

export function categoryOf(track: ClassifiableTrack, state: CategoryState = readState()): string {
  const override = state.overrides[categoryTrackId(track)];
  if (override) {
    if (BUILTIN_CATEGORIES.includes(override) || state.customCategories.includes(override)) return override;
  }
  return classifyTrack(track);
}

export function isManualCategory(track: ClassifiableTrack, state: CategoryState = readState()): boolean {
  const override = state.overrides[categoryTrackId(track)];
  return Boolean(override && (BUILTIN_CATEGORIES.includes(override) || state.customCategories.includes(override)));
}

export function useCategories() {
  const state = useSyncExternalStore(subscribe, readState, () => EMPTY);
  const categoryOfTrack = useCallback((track: ClassifiableTrack) => categoryOf(track, state), [state]);
  return {
    state,
    categories: listCategories(state),
    customCategories: state.customCategories,
    categoryOf: categoryOfTrack,
    isManual: (track: ClassifiableTrack) => isManualCategory(track, state),
    assign: assignCategory,
    addCustom: addCustomCategory,
    removeCustom: removeCustomCategory,
  };
}
