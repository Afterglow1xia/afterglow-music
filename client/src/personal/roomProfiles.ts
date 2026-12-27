/** Afterglow 私人房间（RoomProfile v1）与零后端配方码（AG1:）分享系统。 */

import {
  getAmbienceLevels,
  setAmbienceLevel,
  type AmbienceId,
  type AmbienceLevels,
} from '../audio/ambienceEngine';
import {
  getDspSettings,
  updateDspSettings,
  type EqPresetId,
  type ReverbMode,
} from '../audio/dspEngine';
import { migrateLegacyColors, sanitizeUiConfig, type UiConfig } from './uiConfigStore';
import { THEME_PRESET_IDS } from './colorEngine';

export interface RoomAudioSnapshot {
  ambience: AmbienceLevels;
  reverbMode?: ReverbMode;
  reverbWet?: number;
  eqPreset?: EqPresetId;
}

export interface RoomThemeSnapshot {
  presetId: string;
  customAccent: string | null;
}

const THEME_STORAGE_KEY = 'afterglow:theme:v1';

export function readCurrentThemeSnapshot(): RoomThemeSnapshot {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    const t = raw ? (JSON.parse(raw) as { presetId?: unknown; customAccent?: unknown }) : {};
    return {
      presetId: typeof t.presetId === 'string' && THEME_PRESET_IDS.has(t.presetId) ? t.presetId : 'afterglow',
      customAccent: typeof t.customAccent === 'string' && t.customAccent ? t.customAccent : null,
    };
  } catch {
    return { presetId: 'afterglow', customAccent: null };
  }
}

function sanitizeThemeSnapshot(input: unknown): RoomThemeSnapshot | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const t = input as { presetId?: unknown; customAccent?: unknown };
  if (typeof t.presetId !== 'string' || !THEME_PRESET_IDS.has(t.presetId)) return undefined;
  return {
    presetId: t.presetId,
    customAccent: typeof t.customAccent === 'string' && t.customAccent ? t.customAccent : null,
  };
}

/** Migrates legacy zone colors (colorModel !== 2) before sanitizing an imported ui payload. */
function sanitizeImportedUi(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const migrated = migrateLegacyColors(raw, sanitizeUiConfig(raw));
  return migrated;
}

export interface RoomProfile {
  v: 1;
  id: string;
  name: string;
  subtitle?: string;
  builtin?: boolean;
  accentPreview: [string, string, string]; // [canvasBg, accentColor, aura2Color]
  ui: Partial<UiConfig>;
  /** Theme preset + custom accent so 「随主题自动」 zones resolve identically after import. */
  theme?: RoomThemeSnapshot;
  audio?: RoomAudioSnapshot;
  createdAt?: number;
}

const ROOMS_STORAGE_KEY = 'afterglow.personal.rooms.v1';
const ACTIVE_ROOM_KEY = 'afterglow.personal.activeRoom.v1';
export const RECIPE_PREFIX = 'AG1:';

const AMBIENCE_IDS: readonly AmbienceId[] = ['vinyl', 'rain', 'surf', 'hearth'];
const VALID_REVERB: ReadonlySet<string> = new Set(['off', 'vinyl_room', 'concert_hall', 'rain_car']);
const VALID_EQ_PRESET: ReadonlySet<string> = new Set(['flat', 'dusk', 'vocal', 'bass', 'live', 'custom']);

export const STARTER_ROOMS: readonly RoomProfile[] = [
  {
    v: 1,
    id: 'room-rainy-darkroom',
    name: '雨夜暗房',
    subtitle: '流体光影 · 窗雨微光 · 暖琥珀靛蓝',
    builtin: true,
    accentPreview: ['#0a0b14', '#f2a365', '#6b7fd7'],
    ui: {
      stageMode: 'fluid',
      accentColor: '#f2a365',
      canvasBg: '#0a0b14',
      aura2Color: '#6b7fd7',
      glassBlur: 38,
      surfaceOpacity: 64,
      borderRadius: 24,
      glowIntensity: 78,
      grainIntensity: 26,
      fontFamily: 'sans',
      uiFont: 'default',
      density: 'normal',
      atmoRainGlass: true,
      atmoVignette: true,
      atmoFilmGrain: false,
      atmoPointerRipple: true,
    },
    audio: {
      ambience: { vinyl: 0, rain: 0.36, surf: 0, hearth: 0 },
      reverbMode: 'rain_car',
      reverbWet: 0.28,
    },
  },
  {
    v: 1,
    id: 'room-film-cassette',
    name: '胶片磁带角',
    subtitle: '复古磁带 · 胶片颗粒 · 暖棕衬线',
    builtin: true,
    accentPreview: ['#120c0e', '#e89b5a', '#c47451'],
    ui: {
      stageMode: 'cassette',
      accentColor: '#e89b5a',
      canvasBg: '#120c0e',
      aura2Color: '#c47451',
      glassBlur: 22,
      surfaceOpacity: 78,
      borderRadius: 12,
      glowIntensity: 66,
      grainIntensity: 58,
      fontFamily: 'serif',
      uiFont: 'serif',
      density: 'normal',
      atmoFilmGrain: true,
      atmoVignette: true,
      atmoRainGlass: false,
      atmoPointerRipple: false,
    },
    audio: {
      ambience: { vinyl: 0.32, rain: 0, surf: 0, hearth: 0.14 },
      reverbMode: 'vinyl_room',
      reverbWet: 0.24,
    },
  },
  {
    v: 1,
    id: 'room-aurora-spectrum',
    name: '极光声波厅',
    subtitle: '声波舞台 · 玫瑰琥珀 · 指尖光晕涟漪',
    builtin: true,
    accentPreview: ['#0b0816', '#f472b6', '#f5a263'],
    ui: {
      stageMode: 'spectrum',
      accentColor: '#f472b6',
      canvasBg: '#0b0816',
      aura2Color: '#f5a263',
      glassBlur: 42,
      surfaceOpacity: 62,
      borderRadius: 26,
      glowIntensity: 88,
      grainIntensity: 18,
      fontFamily: 'sans',
      uiFont: 'default',
      density: 'normal',
      atmoPointerRipple: true,
      atmoVignette: true,
      atmoFilmGrain: false,
      atmoRainGlass: false,
    },
    audio: {
      ambience: { vinyl: 0, rain: 0, surf: 0, hearth: 0 },
      reverbMode: 'concert_hall',
      reverbWet: 0.22,
    },
  },
  {
    v: 1,
    id: 'room-midnight-minimal',
    name: '深夜极简台',
    subtitle: '沉浸歌词 · 深曜极简 · 紧凑利落',
    builtin: true,
    accentPreview: ['#07070b', '#f5a263', '#7c8594'],
    ui: {
      stageMode: 'lyrics',
      accentColor: '#f5a263',
      canvasBg: '#07070b',
      aura2Color: '#7c8594',
      glassBlur: 18,
      surfaceOpacity: 52,
      borderRadius: 16,
      glowIntensity: 48,
      grainIntensity: 12,
      fontFamily: 'sans',
      uiFont: 'sans',
      density: 'compact',
      atmoVignette: true,
      atmoFilmGrain: false,
      atmoRainGlass: false,
      atmoPointerRipple: false,
    },
    audio: {
      ambience: { vinyl: 0, rain: 0, surf: 0, hearth: 0 },
      reverbMode: 'off',
      reverbWet: 0.2,
    },
  },
];

function clamp01(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, Math.round(n * 100) / 100));
}

function clampWet(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0.24;
  return Math.max(0, Math.min(0.55, Math.round(n * 100) / 100));
}

function sanitizeAudioSnapshot(input: unknown): RoomAudioSnapshot | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const raw = input as Partial<RoomAudioSnapshot>;
  const rawAmb = raw.ambience && typeof raw.ambience === 'object' ? raw.ambience : ({} as Partial<AmbienceLevels>);
  const ambience: AmbienceLevels = {
    vinyl: clamp01(rawAmb.vinyl),
    rain: clamp01(rawAmb.rain),
    surf: clamp01(rawAmb.surf),
    hearth: clamp01(rawAmb.hearth),
  };
  const reverbMode = typeof raw.reverbMode === 'string' && VALID_REVERB.has(raw.reverbMode)
    ? (raw.reverbMode as ReverbMode)
    : undefined;
  const eqPreset = typeof raw.eqPreset === 'string' && VALID_EQ_PRESET.has(raw.eqPreset)
    ? (raw.eqPreset as EqPresetId)
    : undefined;
  const reverbWet = raw.reverbWet !== undefined ? clampWet(raw.reverbWet) : undefined;
  return { ambience, reverbMode, reverbWet, eqPreset };
}

function sanitizeRoomName(name: unknown): string {
  if (typeof name !== 'string') return '未命名房间';
  const trimmed = name.trim().slice(0, 28);
  return trimmed || '未命名房间';
}

export function sanitizeRoomProfile(input: unknown): RoomProfile | null {
  if (!input || typeof input !== 'object') return null;
  const obj = input as Partial<RoomProfile>;
  if (!obj.ui || typeof obj.ui !== 'object') return null;
  const fullUi = sanitizeUiConfig(sanitizeImportedUi(obj.ui));
  const id =
    typeof obj.id === 'string' && obj.id.trim().length > 0
      ? obj.id.trim().slice(0, 48)
      : `room-${Date.now().toString(36)}`;
  const name = sanitizeRoomName(obj.name);
  const subtitle = typeof obj.subtitle === 'string' ? obj.subtitle.trim().slice(0, 48) : undefined;
  const audio = sanitizeAudioSnapshot(obj.audio);

  return {
    v: 1,
    id,
    name,
    subtitle,
    builtin: false,
    accentPreview: [fullUi.canvasBg, fullUi.accentColor, fullUi.aura2Color],
    ui: fullUi,
    theme: sanitizeThemeSnapshot((obj as { theme?: unknown; t?: unknown }).theme ?? (obj as { t?: unknown }).t),
    audio,
    createdAt: typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) ? obj.createdAt : Date.now(),
  };
}

export function loadSavedRooms(): RoomProfile[] {
  try {
    const raw = localStorage.getItem(ROOMS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>(STARTER_ROOMS.map((r) => r.id));
    const list: RoomProfile[] = [];
    for (const item of parsed) {
      const clean = sanitizeRoomProfile(item);
      if (!clean || seen.has(clean.id)) continue;
      seen.add(clean.id);
      list.push(clean);
    }
    return list;
  } catch {
    return [];
  }
}

export function saveUserRooms(rooms: RoomProfile[]): void {
  try {
    const userOnly = rooms.filter((r) => !r.builtin);
    localStorage.setItem(ROOMS_STORAGE_KEY, JSON.stringify(userOnly));
  } catch {
    // ignore storage quota errors
  }
}

export function getActiveRoomId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_ROOM_KEY);
  } catch {
    return null;
  }
}

export function setActiveRoomId(id: string | null): void {
  try {
    if (!id) localStorage.removeItem(ACTIVE_ROOM_KEY);
    else localStorage.setItem(ACTIVE_ROOM_KEY, id);
  } catch {
    // ignore
  }
}

export function snapshotCurrentRoom(name: string, currentUi: UiConfig): RoomProfile {
  const cleanUi = sanitizeUiConfig(currentUi);
  const amb = getAmbienceLevels();
  const dsp = getDspSettings();
  return {
    v: 1,
    id: `room-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: sanitizeRoomName(name),
    subtitle: `${stageLabel(cleanUi.stageMode)} · 私人快照`,
    builtin: false,
    accentPreview: [cleanUi.canvasBg, cleanUi.accentColor, cleanUi.aura2Color],
    ui: cleanUi,
    theme: readCurrentThemeSnapshot(),
    audio: {
      ambience: { ...amb },
      reverbMode: dsp.reverbMode,
      reverbWet: dsp.reverbWet,
      eqPreset: dsp.preset,
    },
    createdAt: Date.now(),
  };
}

function stageLabel(mode: UiConfig['stageMode']): string {
  switch (mode) {
    case 'fluid': return '流体光影';
    case 'spectrum': return '声波舞台';
    case 'cassette': return '复古磁带';
    case 'lyrics': return '沉浸歌词';
    case 'vinyl': return '黑胶唱片';
  }
}

/** Smoothly applies room audio snapshot (ambience + reverb) without clicks. */
export function applyRoomAudio(audio?: RoomAudioSnapshot): void {
  if (!audio) return;
  if (audio.reverbMode !== undefined || audio.reverbWet !== undefined) {
    updateDspSettings({
      ...(audio.reverbMode !== undefined ? { reverbMode: audio.reverbMode } : {}),
      ...(audio.reverbWet !== undefined ? { reverbWet: audio.reverbWet } : {}),
    });
  }
  if (audio.ambience) {
    for (const id of AMBIENCE_IDS) {
      const target = clamp01(audio.ambience[id]);
      const current = getAmbienceLevels()[id] ?? 0;
      if (Math.abs(target - current) > 0.005) {
        void setAmbienceLevel(id, target);
      }
    }
  }
}

// --- UTF-8 safe Base64URL helpers ---
function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/** Serializes a room profile into a compact AG1:<base64url> recipe code. */
export function encodeRecipeCode(profile: RoomProfile): string {
  const payload = {
    v: 1,
    n: sanitizeRoomName(profile.name),
    u: sanitizeUiConfig(profile.ui),
    t: profile.theme ?? readCurrentThemeSnapshot(),
    ...(profile.audio ? { a: sanitizeAudioSnapshot(profile.audio) } : {}),
  };
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  return RECIPE_PREFIX + bytesToBase64Url(bytes);
}

/** Validates and decodes an AG1:<base64url> recipe code (never throws). */
export function decodeRecipeCode(raw: string): { ok: true; profile: RoomProfile } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: '请先粘贴 AG1: 配方码' };
  if (!trimmed.startsWith(RECIPE_PREFIX)) {
    return { ok: false, error: '配方码格式需以 AG1: 开头' };
  }
  const body = trimmed.slice(RECIPE_PREFIX.length).replace(/\s+/g, '');
  if (!body || !/^[A-Za-z0-9_-]+$/.test(body)) {
    return { ok: false, error: '配方码包含无效字符或已被截断' };
  }
  try {
    const bytes = base64UrlToBytes(body);
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const parsed = JSON.parse(json) as { v?: unknown; n?: unknown; u?: unknown; a?: unknown; t?: unknown };
    if (parsed && typeof parsed === 'object' && parsed.v !== undefined && Number(parsed.v) !== 1) {
      return { ok: false, error: '配方码版本不受支持，请升级 Afterglow 后再导入' };
    }
    if (!parsed || typeof parsed !== 'object' || !parsed.u || typeof parsed.u !== 'object') {
      return { ok: false, error: '配方码内容不完整，缺少视觉配置' };
    }
    const clean = sanitizeRoomProfile({
      v: 1,
      id: `recipe-${Date.now().toString(36)}`,
      name: typeof parsed.n === 'string' ? parsed.n : '导入的房间',
      subtitle: '配方码导入',
      ui: parsed.u,
      audio: parsed.a,
      theme: parsed.t,
    });
    if (!clean) return { ok: false, error: '配方码校验失败' };
    return { ok: true, profile: clean };
  } catch {
    return { ok: false, error: '配方码解析失败，请确认复制完整' };
  }
}

/** Exports a RoomProfile as pretty .afterglow.json string. */
export function exportRoomJson(profile: RoomProfile): string {
  return JSON.stringify(
    {
      schema: 'afterglow.room.v1',
      room: {
        v: 1,
        name: sanitizeRoomName(profile.name),
        ui: sanitizeUiConfig(profile.ui),
        theme: profile.theme ?? readCurrentThemeSnapshot(),
        ...(profile.audio ? { audio: sanitizeAudioSnapshot(profile.audio) } : {}),
      },
    },
    null,
    2,
  );
}

/** Parses an uploaded .afterglow.json file (supports room.v1 or legacy uiConfig.v3). */
export function parseRoomJsonFile(raw: string): { ok: true; profile: RoomProfile } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: '文件内容为空' };
  if (trimmed.startsWith(RECIPE_PREFIX)) {
    return decodeRecipeCode(trimmed);
  }
  try {
    const parsed = JSON.parse(trimmed) as {
      schema?: string;
      room?: Partial<RoomProfile>;
      uiConfig?: unknown;
      ui?: unknown;
      name?: string;
      audio?: unknown;
    };
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'JSON 格式无效' };
    }
    if (parsed.room && typeof parsed.room === 'object') {
      const clean = sanitizeRoomProfile({
        ...parsed.room,
        id: `import-${Date.now().toString(36)}`,
        subtitle: '文件导入',
      });
      if (!clean) return { ok: false, error: '房间配置文件缺少有效界面参数' };
      return { ok: true, profile: clean };
    }
    const uiRaw = parsed.uiConfig ?? parsed.ui ?? parsed;
    if (!uiRaw || typeof uiRaw !== 'object') {
      return { ok: false, error: '未识别到有效的 Afterglow 房间或界面配置' };
    }
    const clean = sanitizeRoomProfile({
      v: 1,
      id: `import-${Date.now().toString(36)}`,
      name: typeof parsed.name === 'string' ? parsed.name : '导入的房间',
      subtitle: '文件导入',
      ui: uiRaw,
      audio: parsed.audio,
    });
    if (!clean) return { ok: false, error: '配置校验失败' };
    return { ok: true, profile: clean };
  } catch {
    return { ok: false, error: 'JSON 文件解析失败，请确认是有效的 .afterglow.json 文件' };
  }
}
