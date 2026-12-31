import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { usePersonal, registerZoneReader, type ThemePresetId } from './themeStore';
import { THEME_PRESET_IDS } from './colorEngine';
import {
  PRESET_EVENT,
  ZONE_KEYS,
  applyUnifiedPalette,
  setAlbumThemeOverlay,
  isHexColor as isHexColorEngine,
  type ZoneColors,
} from './colorEngine';
import {
  CUSTOM_FONT_PREFIX,
  areCustomFontsHydrated,
  customFontStack,
  hydrateAllCustomFonts,
  subscribeCustomFonts,
  getCustomFontsSnapshot,
} from './fontStore';

export type UiFontChoice = 'default' | 'serif' | 'sans' | 'rounded' | 'mono' | `custom:${string}`;
export type LyricFontChoice = 'follow-ui' | UiFontChoice;

export type UiTemplateId = 'horizon' | 'minimal' | 'vinyl' | 'neon';
export type PlaybarStyle = 'capsule' | 'docked' | 'mini';
export type PlaybackStageMode = 'fluid' | 'spectrum' | 'cassette' | 'lyrics' | 'vinyl';
export type UiFontFamily = 'sans' | 'serif' | 'mono' | 'handwriting';
export type ModuleId = 'categories' | 'moodRadio' | 'soundJournal' | 'capsules' | 'platformSync';
export type HomeModuleId = 'categories' | 'smartPlaylists' | 'recent' | 'playlists';

export type NavPosition = 'top' | 'left' | 'hidden';
export type NavAlign = 'left' | 'center' | 'right';
export type PlaybarPosition = 'bottom' | 'top';
export type LibraryView = 'list' | 'grid' | 'split';
export type ContentWidth = 'centered' | 'wide';
export type UiDensity = 'compact' | 'normal' | 'spacious';

export type DesktopNavId =
  | 'library'
  | 'profile'
  | 'recent'
  | 'liked'
  | 'local'
  | 'playlists'
  | 'search'
  | 'sources';

export type MobileTabId =
  | 'discover'
  | 'search'
  | 'mine'
  | 'recent'
  | 'liked'
  | 'local'
  | 'sources';

export interface ModuleItem {
  id: ModuleId;
  label: string;
  enabled: boolean;
}

export interface DesktopNavItem {
  id: DesktopNavId;
  label: string;
  enabled: boolean;
}

export interface MobileTabItem {
  id: MobileTabId;
  label: string;
  enabled: boolean;
}

export interface UiConfig {
  // Freeform colors & custom background
  accentColor: string;
  canvasBg: string;
  aura2Color: string;
  /** 按区域自定义颜色：'' = 随主题自动 */
  cardBg: string;
  navBg: string;
  playbarBg: string;
  textColor: string;
  lyricColor: string;
  /** 配色模型版本：2 = 颜色字段 '' 表示随主题 */
  colorModel: number;
  bgScrimOpacity: number; // 0..90 (%)
  // Continuous material & typography sliders
  glassBlur: number; // 0..48 (px)
  surfaceOpacity: number; // 20..95 (%)
  borderRadius: number; // 0..36 (px)
  fontScale: number; // 85..120 (%)
  glowIntensity: number; // 0..100 (%)
  grainIntensity: number; // 0..100 (%)
  fontFamily: UiFontFamily;
  /** 全局界面字体：default 表示沿用原有「界面字体」设置 */
  uiFont: UiFontChoice;
  /** 歌词专属字体：follow-ui 跟随全局界面字体，default 保持原有歌词字体风格 */
  lyricFont: LyricFontChoice;
  // Structural page skeleton & navigation
  navPosition: NavPosition;
  navAlign: NavAlign;
  desktopNavItems: DesktopNavItem[];
  mobileTabItems: MobileTabItem[];
  playbarPosition: PlaybarPosition;
  libraryView: LibraryView;
  contentWidth: ContentWidth;
  density: UiDensity;
  // Layout & PlayBar
  stageMode: PlaybackStageMode;
  playbarStyle: PlaybarStyle;
  showPlaybarWave: boolean;
  spinCoverDisc: boolean;
  // Stage atmosphere layers
  atmoFilmGrain: boolean;
  atmoRainGlass: boolean;
  atmoVignette: boolean;
  atmoPointerRipple: boolean;
  // Customizable home/library module order & visibility
  homeOrder: HomeModuleId[];
  homeHidden: HomeModuleId[];
  modules: ModuleItem[];
  /** 封面炼金术：调色人格 */
  alchemyPersonality: AlchemyPersonality;
  /** 随曲自动变色 */
  coverAutoColor: boolean;
  /** 词境工坊：歌词排版 */
  lyricLayout: LyricLayout;
  /** 纯享背景氛围：极光流体 | 唱片柔焦 */
  pureBackdrop: PureBackdropMode;
}

export type AlchemyPersonality = 'darkroom' | 'morandi' | 'cyber' | 'paper';
export type PureBackdropMode = 'aurora' | 'blurred-cover';

export type LyricLayout = 'kinetic' | 'poster' | 'diagonal' | 'depth3d' | 'cinema' | 'magazine' | 'vertical';

export const LYRIC_LAYOUTS: readonly LyricLayout[] = ['kinetic', 'poster', 'diagonal', 'depth3d', 'cinema', 'magazine', 'vertical'];

export const LYRIC_LAYOUT_OPTIONS: { id: LyricLayout; label: string; desc: string }[] = [
  { id: 'kinetic', label: '动感分镜', desc: 'MV 4 镜头动感编排 + 柔羽逐字扫光' },
  { id: 'poster', label: '大字节奏', desc: '当前句超大字号，左右错落弹入' },
  { id: 'diagonal', label: '斜排律动', desc: '歌词沿倾斜视角流动推进' },
  { id: 'depth3d', label: '3D 景深', desc: '当前句推向眼前，前后句退入纵深虚化' },
  { id: 'cinema', label: '经典流体', desc: '平滑流体滚动歌词' },
  { id: 'magazine', label: '左对齐', desc: '大字号左对齐，扫读更轻松' },
  { id: 'vertical', label: '竖排', desc: '中日文竖排，从右向左展开' },
];

export const MODULE_META: Record<ModuleId, { label: string; desc: string }> = {
  categories: { label: '歌曲分类栏', desc: '资料库与本地曲库顶部筛选胶囊' },
  moodRadio: { label: '此刻漫游电台', desc: '个人主页氛围声场心情卡' },
  soundJournal: { label: '听歌统计', desc: '按小时沉淀私密聆听节律环' },
  capsules: { label: '歌词时空胶囊墙', desc: '收藏的私人歌词批注与回响' },
  platformSync: { label: '平台账号与歌单接入', desc: '自建网易云 / 酷狗同步卡片' },
};

export const HOME_MODULE_META: Record<HomeModuleId, { label: string; desc: string }> = {
  categories: { label: '歌曲分类概览', desc: '按情绪与场景一键筛选曲库' },
  smartPlaylists: { label: '规则动态歌单', desc: '自动刷新匹配的私人电台画廊' },
  recent: { label: '最近常听', desc: '最近播放的曲目快速续听' },
  playlists: { label: '歌单画廊', desc: '收藏与自建歌单封套墙' },
};

export const DEFAULT_HOME_ORDER: readonly HomeModuleId[] = [
  'categories',
  'smartPlaylists',
  'recent',
  'playlists',
];

export const DESKTOP_NAV_META: Record<DesktopNavId, { label: string }> = {
  library: { label: '资料库' },
  profile: { label: '个人主页' },
  recent: { label: '最近播放' },
  liked: { label: '我喜欢' },
  local: { label: '本地音乐' },
  playlists: { label: '歌单' },
  search: { label: '搜索' },
  sources: { label: '音源接入' },
};

export const MOBILE_TAB_META: Record<MobileTabId, { label: string }> = {
  discover: { label: '资料库' },
  search: { label: '搜索' },
  mine: { label: '我的' },
  recent: { label: '最近' },
  liked: { label: '喜欢' },
  local: { label: '本地' },
  sources: { label: '音源' },
};

export const FONT_FAMILY_OPTIONS: readonly { id: UiFontFamily; label: string; stack: string }[] = [
  {
    id: 'sans',
    label: '默认无衬线',
    stack: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'PingFang SC', 'Microsoft YaHei', sans-serif",
  },
  {
    id: 'serif',
    label: '优雅衬线',
    stack: "'Songti SC', 'Noto Serif SC', 'STSong', Georgia, 'Times New Roman', serif",
  },
  {
    id: 'mono',
    label: '等宽极客',
    stack: "'JetBrains Mono', 'SF Mono', ui-monospace, Menlo, Consolas, 'PingFang SC', monospace",
  },
  {
    id: 'handwriting',
    label: '艺术手写',
    stack: "'Kaiti SC', 'STKaiti', 'KaiTi', 'BiauKai', 'Segoe Script', cursive",
  },
];

const SYSTEM_SANS_STACK =
  "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif";

export const UI_FONT_PRESETS: readonly { id: Exclude<UiFontChoice, `custom:${string}`>; label: string; stack: string }[] = [
  { id: 'default', label: '系统默认', stack: SYSTEM_SANS_STACK },
  {
    id: 'serif',
    label: '暗房衬线',
    stack: "'Songti SC', 'Noto Serif SC', 'STSong', 'Source Han Serif SC', Georgia, 'Times New Roman', serif",
  },
  {
    id: 'sans',
    label: '极简无衬线',
    stack: "'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', 'Helvetica Neue', Arial, sans-serif",
  },
  {
    id: 'rounded',
    label: '圆润手写',
    stack: "'Yuanti SC', 'YouYuan', 'STYuanti', 'Kaiti SC', 'STKaiti', 'KaiTi', 'Arial Rounded MT Bold', cursive",
  },
  {
    id: 'mono',
    label: '等宽胶片',
    stack: "'JetBrains Mono', 'SF Mono', ui-monospace, Menlo, Consolas, 'PingFang SC', monospace",
  },
];

/** 原有歌词默认字体（styles.css .verse-text-original） */
const LYRIC_DEFAULT_STACK =
  '-apple-system, BlinkMacSystemFont, "PingFang SC", "HarmonyOS Sans SC", "Segoe UI", "Microsoft YaHei", sans-serif';

const CUSTOM_ID_RE = /^custom:[A-Za-z0-9_-]{1,64}$/;

export function isCustomFontChoice(v: unknown): v is `custom:${string}` {
  return typeof v === 'string' && CUSTOM_ID_RE.test(v);
}

function isUiFontChoice(v: unknown): v is UiFontChoice {
  return v === 'default' || v === 'serif' || v === 'sans' || v === 'rounded' || v === 'mono' || isCustomFontChoice(v);
}

function isLyricFontChoice(v: unknown): v is LyricFontChoice {
  return v === 'follow-ui' || isUiFontChoice(v);
}

function legacyFontToUiFont(f: UiFontFamily): UiFontChoice {
  if (f === 'serif') return 'serif';
  if (f === 'mono') return 'mono';
  if (f === 'handwriting') return 'rounded';
  return 'default';
}

function uiFontToLegacyFont(f: UiFontChoice, fallback: UiFontFamily): UiFontFamily {
  if (f === 'serif') return 'serif';
  if (f === 'mono') return 'mono';
  if (f === 'rounded') return 'handwriting';
  if (f === 'sans' || f === 'default') return 'sans';
  return fallback;
}

function presetStack(choice: UiFontChoice): string | null {
  if (isCustomFontChoice(choice)) {
    const id = choice.slice(CUSTOM_FONT_PREFIX.length);
    return customFontStack(`ag-custom-${id}`, SYSTEM_SANS_STACK);
  }
  return UI_FONT_PRESETS.find((p) => p.id === choice)?.stack ?? null;
}

const DEFAULT_MODULE_ORDER: readonly ModuleId[] = [
  'categories',
  'moodRadio',
  'soundJournal',
  'capsules',
  'platformSync',
];

const DEFAULT_DESKTOP_NAV_ORDER: readonly DesktopNavId[] = [
  'library',
  'profile',
  'recent',
  'liked',
  'local',
  'playlists',
  'search',
  'sources',
];

const DEFAULT_DESKTOP_NAV_OFF: readonly DesktopNavId[] = ['sources'];

const DEFAULT_MOBILE_TAB_ORDER: readonly MobileTabId[] = [
  'discover',
  'search',
  'mine',
  'recent',
  'liked',
  'local',
  'sources',
];

const DEFAULT_MOBILE_TAB_ON: readonly MobileTabId[] = ['discover', 'search', 'mine'];

function makeModules(disabled: ModuleId[] = [], order: readonly ModuleId[] = DEFAULT_MODULE_ORDER): ModuleItem[] {
  const off = new Set(disabled);
  return order.map((id) => ({
    id,
    label: MODULE_META[id].label,
    enabled: !off.has(id),
  }));
}

function makeDesktopNavItems(
  disabled: readonly DesktopNavId[] = DEFAULT_DESKTOP_NAV_OFF,
  order: readonly DesktopNavId[] = DEFAULT_DESKTOP_NAV_ORDER,
): DesktopNavItem[] {
  const off = new Set(disabled);
  return order.map((id) => ({
    id,
    label: DESKTOP_NAV_META[id].label,
    enabled: !off.has(id),
  }));
}

function makeMobileTabItems(
  enabledList: readonly MobileTabId[] = DEFAULT_MOBILE_TAB_ON,
  order: readonly MobileTabId[] = DEFAULT_MOBILE_TAB_ORDER,
): MobileTabItem[] {
  const on = new Set(enabledList);
  return order.map((id) => ({
    id,
    label: MOBILE_TAB_META[id].label,
    enabled: on.has(id),
  }));
}

export const DEFAULT_UI_CONFIG: UiConfig = {
  accentColor: '',
  canvasBg: '',
  aura2Color: '',
  cardBg: '',
  navBg: '',
  playbarBg: '',
  textColor: '',
  lyricColor: '',
  colorModel: 2,
  bgScrimOpacity: 52,
  glassBlur: 36,
  surfaceOpacity: 68,
  borderRadius: 24,
  fontScale: 100,
  glowIntensity: 72,
  grainIntensity: 30,
  fontFamily: 'sans',
  uiFont: 'default',
  lyricFont: 'default',
  navPosition: 'top',
  navAlign: 'center',
  desktopNavItems: makeDesktopNavItems(),
  mobileTabItems: makeMobileTabItems(),
  playbarPosition: 'bottom',
  libraryView: 'list',
  contentWidth: 'centered',
  density: 'normal',
  stageMode: 'lyrics',
  playbarStyle: 'capsule',
  showPlaybarWave: true,
  spinCoverDisc: true,
  atmoFilmGrain: false,
  atmoRainGlass: false,
  atmoVignette: true,
  atmoPointerRipple: true,
  homeOrder: [...DEFAULT_HOME_ORDER],
  homeHidden: [],
  modules: makeModules([]),
  alchemyPersonality: 'darkroom',
  coverAutoColor: true,
  lyricLayout: 'kinetic',
  pureBackdrop: 'aurora',
};

export interface QuickStarter {
  id: UiTemplateId;
  name: string;
  themePreset: ThemePresetId;
  config: UiConfig;
}

export const QUICK_STARTERS: readonly QuickStarter[] = [
  {
    id: 'horizon',
    name: '默认',
    themePreset: 'afterglow',
    config: DEFAULT_UI_CONFIG,
  },
  {
    id: 'minimal',
    name: '极简',
    themePreset: 'afterglow',
    config: {
      ...DEFAULT_UI_CONFIG,
      accentColor: '#f5a263',
      canvasBg: '#09090d',
      aura2Color: '#94a3b8',
      glassBlur: 24,
      surfaceOpacity: 56,
      borderRadius: 18,
      fontScale: 94,
      glowIntensity: 48,
      grainIntensity: 15,
      stageMode: 'lyrics',
      playbarStyle: 'mini',
      modules: makeModules(['soundJournal', 'capsules', 'platformSync']),
    },
  },
  {
    id: 'vinyl',
    name: '黑胶',
    themePreset: 'afterglow',
    config: {
      ...DEFAULT_UI_CONFIG,
      accentColor: '#e89b5a',
      canvasBg: '#120c10',
      aura2Color: '#b86a52',
      glassBlur: 20,
      surfaceOpacity: 82,
      borderRadius: 8,
      fontScale: 104,
      glowIntensity: 66,
      grainIntensity: 72,
      fontFamily: 'serif',
      stageMode: 'vinyl',
      playbarStyle: 'docked',
      modules: makeModules([]),
    },
  },
  {
    id: 'neon',
    name: '霓虹',
    themePreset: 'synthwave',
    config: {
      ...DEFAULT_UI_CONFIG,
      accentColor: '#e879f9',
      canvasBg: '#0e0817',
      aura2Color: '#fb7185',
      glassBlur: 44,
      surfaceOpacity: 62,
      borderRadius: 32,
      fontScale: 100,
      glowIntensity: 92,
      grainIntensity: 25,
      stageMode: 'spectrum',
      playbarStyle: 'capsule',
      modules: makeModules([]),
    },
  },
];

const STORAGE_KEY = 'afterglow.uiConfig.v1';
const PURE_LYRICS_MIGRATION_KEY = 'afterglow.pureDefaultLyrics.v1';
const PURE_KINETIC_MIGRATION_KEY = 'afterglow.pureKineticDefault.v1';
const FOLLOW_COVER_MIGRATION_KEY = 'afterglow.followCoverDefault.v1';

let latestConfigForPalette: UiConfig | null = null;
let latestThemeForPalette: { presetId: string; customAccent: string | null } = { presetId: 'daylight', customAccent: null };
function readThemeForPalette(): { presetId: string; customAccent: string | null } {
  if (latestThemeForPalette.presetId !== 'afterglow' || latestThemeForPalette.customAccent) return latestThemeForPalette;
  try {
    const raw = localStorage.getItem('afterglow:theme:v1');
    if (raw) {
      const t = JSON.parse(raw) as { presetId?: string; customAccent?: string | null };
      return { presetId: t.presetId ?? 'daylight', customAccent: t.customAccent ?? null };
    }
  } catch {
    /* ignore */
  }
  return latestThemeForPalette;
}

function isHexColor(v: unknown): v is string {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim());
}

/** 区域颜色：合法 hex 保留；'' / 非法 → 随主题 */
function zoneColor(v: unknown): string {
  return isHexColorEngine(v) ? v.trim().toLowerCase() : '';
}

const LEGACY_AUTO_CANVAS = new Set(['#0b0a10', '#09090d', '#120c10', '#0e0817']);
const LEGACY_AUTO_ACCENT = new Set(['#f5a263', '#e89b5a', '#e879f9']);
const LEGACY_AUTO_AURA2 = new Set(['#e26274', '#94a3b8', '#b86a52', '#fb7185']);

/**
 * 旧版（colorModel 缺失）保存的配置里，三个颜色总是有具体值，默认就是暗房黑/琥珀。
 * 若仍是旧默认或旧快捷起点的颜色，视为「随主题」，否则保留为用户自定义覆盖。
 */
export function migrateLegacyColors(raw: unknown, cfg: UiConfig): UiConfig {
  if (!raw || typeof raw !== 'object') return cfg;
  const obj = raw as Record<string, unknown>;
  if (obj.colorModel === 2) return cfg;
  const norm = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : '');
  const next = { ...cfg };
  if (LEGACY_AUTO_CANVAS.has(norm(obj.canvasBg))) next.canvasBg = '';
  if (LEGACY_AUTO_ACCENT.has(norm(obj.accentColor))) next.accentColor = '';
  if (LEGACY_AUTO_AURA2.has(norm(obj.aura2Color))) next.aura2Color = '';
  return next;
}

function clamp(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.round(Math.max(min, Math.min(max, v)));
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return [245, 162, 99];
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function mixHex(hex: string, delta: number): string {
  const [r, g, b] = hexToRgb(hex);
  const c = (n: number) => Math.max(0, Math.min(255, n + delta)).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

function sanitizeModules(input: unknown): ModuleItem[] {
  const seen = new Set<ModuleId>();
  const result: ModuleItem[] = [];
  if (Array.isArray(input)) {
    for (const raw of input) {
      if (!raw || typeof raw !== 'object') continue;
      const id = (raw as { id?: unknown }).id;
      if (typeof id !== 'string' || !(id in MODULE_META)) continue;
      const modId = id as ModuleId;
      if (seen.has(modId)) continue;
      seen.add(modId);
      const enabled = typeof (raw as { enabled?: unknown }).enabled === 'boolean'
        ? (raw as { enabled: boolean }).enabled
        : true;
      result.push({ id: modId, label: MODULE_META[modId].label, enabled });
    }
  }
  for (const id of DEFAULT_MODULE_ORDER) {
    if (!seen.has(id)) {
      result.push({ id, label: MODULE_META[id].label, enabled: true });
    }
  }
  return result;
}

function sanitizeDesktopNavItems(input: unknown): DesktopNavItem[] {
  const seen = new Set<DesktopNavId>();
  const result: DesktopNavItem[] = [];
  const defaultOff = new Set<DesktopNavId>(DEFAULT_DESKTOP_NAV_OFF);
  if (Array.isArray(input)) {
    for (const raw of input) {
      if (!raw || typeof raw !== 'object') continue;
      const id = (raw as { id?: unknown }).id;
      if (typeof id !== 'string' || !(id in DESKTOP_NAV_META)) continue;
      const navId = id as DesktopNavId;
      if (seen.has(navId)) continue;
      seen.add(navId);
      const enabled = typeof (raw as { enabled?: unknown }).enabled === 'boolean'
        ? (raw as { enabled: boolean }).enabled
        : !defaultOff.has(navId);
      result.push({ id: navId, label: DESKTOP_NAV_META[navId].label, enabled });
    }
  }
  for (const id of DEFAULT_DESKTOP_NAV_ORDER) {
    if (!seen.has(id)) {
      result.push({ id, label: DESKTOP_NAV_META[id].label, enabled: !defaultOff.has(id) });
    }
  }
  if (!result.some((item) => item.enabled) && result.length > 0) {
    result[0].enabled = true;
  }
  return result;
}

function sanitizeMobileTabItems(input: unknown): MobileTabItem[] {
  const seen = new Set<MobileTabId>();
  const result: MobileTabItem[] = [];
  const defaultOn = new Set<MobileTabId>(DEFAULT_MOBILE_TAB_ON);
  if (Array.isArray(input)) {
    for (const raw of input) {
      if (!raw || typeof raw !== 'object') continue;
      const id = (raw as { id?: unknown }).id;
      if (typeof id !== 'string' || !(id in MOBILE_TAB_META)) continue;
      const tabId = id as MobileTabId;
      if (seen.has(tabId)) continue;
      seen.add(tabId);
      const enabled = typeof (raw as { enabled?: unknown }).enabled === 'boolean'
        ? (raw as { enabled: boolean }).enabled
        : defaultOn.has(tabId);
      result.push({ id: tabId, label: MOBILE_TAB_META[tabId].label, enabled });
    }
  }
  for (const id of DEFAULT_MOBILE_TAB_ORDER) {
    if (!seen.has(id)) {
      result.push({ id, label: MOBILE_TAB_META[id].label, enabled: defaultOn.has(id) });
    }
  }
  // Enforce 2..5 enabled tabs
  let enabledCount = result.filter((i) => i.enabled).length;
  if (enabledCount < 2) {
    for (const item of result) {
      if (!item.enabled) {
        item.enabled = true;
        enabledCount++;
        if (enabledCount >= 2) break;
      }
    }
  } else if (enabledCount > 5) {
    for (let i = result.length - 1; i >= 0 && enabledCount > 5; i--) {
      if (result[i].enabled) {
        result[i].enabled = false;
        enabledCount--;
      }
    }
  }
  return result;
}

function sanitizeHomeOrder(input: unknown): HomeModuleId[] {
  const seen = new Set<HomeModuleId>();
  const result: HomeModuleId[] = [];
  if (Array.isArray(input)) {
    for (const raw of input) {
      if (typeof raw !== 'string' || !(raw in HOME_MODULE_META)) continue;
      const id = raw as HomeModuleId;
      if (seen.has(id)) continue;
      seen.add(id);
      result.push(id);
    }
  }
  for (const id of DEFAULT_HOME_ORDER) {
    if (!seen.has(id)) result.push(id);
  }
  return result;
}

function sanitizeHomeHidden(input: unknown): HomeModuleId[] {
  const seen = new Set<HomeModuleId>();
  const result: HomeModuleId[] = [];
  if (Array.isArray(input)) {
    for (const raw of input) {
      if (typeof raw !== 'string' || !(raw in HOME_MODULE_META)) continue;
      const id = raw as HomeModuleId;
      if (seen.has(id)) continue;
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

function cloneConfig(c: UiConfig): UiConfig {
  return {
    ...c,
    desktopNavItems: c.desktopNavItems.map((i) => ({ ...i })),
    mobileTabItems: c.mobileTabItems.map((i) => ({ ...i })),
    homeOrder: [...c.homeOrder],
    homeHidden: [...c.homeHidden],
    modules: c.modules.map((m) => ({ ...m })),
  };
}

export function sanitizeUiConfig(input: unknown): UiConfig {
  if (!input || typeof input !== 'object') return cloneConfig(DEFAULT_UI_CONFIG);
  const obj = input as Partial<UiConfig>;
  const stageMode: PlaybackStageMode =
    obj.stageMode === 'fluid' ||
    obj.stageMode === 'spectrum' ||
    obj.stageMode === 'cassette' ||
    obj.stageMode === 'lyrics' ||
    obj.stageMode === 'vinyl'
      ? obj.stageMode
      : DEFAULT_UI_CONFIG.stageMode;
  const playbarStyle: PlaybarStyle =
    obj.playbarStyle === 'capsule' || obj.playbarStyle === 'docked' || obj.playbarStyle === 'mini'
      ? obj.playbarStyle
      : DEFAULT_UI_CONFIG.playbarStyle;
  const fontFamily: UiFontFamily =
    obj.fontFamily === 'sans' ||
    obj.fontFamily === 'serif' ||
    obj.fontFamily === 'mono' ||
    obj.fontFamily === 'handwriting'
      ? obj.fontFamily
      : DEFAULT_UI_CONFIG.fontFamily;
  const navPosition: NavPosition =
    obj.navPosition === 'top' || obj.navPosition === 'left' || obj.navPosition === 'hidden'
      ? obj.navPosition
      : DEFAULT_UI_CONFIG.navPosition;
  const navAlign: NavAlign =
    obj.navAlign === 'left' || obj.navAlign === 'center' || obj.navAlign === 'right'
      ? obj.navAlign
      : DEFAULT_UI_CONFIG.navAlign;
  const playbarPosition: PlaybarPosition =
    obj.playbarPosition === 'bottom' || obj.playbarPosition === 'top'
      ? obj.playbarPosition
      : DEFAULT_UI_CONFIG.playbarPosition;
  const libraryView: LibraryView =
    obj.libraryView === 'list' || obj.libraryView === 'grid' || obj.libraryView === 'split'
      ? obj.libraryView
      : DEFAULT_UI_CONFIG.libraryView;
  const contentWidth: ContentWidth =
    obj.contentWidth === 'centered' || obj.contentWidth === 'wide'
      ? obj.contentWidth
      : DEFAULT_UI_CONFIG.contentWidth;
  const density: UiDensity =
    obj.density === 'compact' || obj.density === 'normal' || obj.density === 'spacious'
      ? obj.density
      : DEFAULT_UI_CONFIG.density;

  return {
    accentColor: zoneColor(obj.accentColor),
    canvasBg: zoneColor(obj.canvasBg),
    aura2Color: zoneColor(obj.aura2Color),
    cardBg: zoneColor((obj as Partial<ZoneColors>).cardBg),
    navBg: zoneColor((obj as Partial<ZoneColors>).navBg),
    playbarBg: zoneColor((obj as Partial<ZoneColors>).playbarBg),
    textColor: zoneColor((obj as Partial<ZoneColors>).textColor),
    lyricColor: zoneColor((obj as Partial<ZoneColors>).lyricColor),
    colorModel: 2,
    bgScrimOpacity: clamp(obj.bgScrimOpacity, 0, 90, DEFAULT_UI_CONFIG.bgScrimOpacity),
    glassBlur: clamp(obj.glassBlur, 0, 48, DEFAULT_UI_CONFIG.glassBlur),
    surfaceOpacity: clamp(obj.surfaceOpacity, 20, 95, DEFAULT_UI_CONFIG.surfaceOpacity),
    borderRadius: clamp(obj.borderRadius, 0, 36, DEFAULT_UI_CONFIG.borderRadius),
    fontScale: clamp(obj.fontScale, 85, 120, DEFAULT_UI_CONFIG.fontScale),
    glowIntensity: clamp(obj.glowIntensity, 0, 100, DEFAULT_UI_CONFIG.glowIntensity),
    grainIntensity: clamp(obj.grainIntensity, 0, 100, DEFAULT_UI_CONFIG.grainIntensity),
    fontFamily,
    uiFont: (() => {
      const raw = (obj as { uiFont?: unknown }).uiFont;
      if (isUiFontChoice(raw)) return raw;
      // 旧版配置没有 uiFont：由原有 fontFamily 推导，保持外观不变
      return legacyFontToUiFont(fontFamily);
    })(),
    lyricFont: (() => {
      const raw = (obj as { lyricFont?: unknown }).lyricFont;
      return isLyricFontChoice(raw) ? raw : DEFAULT_UI_CONFIG.lyricFont;
    })(),
    navPosition,
    navAlign,
    desktopNavItems: sanitizeDesktopNavItems(obj.desktopNavItems),
    mobileTabItems: sanitizeMobileTabItems(obj.mobileTabItems),
    playbarPosition,
    libraryView,
    contentWidth,
    density,
    stageMode,
    playbarStyle,
    showPlaybarWave: typeof obj.showPlaybarWave === 'boolean' ? obj.showPlaybarWave : true,
    spinCoverDisc: typeof obj.spinCoverDisc === 'boolean' ? obj.spinCoverDisc : true,
    atmoFilmGrain: typeof obj.atmoFilmGrain === 'boolean' ? obj.atmoFilmGrain : DEFAULT_UI_CONFIG.atmoFilmGrain,
    atmoRainGlass: typeof obj.atmoRainGlass === 'boolean' ? obj.atmoRainGlass : DEFAULT_UI_CONFIG.atmoRainGlass,
    atmoVignette: typeof obj.atmoVignette === 'boolean' ? obj.atmoVignette : DEFAULT_UI_CONFIG.atmoVignette,
    atmoPointerRipple: typeof obj.atmoPointerRipple === 'boolean' ? obj.atmoPointerRipple : DEFAULT_UI_CONFIG.atmoPointerRipple,
    homeOrder: sanitizeHomeOrder(obj.homeOrder),
    homeHidden: sanitizeHomeHidden(obj.homeHidden),
    modules: sanitizeModules(obj.modules),
    alchemyPersonality:
      obj.alchemyPersonality === 'morandi' || obj.alchemyPersonality === 'cyber' || obj.alchemyPersonality === 'paper' || obj.alchemyPersonality === 'darkroom'
        ? obj.alchemyPersonality
        : 'darkroom',
    coverAutoColor: typeof obj.coverAutoColor === 'boolean' ? obj.coverAutoColor : true,
    lyricLayout: LYRIC_LAYOUTS.includes(obj.lyricLayout as LyricLayout) ? (obj.lyricLayout as LyricLayout) : 'kinetic',
    pureBackdrop: obj.pureBackdrop === 'blurred-cover' ? 'blurred-cover' : 'aurora',
  };
}

function readStoredConfig(): UiConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return cloneConfig(DEFAULT_UI_CONFIG);
    const parsed = JSON.parse(raw);
    const cfg = migrateLegacyColors(parsed, sanitizeUiConfig(parsed));
    // BIB-31: 纯享模式默认改为「只有歌词」。旧配置里仍是旧默认 'fluid' 的，一次性迁移为 'lyrics'；
    // 迁移后用户在双击唤出的舞台切换里重新选择的舞台会被保留。
    try {
      if (localStorage.getItem(PURE_LYRICS_MIGRATION_KEY) !== '1') {
        localStorage.setItem(PURE_LYRICS_MIGRATION_KEY, '1');
        if (cfg.stageMode === 'fluid') return { ...cfg, stageMode: 'lyrics' };
      }
    } catch {
      /* ignore */
    }
    // BIB-33: 纯享歌词默认改为「跃动聚焦」。旧配置仍是旧默认 'cinema' 的，一次性迁移；
    // 迁移后用户主动选回「居中」或其他样式会被保留。
    try {
      if (localStorage.getItem(PURE_KINETIC_MIGRATION_KEY) !== '1') {
        localStorage.setItem(PURE_KINETIC_MIGRATION_KEY, '1');
        if (cfg.lyricLayout === 'cinema') {
          const next = { ...cfg, lyricLayout: 'kinetic' as LyricLayout };
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          } catch {
            /* ignore */
          }
          return next;
        }
      }
    } catch {
      /* ignore */
    }
    // BIB-36: 默认开启「随专辑封面自动变色」，一次性迁移；用户手动关闭后保持关闭。
    try {
      if (localStorage.getItem(FOLLOW_COVER_MIGRATION_KEY) !== '1') {
        localStorage.setItem(FOLLOW_COVER_MIGRATION_KEY, '1');
        if (!cfg.coverAutoColor) {
          const next = { ...cfg, coverAutoColor: true };
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          } catch {
            /* ignore */
          }
          return next;
        }
      }
    } catch {
      /* ignore */
    }
    return cfg;
  } catch {
    return cloneConfig(DEFAULT_UI_CONFIG);
  }
}

export function applyUiConfigToDocument(config: UiConfig): void {
  const root = document.documentElement;
  const [ar, ag, ab] = hexToRgb(config.accentColor);
  const [br, bg, bb] = hexToRgb(config.canvasBg);
  const [sr, sg, sb] = hexToRgb(config.aura2Color);
  const fontOpt = FONT_FAMILY_OPTIONS.find((f) => f.id === config.fontFamily) ?? FONT_FAMILY_OPTIONS[0];

  root.dataset.uiStageMode = config.stageMode;
  root.dataset.uiPlaybar = config.playbarStyle;
  root.dataset.uiWave = config.showPlaybarWave ? 'on' : 'off';
  root.dataset.uiSpin = config.spinCoverDisc ? 'on' : 'off';
  root.dataset.uiFontFamily = config.fontFamily;

  // Structural layout attributes
  root.dataset.navPos = config.navPosition;
  root.dataset.navAlign = config.navAlign;
  root.dataset.playbarPos = config.playbarPosition;
  root.dataset.libraryView = config.libraryView;
  root.dataset.contentWidth = config.contentWidth;
  root.dataset.density = config.density;

  // Freeform colors → 统一配色引擎（主题预设 + 按区域覆盖 + 可选专辑动态层）
  if (!config.coverAutoColor) setAlbumThemeOverlay(null);
  applyUnifiedPalette(readThemeForPalette(), config, config.coverAutoColor ? undefined : null);

  // Background scrim
  root.style.setProperty('--ag-bg-scrim-opacity', (config.bgScrimOpacity / 100).toFixed(2));

  // Continuous material & typography sliders
  root.style.setProperty('--ag-glass-blur', `${config.glassBlur}px`);
  root.style.setProperty('--ag-surface-opacity', (config.surfaceOpacity / 100).toFixed(2));
  root.style.setProperty('--ag-surface-opacity-top', (Math.max(0.15, config.surfaceOpacity / 100 - 0.14)).toFixed(2));
  root.style.setProperty('--ag-radius', `${config.borderRadius}px`);
  root.style.setProperty('--ag-radius-sm', `${Math.max(0, Math.round(config.borderRadius * 0.55))}px`);
  root.style.setProperty('--ag-font-scale', (config.fontScale / 100).toFixed(3));
  root.style.setProperty('--ag-font-pct', `${config.fontScale}%`);
  root.style.setProperty('--ag-glow-opacity', (config.glowIntensity / 100).toFixed(2));
  root.style.setProperty('--ag-grain-opacity', ((config.grainIntensity / 100) * 0.12).toFixed(3));
  root.style.setProperty('--ag-ui-font', fontOpt.stack);

  // 自定义字体：全局界面字体 & 歌词专属字体
  const uiChoice: UiFontChoice = isUiFontChoice(config.uiFont) ? config.uiFont : 'default';
  const lyricChoice: LyricFontChoice = isLyricFontChoice(config.lyricFont) ? config.lyricFont : 'default';
  const uiStack = uiChoice === 'default' ? fontOpt.stack : presetStack(uiChoice) ?? fontOpt.stack;
  let lyricStack: string;
  if (lyricChoice === 'follow-ui') lyricStack = uiStack;
  else if (lyricChoice === 'default') lyricStack = LYRIC_DEFAULT_STACK;
  else lyricStack = presetStack(lyricChoice) ?? LYRIC_DEFAULT_STACK;

  root.style.setProperty('--ag-font-ui', uiStack);
  root.style.setProperty('--ag-font-lyric', lyricStack);
  root.dataset.agUiFont = uiChoice === 'default' ? 'default' : isCustomFontChoice(uiChoice) ? 'custom' : uiChoice;
  root.dataset.agLyricFont =
    lyricChoice === 'default' ? 'default' : lyricChoice === 'follow-ui' ? 'follow-ui' : isCustomFontChoice(lyricChoice) ? 'custom' : lyricChoice;
}

interface UiConfigContextValue {
  config: UiConfig;
  customizerOpen: boolean;
  openCustomizer: () => void;
  closeCustomizer: () => void;
  toggleCustomizer: () => void;
  applyStarter: (id: UiTemplateId) => void;
  updateConfig: (patch: Partial<Omit<UiConfig, 'modules' | 'desktopNavItems' | 'mobileTabItems'>>) => void;
  toggleModule: (id: ModuleId) => void;
  moveModule: (id: ModuleId, direction: -1 | 1) => void;
  isModuleEnabled: (id: ModuleId) => boolean;
  toggleDesktopNav: (id: DesktopNavId) => void;
  moveDesktopNav: (id: DesktopNavId, direction: -1 | 1) => void;
  toggleMobileTab: (id: MobileTabId) => void;
  moveMobileTab: (id: MobileTabId, direction: -1 | 1) => void;
  moveHomeModule: (id: HomeModuleId, direction: -1 | 1) => void;
  toggleHomeModule: (id: HomeModuleId) => void;
  applyFullConfig: (patch: Partial<UiConfig>) => void;
  exportConfigJson: () => string;
  importConfigJson: (raw: string) => { ok: boolean; error?: string };
  resetUiConfig: () => void;
}

const UiConfigContext = createContext<UiConfigContextValue | null>(null);

export function UiConfigProvider({ children }: { children: ReactNode }) {
  const { theme, setThemePreset, updateTheme } = usePersonal();
  const [config, setConfig] = useState<UiConfig>(() => readStoredConfig());
  const [customizerOpen, setCustomizerOpen] = useState(false);

  // 启动时注册 IndexedDB 中保存的自定义字体；若当前选中的自定义字体已被删除则自动回退
  useEffect(() => {
    let alive = true;
    const reconcile = () => {
      if (!alive || !areCustomFontsHydrated()) return;
      const ids = new Set(getCustomFontsSnapshot().map((f) => f.id));
      setConfig((prev) => {
        let next = prev;
        if (isCustomFontChoice(prev.uiFont) && !ids.has(prev.uiFont.slice(CUSTOM_FONT_PREFIX.length))) {
          next = { ...next, uiFont: 'default' };
        }
        if (isCustomFontChoice(prev.lyricFont) && !ids.has(prev.lyricFont.slice(CUSTOM_FONT_PREFIX.length))) {
          next = { ...next, lyricFont: 'follow-ui' };
        }
        return next;
      });
    };
    const unsub = subscribeCustomFonts(reconcile);
    void hydrateAllCustomFonts().then(reconcile);
    return () => {
      alive = false;
      unsub();
    };
  }, []);

  // 注册区域颜色读取器，让 themeStore 重新应用主题时也带上按区域颜色
  useEffect(() => {
    latestConfigForPalette = config;
    registerZoneReader(() => latestConfigForPalette ?? {});
    return () => registerZoneReader(null);
  }, [config]);

  // 任意入口切换主题预设 → 清空按区域手动覆盖，整套软件跟随新主题
  useEffect(() => {
    const onPreset = () => {
      setConfig((prev) => {
        if (ZONE_KEYS.every((k) => !prev[k])) return prev;
        const next = { ...prev };
        for (const k of ZONE_KEYS) next[k] = '';
        return next;
      });
    };
    window.addEventListener(PRESET_EVENT, onPreset);
    return () => window.removeEventListener(PRESET_EVENT, onPreset);
  }, []);

  // Re-apply after themeStore effects so freeform colors/glow/grain always win cleanly
  useEffect(() => {
    latestThemeForPalette = { presetId: theme.presetId, customAccent: theme.customAccent };
    applyUiConfigToDocument(config);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      /* ignore storage quota */
    }
  }, [config, theme]);

  const openCustomizer = useCallback(() => setCustomizerOpen(true), []);
  const closeCustomizer = useCallback(() => setCustomizerOpen(false), []);
  const toggleCustomizer = useCallback(() => setCustomizerOpen((v) => !v), []);

  const applyStarter = useCallback(
    (id: UiTemplateId) => {
      const starter = QUICK_STARTERS.find((s) => s.id === id);
      if (!starter) return;
      // 先切主题（会清空区域覆盖），再写入起点自带的配色
      setThemePreset(starter.themePreset);
      setConfig(cloneConfig(starter.config));
      updateTheme({
        customAccent: starter.config.accentColor,
        glowIntensity: starter.config.glowIntensity,
      });
    },
    [setThemePreset, updateTheme],
  );

  const updateConfig = useCallback(
    (patch: Partial<Omit<UiConfig, 'modules' | 'desktopNavItems' | 'mobileTabItems'>>) => {
      setConfig((prev) => {
        const next = { ...prev, ...patch };
        // 旧的「界面字体」选项与新的 uiFont 保持同步
        if (patch.fontFamily && patch.uiFont === undefined) {
          next.uiFont = legacyFontToUiFont(patch.fontFamily);
        }
        if (patch.uiFont !== undefined && patch.fontFamily === undefined) {
          next.fontFamily = uiFontToLegacyFont(patch.uiFont, prev.fontFamily);
        }
        return next;
      });
      if (patch.accentColor !== undefined) {
        updateTheme({ customAccent: patch.accentColor ? patch.accentColor : null });
      }
      if (typeof patch.glowIntensity === 'number') {
        updateTheme({ glowIntensity: patch.glowIntensity });
      }
    },
    [updateTheme],
  );

  const toggleModule = useCallback((id: ModuleId) => {
    setConfig((prev) => ({
      ...prev,
      modules: prev.modules.map((m) => (m.id === id ? { ...m, enabled: !m.enabled } : m)),
    }));
  }, []);

  const moveModule = useCallback((id: ModuleId, direction: -1 | 1) => {
    setConfig((prev) => {
      const idx = prev.modules.findIndex((m) => m.id === id);
      const target = idx + direction;
      if (idx < 0 || target < 0 || target >= prev.modules.length) return prev;
      const next = prev.modules.map((m) => ({ ...m }));
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return { ...prev, modules: next };
    });
  }, []);

  const isModuleEnabled = useCallback(
    (id: ModuleId) => {
      const found = config.modules.find((m) => m.id === id);
      return found ? found.enabled : true;
    },
    [config.modules],
  );

  const toggleDesktopNav = useCallback((id: DesktopNavId) => {
    setConfig((prev) => {
      const target = prev.desktopNavItems.find((i) => i.id === id);
      if (!target) return prev;
      const enabledCount = prev.desktopNavItems.filter((i) => i.enabled).length;
      if (target.enabled && enabledCount <= 1) return prev;
      return {
        ...prev,
        desktopNavItems: prev.desktopNavItems.map((i) =>
          i.id === id ? { ...i, enabled: !i.enabled } : i,
        ),
      };
    });
  }, []);

  const moveDesktopNav = useCallback((id: DesktopNavId, direction: -1 | 1) => {
    setConfig((prev) => {
      const idx = prev.desktopNavItems.findIndex((i) => i.id === id);
      const target = idx + direction;
      if (idx < 0 || target < 0 || target >= prev.desktopNavItems.length) return prev;
      const next = prev.desktopNavItems.map((i) => ({ ...i }));
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return { ...prev, desktopNavItems: next };
    });
  }, []);

  const toggleMobileTab = useCallback((id: MobileTabId) => {
    setConfig((prev) => {
      const target = prev.mobileTabItems.find((i) => i.id === id);
      if (!target) return prev;
      const enabledCount = prev.mobileTabItems.filter((i) => i.enabled).length;
      if (target.enabled && enabledCount <= 2) return prev;
      if (!target.enabled && enabledCount >= 5) return prev;
      return {
        ...prev,
        mobileTabItems: prev.mobileTabItems.map((i) =>
          i.id === id ? { ...i, enabled: !i.enabled } : i,
        ),
      };
    });
  }, []);

  const moveMobileTab = useCallback((id: MobileTabId, direction: -1 | 1) => {
    setConfig((prev) => {
      const idx = prev.mobileTabItems.findIndex((i) => i.id === id);
      const target = idx + direction;
      if (idx < 0 || target < 0 || target >= prev.mobileTabItems.length) return prev;
      const next = prev.mobileTabItems.map((i) => ({ ...i }));
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return { ...prev, mobileTabItems: next };
    });
  }, []);

  const moveHomeModule = useCallback((id: HomeModuleId, direction: -1 | 1) => {
    setConfig((prev) => {
      const idx = prev.homeOrder.indexOf(id);
      const target = idx + direction;
      if (idx < 0 || target < 0 || target >= prev.homeOrder.length) return prev;
      const next = [...prev.homeOrder];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return { ...prev, homeOrder: next };
    });
  }, []);

  const toggleHomeModule = useCallback((id: HomeModuleId) => {
    setConfig((prev) => {
      const isHidden = prev.homeHidden.includes(id);
      const nextHidden = isHidden
        ? prev.homeHidden.filter((x) => x !== id)
        : [...prev.homeHidden, id];
      return { ...prev, homeHidden: nextHidden };
    });
  }, []);

  const applyFullConfig = useCallback(
    (patch: Partial<UiConfig>) => {
      const merged = sanitizeUiConfig({ ...config, ...patch });
      setConfig(merged);
      updateTheme({
        customAccent: merged.accentColor || null,
        glowIntensity: merged.glowIntensity,
      });
    },
    [config, updateTheme],
  );

  const exportConfigJson = useCallback(() => {
    const payload = {
      schema: 'afterglow.uiConfig.v3',
      uiConfig: config,
      theme: {
        presetId: theme.presetId,
        customAccent: theme.customAccent,
        bgBlur: theme.bgBlur,
      },
    };
    return JSON.stringify(payload, null, 2);
  }, [config, theme]);

  const importConfigJson = useCallback(
    (raw: string): { ok: boolean; error?: string } => {
      const trimmed = raw.trim();
      if (!trimmed) return { ok: false, error: '请先粘贴配置 JSON' };
      try {
        const parsed = JSON.parse(trimmed) as {
          uiConfig?: unknown;
          theme?: { presetId?: string; customAccent?: string | null; bgBlur?: number };
        };
        const uiRaw = parsed && typeof parsed === 'object' && 'uiConfig' in parsed ? parsed.uiConfig : parsed;
        if (!uiRaw || typeof uiRaw !== 'object') {
          return { ok: false, error: '配置格式无效，缺少界面参数' };
        }
        if (
          !('playbarStyle' in (uiRaw as object)) &&
          !('modules' in (uiRaw as object)) &&
          !('glassBlur' in (uiRaw as object)) &&
          !('accentColor' in (uiRaw as object)) &&
          !('navPosition' in (uiRaw as object)) &&
          !('libraryView' in (uiRaw as object))
        ) {
          return { ok: false, error: '未识别到有效的 Afterglow 界面配置字段' };
        }
        const nextConfig = migrateLegacyColors(uiRaw, sanitizeUiConfig(uiRaw));
        const importedTheme = parsed && typeof parsed === 'object' ? parsed.theme : undefined;
        if (importedTheme && typeof importedTheme.presetId === 'string' && THEME_PRESET_IDS.has(importedTheme.presetId)) {
          // Apply the saved theme preset first so 「随主题自动」 zones resolve to the exported look.
          setThemePreset(importedTheme.presetId as ThemePresetId);
        }
        setConfig(nextConfig);
        updateTheme({
          customAccent:
            importedTheme && typeof importedTheme.customAccent === 'string' && importedTheme.customAccent
              ? importedTheme.customAccent
              : importedTheme && importedTheme.presetId
                ? null
                : nextConfig.accentColor || null,
          glowIntensity: nextConfig.glowIntensity,
          ...(importedTheme && typeof importedTheme.bgBlur === 'number' ? { bgBlur: importedTheme.bgBlur } : {}),
        });
        return { ok: true };
      } catch {
        return { ok: false, error: 'JSON 解析失败，请检查配置码是否完整' };
      }
    },
    [updateTheme],
  );

  const resetUiConfig = useCallback(() => {
    setConfig(cloneConfig(DEFAULT_UI_CONFIG));
    setThemePreset('afterglow');
    updateTheme({
      customAccent: null,
      bgImage: null,
      bgBlur: 14,
      glowIntensity: 72,
      grainOpacity: 3,
    });
  }, [setThemePreset, updateTheme]);

  const value = useMemo<UiConfigContextValue>(
    () => ({
      config,
      customizerOpen,
      openCustomizer,
      closeCustomizer,
      toggleCustomizer,
      applyStarter,
      updateConfig,
      toggleModule,
      moveModule,
      isModuleEnabled,
      toggleDesktopNav,
      moveDesktopNav,
      toggleMobileTab,
      moveMobileTab,
      moveHomeModule,
      toggleHomeModule,
      applyFullConfig,
      exportConfigJson,
      importConfigJson,
      resetUiConfig,
    }),
    [
      config,
      customizerOpen,
      openCustomizer,
      closeCustomizer,
      toggleCustomizer,
      applyStarter,
      updateConfig,
      toggleModule,
      moveModule,
      isModuleEnabled,
      toggleDesktopNav,
      moveDesktopNav,
      toggleMobileTab,
      moveMobileTab,
      moveHomeModule,
      toggleHomeModule,
      applyFullConfig,
      exportConfigJson,
      importConfigJson,
      resetUiConfig,
    ],
  );

  return <UiConfigContext.Provider value={value}>{children}</UiConfigContext.Provider>;
}

export function useUiConfig(): UiConfigContextValue {
  const ctx = useContext(UiConfigContext);
  if (!ctx) throw new Error('UiConfigProvider 缺失');
  return ctx;
}
