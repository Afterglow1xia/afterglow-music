/**
 * Afterglow 统一配色引擎（BIB-27）
 * 主题预设 + 按区域自定义颜色 → 解析为完整调色板 → 写入 <html> 的 --ag-* 变量。
 * themeStore 与 uiConfigStore 都只调用这里的 applyUnifiedPalette，保证单一事实来源。
 */

export type ThemePresetId =
  | 'afterglow'
  | 'midnight'
  | 'dawn'
  | 'cyan-mist'
  | 'synthwave'
  | 'daylight'
  | 'sakura';

export type ColorMode = 'light' | 'dark';

export interface ThemePreset {
  id: ThemePresetId;
  name: string;
  en: string;
  mode: ColorMode;
  bg: string;
  bgMid: string;
  bgHorizon: string;
  cardBg: string;
  navBg: string;
  playbarBg: string;
  accent: string;
  rose: string;
  indigo: string;
  lyricColor: string;
  swatch: [string, string, string];
}

export const THEME_PRESETS: readonly ThemePreset[] = [
  {
    id: 'daylight',
    name: '经典白',
    en: 'Classic White',
    mode: 'light',
    bg: '#f6f7f9',
    bgMid: '#f6f7f9',
    bgHorizon: '#f6f7f9',
    cardBg: '#ffffff',
    navBg: '#ffffff',
    playbarBg: '#ffffff',
    accent: '#e63946',
    rose: '#2f80ed',
    indigo: '#c9d6ea',
    lyricColor: '#e63946',
    swatch: ['#f6f7f9', '#e63946', '#2f80ed'],
  },
  {
    id: 'afterglow',
    name: '暗夜黑',
    en: 'Night Black',
    mode: 'dark',
    bg: '#111215',
    bgMid: '#111215',
    bgHorizon: '#111215',
    cardBg: '#1b1c21',
    navBg: '#16171b',
    playbarBg: '#1b1c21',
    accent: '#e63946',
    rose: '#ff6b6b',
    indigo: '#3a3d47',
    lyricColor: '#ff6b72',
    swatch: ['#111215', '#e63946', '#f2f3f5'],
  },
  {
    id: 'midnight',
    name: '酷狗蓝',
    en: 'Kugou Blue',
    mode: 'light',
    bg: '#f3f7fc',
    bgMid: '#f3f7fc',
    bgHorizon: '#f3f7fc',
    cardBg: '#ffffff',
    navBg: '#ffffff',
    playbarBg: '#ffffff',
    accent: '#2b7cff',
    rose: '#5aa2ff',
    indigo: '#c7dbf7',
    lyricColor: '#2b7cff',
    swatch: ['#f3f7fc', '#2b7cff', '#9cc3ff'],
  },
  {
    id: 'cyan-mist',
    name: '冰川青',
    en: 'Glacier Teal',
    mode: 'light',
    bg: '#eef7f7',
    bgMid: '#eef7f7',
    bgHorizon: '#eef7f7',
    cardBg: '#ffffff',
    navBg: '#ffffff',
    playbarBg: '#ffffff',
    accent: '#0d9488',
    rose: '#14b8a6',
    indigo: '#bfe3df',
    lyricColor: '#0f766e',
    swatch: ['#eef7f7', '#0d9488', '#5eead4'],
  },
  {
    id: 'dawn',
    name: '暖阳米',
    en: 'Warm Ivory',
    mode: 'light',
    bg: '#faf6f1',
    bgMid: '#faf6f1',
    bgHorizon: '#faf6f1',
    cardBg: '#ffffff',
    navBg: '#ffffff',
    playbarBg: '#ffffff',
    accent: '#e06d44',
    rose: '#f0a35e',
    indigo: '#ecd9c8',
    lyricColor: '#d6553a',
    swatch: ['#faf6f1', '#e06d44', '#f0a35e'],
  },
  {
    id: 'sakura',
    name: '樱花粉',
    en: 'Sakura Pink',
    mode: 'light',
    bg: '#fdf4f7',
    bgMid: '#fdf4f7',
    bgHorizon: '#fdf4f7',
    cardBg: '#ffffff',
    navBg: '#ffffff',
    playbarBg: '#ffffff',
    accent: '#e04f82',
    rose: '#f472b6',
    indigo: '#f6d3e0',
    lyricColor: '#d6336c',
    swatch: ['#fdf4f7', '#e04f82', '#f9a8d4'],
  },
  {
    id: 'synthwave',
    name: '深紫夜',
    en: 'Deep Violet',
    mode: 'dark',
    bg: '#181226',
    bgMid: '#181226',
    bgHorizon: '#181226',
    cardBg: '#221a33',
    navBg: '#1c1529',
    playbarBg: '#221a33',
    accent: '#a855f7',
    rose: '#c084fc',
    indigo: '#3b2d57',
    lyricColor: '#c99bff',
    swatch: ['#181226', '#a855f7', '#e9d5ff'],
  },
];

export const THEME_PRESET_IDS: ReadonlySet<string> = new Set(THEME_PRESETS.map((p) => p.id));

export function getPreset(id: string | null | undefined): ThemePreset {
  return THEME_PRESETS.find((p) => p.id === id) ?? THEME_PRESETS[0];
}

/** 按区域自定义的颜色字段；'' 表示「随主题自动」 */
export interface ZoneColors {
  canvasBg: string;
  cardBg: string;
  navBg: string;
  playbarBg: string;
  accentColor: string;
  aura2Color: string;
  textColor: string;
  lyricColor: string;
}

export type ZoneKey = keyof ZoneColors;

export const ZONE_KEYS: readonly ZoneKey[] = [
  'canvasBg',
  'cardBg',
  'navBg',
  'playbarBg',
  'accentColor',
  'aura2Color',
  'textColor',
  'lyricColor',
];

export const EMPTY_ZONES: ZoneColors = {
  canvasBg: '',
  cardBg: '',
  navBg: '',
  playbarBg: '',
  accentColor: '',
  aura2Color: '',
  textColor: '',
  lyricColor: '',
};

export function isHexColor(v: unknown): v is string {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim());
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return [245, 162, 99];
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [((h * 60) % 360 + 360) % 360, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(1, s));
  const ll = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * ll - 1)) * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = ll - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

/**
 * v0.5.11 r5 follow-up · 自动强调色钳制：
 * - 浅色主题：饱和度 ≤ 45%，明度 55%–62%
 * - 深色主题：饱和度 ≤ 55%，明度 72%
 * - 保留色相；灰度/中性色（几乎无彩度）保持不变
 * - 只应用于自动/专辑提取的强调色；手动自定义 RGB 与手动区域强调色不经过此函数
 */
export function clampAutomaticAccent(hex: string, light: boolean): string {
  if (!isHexColor(hex)) return hex;
  const normalized = hex.toLowerCase();
  const [r, g, b] = hexToRgb(normalized);
  const [h, s, l] = rgbToHsl(r, g, b);
  // 灰度 / 接近中性的颜色保留原样，不强行染色或改变明度
  if (s < 0.04 || Math.max(r, g, b) - Math.min(r, g, b) <= 8) return normalized;
  if (light) {
    return hslToHex(h, Math.min(s, 0.45), Math.max(0.55, Math.min(0.62, l)));
  }
  return hslToHex(h, Math.min(s, 0.55), 0.72);
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** 线性混合：t=0 → a，t=1 → b */
export function mix(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  return rgbToHex(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t);
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function isLightHex(hex: string): boolean {
  return relativeLuminance(hex) > 0.36;
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

const DARK_INK = '#1b1f2a';
const LIGHT_INK = '#fff8f0';

/** 在给定底色上可读的文字色（略带底色色相，避免死黑/死白） */
export function inkFor(bg: string): { ink: string; ink2: string; ink3: string; light: boolean } {
  const light = isLightHex(bg);
  if (light) {
    const ink = mix(DARK_INK, bg, 0.08);
    return { ink, ink2: rgba(ink, 0.68), ink3: rgba(ink, 0.46), light: true };
  }
  const ink = mix(LIGHT_INK, bg, 0.04);
  return { ink, ink2: rgba(ink, 0.66), ink3: rgba(ink, 0.42), light: false };
}

/** 让强调色在底色上作为文字时仍然清晰：浅底压暗，深底提亮 */
export function accentForText(accent: string, bg: string): string {
  let c = accent;
  const light = isLightHex(bg);
  for (let i = 0; i < 8 && contrastRatio(c, bg) < 3.2; i++) {
    c = light ? mix(c, '#000000', 0.16) : mix(c, '#ffffff', 0.16);
  }
  return c;
}


/** 动态专辑配色层（BIB-36 · 一曲一境整机随专辑封面变色） */
export interface AlbumThemePalette {
  /** 主极光球体色（L: 38%-46%, S: 62%-74%） */
  primary: string;
  /** 冷暖对冲副极光球体色（L: 34%-42%, S: 58%-68%） */
  secondary: string;
  /** 核心呼吸微光（歌词背后） */
  coreOrb: string;
  /** 柔亮高光（扫光前沿、05/06 索引与发丝线） */
  glow: string;
  /** 底部双层地平线声波 3 色渐变 */
  horizonA: string;
  horizonB: string;
  horizonC: string;
  /** 浅色整机 UI 强调色（WCAG 可读） */
  accentLight: string;
  /** 深色整机 / 纯享 HUD 强调色 */
  accentDark: string;
  source: 'cover' | 'hash' | 'default';
}

export const DEFAULT_ALBUM_PALETTE: AlbumThemePalette = {
  primary: '#c86d42',
  secondary: '#2a4d7a',
  coreOrb: '#b84a62',
  glow: '#ffd8b4',
  horizonA: '#f5a263',
  horizonB: '#e87a90',
  horizonC: '#7cc4e8',
  accentLight: '#d85c38',
  accentDark: '#f28a5b',
  source: 'default',
};

export const ALBUM_PALETTE_EVENT = 'afterglow:album-palette-changed';

let activeAlbumOverlay: AlbumThemePalette | null = null;

export function setAlbumThemeOverlay(palette: AlbumThemePalette | null): void {
  activeAlbumOverlay = palette;
}

export function getAlbumThemeOverlay(): AlbumThemePalette | null {
  return activeAlbumOverlay;
}

export interface ResolvedPalette {
  preset: ThemePreset;
  canvasBg: string;
  bgMid: string;
  bgHorizon: string;
  cardBg: string;
  navBg: string;
  playbarBg: string;
  accent: string;
  aura2: string;
  lyric: string;
  text: string;
  mode: ColorMode;
}

export interface ThemeLike {
  presetId: string;
  customAccent?: string | null;
}

export function resolvePalette(theme: ThemeLike, zones: Partial<ZoneColors>): ResolvedPalette {
  const preset = getPreset(theme.presetId);
  const pick = (v: string | undefined, fallback: string) => (isHexColor(v) ? v.toLowerCase() : fallback);

  const canvasBg = pick(zones.canvasBg, preset.bg);
  const canvasCustom = canvasBg !== preset.bg;
  const canvasLight = isLightHex(canvasBg);

  // 卡片 / 导航 / 播放栏：未单独指定时，若用户改了全局背景，则由背景推导；否则用主题预设
  const derive = (toward: string, amount: number) => mix(canvasBg, toward, amount);
  const autoSurface = (presetValue: string) => {
    if (!canvasCustom) return presetValue;
    return canvasLight ? derive('#ffffff', 0.62) : derive('#ffffff', 0.07);
  };
  const cardBg = pick(zones.cardBg, autoSurface(preset.cardBg));
  const navBg = pick(zones.navBg, canvasCustom ? (canvasLight ? derive('#ffffff', 0.7) : derive('#ffffff', 0.05)) : preset.navBg);
  const playbarBg = pick(zones.playbarBg, canvasCustom ? (canvasLight ? derive('#ffffff', 0.78) : derive('#ffffff', 0.09)) : preset.playbarBg);

  const manualAccent = isHexColor(zones.accentColor) || isHexColor(theme.customAccent);
  const rawAccent = pick(
    zones.accentColor,
    isHexColor(theme.customAccent) ? theme.customAccent!.toLowerCase() : preset.accent,
  );
  // 自动（预设 / 专辑提取）强调色统一在最终生效处钳制；手动主色原样保留
  const accent = manualAccent ? rawAccent : clampAutomaticAccent(rawAccent, canvasLight);
  const aura2 = pick(zones.aura2Color, preset.rose);
  const lyricBase = pick(zones.lyricColor, accent === preset.accent ? preset.lyricColor : accent);
  const text = pick(zones.textColor, '');

  const bgMid = canvasCustom ? (canvasLight ? derive('#000000', 0.025) : derive('#ffffff', 0.035)) : preset.bgMid;
  const bgHorizon = canvasCustom ? (canvasLight ? derive('#000000', 0.055) : derive('#ffffff', 0.07)) : preset.bgHorizon;

  return {
    preset,
    canvasBg,
    bgMid,
    bgHorizon,
    cardBg,
    navBg,
    playbarBg,
    accent,
    aura2,
    lyric: lyricBase,
    text,
    mode: canvasLight ? 'light' : 'dark',
  };
}

function setZoneInk(root: HTMLElement, prefix: string, bg: string, textOverride: string) {
  const auto = inkFor(bg);
  let ink = auto.ink;
  let ink2 = auto.ink2;
  let ink3 = auto.ink3;
  if (textOverride && contrastRatio(textOverride, bg) >= 2.6) {
    ink = textOverride;
    ink2 = rgba(textOverride, 0.7);
    ink3 = rgba(textOverride, 0.48);
  }
  root.style.setProperty(`--ag-${prefix}-ink`, ink);
  root.style.setProperty(`--ag-${prefix}-ink-2`, ink2);
  root.style.setProperty(`--ag-${prefix}-ink-3`, ink3);
  root.style.setProperty(`--ag-${prefix}-line`, auto.light ? 'rgba(20, 28, 40, 0.10)' : 'rgba(255, 255, 255, 0.12)');
  root.style.setProperty(`--ag-${prefix}-soft`, auto.light ? 'rgba(20, 28, 40, 0.05)' : 'rgba(255, 255, 255, 0.06)');
  return auto.light ? 'light' : 'dark';
}

export function applyUnifiedPalette(
  theme: ThemeLike,
  zones: Partial<ZoneColors>,
  albumOverlay?: AlbumThemePalette | null,
): ResolvedPalette {
  const p = resolvePalette(theme, zones);
  const requestedOverlay = albumOverlay !== undefined ? albumOverlay : activeAlbumOverlay;
  // 未选中曲目时不使用固定的橙色色板，整机跟随当前主题。
  const overlay: AlbumThemePalette | null = requestedOverlay?.source === 'default' ? null : requestedOverlay;
  const root = document.documentElement;
  const s = root.style;
  const light = p.mode === 'light';

  // BIB-43：用户手动指定的主色（自定义 RGB / 区域主色）优先于「随专辑封面变色」，直到用户重置。
  const manualAccent = isHexColor(zones.accentColor) || isHexColor(theme.customAccent);
  const accentOverlay = manualAccent ? null : overlay;
  const rawEffectiveAccent = accentOverlay ? (light ? accentOverlay.accentLight : accentOverlay.accentDark) : p.accent;
  const effectiveAccent = manualAccent ? rawEffectiveAccent : clampAutomaticAccent(rawEffectiveAccent, light);
  const effectiveAura2 = accentOverlay
    ? (light ? mix(accentOverlay.secondary, '#ffffff', 0.16) : accentOverlay.horizonB)
    : manualAccent && overlay && !isHexColor(zones.aura2Color)
      ? mix(p.accent, light ? '#ffffff' : '#000000', 0.18)
      : p.aura2;
  const effectiveLyric = accentOverlay ? effectiveAccent : manualAccent && overlay && !isHexColor(zones.lyricColor) ? p.accent : p.lyric;

  const [ar, ag, ab] = hexToRgb(effectiveAccent);
  const [br, bgc, bb] = hexToRgb(p.canvasBg);
  const [sr, sg, sb] = hexToRgb(effectiveAura2);
  const [cr, cg, cb] = hexToRgb(p.cardBg);

  // Pure Mode & Whole-App Album Palette CSS vars
  const albumVis: AlbumThemePalette = overlay ?? {
    primary: p.accent,
    secondary: p.aura2,
    coreOrb: mix(p.accent, p.aura2, 0.5),
    glow: mix(p.accent, '#ffffff', 0.65),
    horizonA: p.accent,
    horizonB: p.aura2,
    horizonC: mix(p.aura2, '#ffffff', 0.25),
    accentLight: effectiveAccent,
    accentDark: effectiveAccent,
    source: 'default',
  };
  const [pr1, pg1, pb1] = hexToRgb(albumVis.primary);
  const [pr2, pg2, pb2] = hexToRgb(albumVis.secondary);
  const [glr, glg, glb] = hexToRgb(albumVis.glow);
  const [har, hag, hab] = hexToRgb(albumVis.horizonA);
  const [hbr, hbg, hbb] = hexToRgb(albumVis.horizonB);
  const [hcr, hcg, hcb] = hexToRgb(albumVis.horizonC);

  // Compute primary hue for cool-hue aurora luminance compensation (H ∈ [180°, 280°])
  const _rn = pr1 / 255, _gn = pg1 / 255, _bn = pb1 / 255;
  const _mx = Math.max(_rn, _gn, _bn), _mn = Math.min(_rn, _gn, _bn), _d = _mx - _mn;
  let _ph = 0;
  if (_d > 0.001) {
    if (_mx === _rn) _ph = (((_gn - _bn) / _d) + (_gn < _bn ? 6 : 0)) * 60;
    else if (_mx === _gn) _ph = (((_bn - _rn) / _d) + 2) * 60;
    else _ph = (((_rn - _gn) / _d) + 4) * 60;
  }
  const _isCoolAlbum = _ph >= 180 && _ph <= 280;
  root.dataset.agAlbumTone = overlay ? (_isCoolAlbum ? 'cool' : 'warm') : 'none';

  s.setProperty('--ag-album-primary', albumVis.primary);
  s.setProperty('--ag-album-primary-rgb', `${pr1}, ${pg1}, ${pb1}`);
  s.setProperty('--ag-album-orb1-opacity', _isCoolAlbum ? '0.52' : '0.48');
  s.setProperty('--ag-album-secondary', albumVis.secondary);
  s.setProperty('--ag-album-secondary-rgb', `${pr2}, ${pg2}, ${pb2}`);
  s.setProperty('--ag-album-core', albumVis.coreOrb);
  s.setProperty('--ag-album-glow', albumVis.glow);
  s.setProperty('--ag-album-glow-rgb', `${glr}, ${glg}, ${glb}`);
  s.setProperty('--ag-album-horizon-a', albumVis.horizonA);
  s.setProperty('--ag-album-horizon-a-rgb', `${har}, ${hag}, ${hab}`);
  s.setProperty('--ag-album-horizon-b', albumVis.horizonB);
  s.setProperty('--ag-album-horizon-b-rgb', `${hbr}, ${hbg}, ${hbb}`);
  s.setProperty('--ag-album-horizon-c', albumVis.horizonC);
  s.setProperty('--ag-album-horizon-c-rgb', `${hcr}, ${hcg}, ${hcb}`);
  s.setProperty('--ag-album-hud-accent', albumVis.accentDark);
  const [hudR, hudG, hudB] = hexToRgb(albumVis.accentDark);
  s.setProperty('--ag-album-hud-accent-rgb', `${hudR}, ${hudG}, ${hudB}`);

  s.setProperty('--ag-bg', p.canvasBg);
  s.setProperty('--bg', p.canvasBg);
  s.setProperty('--ag-bg-mid', p.bgMid);
  s.setProperty('--ag-bg-horizon', p.bgHorizon);
  s.setProperty('--ag-canvas-rgb', `${br}, ${bgc}, ${bb}`);

  s.setProperty('--ag-card-bg', p.cardBg);
  s.setProperty('--ag-card-rgb', `${cr}, ${cg}, ${cb}`);
  s.setProperty('--ag-nav-bg', p.navBg);
  s.setProperty('--ag-playbar-bg', p.playbarBg);

  s.setProperty('--ag-amber', effectiveAccent);
  s.setProperty('--ag-accent', effectiveAccent);
  s.setProperty('--accent', effectiveAccent);
  s.setProperty('--aura', effectiveAccent);
  s.setProperty('--gold', effectiveAccent);
  s.setProperty('--ag-accent-rgb', `${ar}, ${ag}, ${ab}`);
  s.setProperty('--accent-rgb', `${ar}, ${ag}, ${ab}`);
  s.setProperty('--aura-soft', rgba(effectiveAccent, 0.34));
  s.setProperty('--ag-line-warm', rgba(effectiveAccent, light ? 0.42 : 0.32));
  s.setProperty('--ag-aura-1', albumVis.primary);
  s.setProperty('--ag-aura-2', albumVis.secondary);
  s.setProperty('--ag-aura-3', albumVis.coreOrb);
  s.setProperty('--ag-accent-soft', rgba(effectiveAccent, light ? 0.12 : 0.16));
  s.setProperty('--ag-accent-soft-2', rgba(effectiveAccent, light ? 0.2 : 0.26));

  s.setProperty('--ag-rose', effectiveAura2);
  s.setProperty('--aura-glow', effectiveAura2);
  s.setProperty('--ag-aura2-rgb', `${sr}, ${sg}, ${sb}`);

  // Subtle whole-app atmospheric wash & PlayBar tint when album sync is ON
  if (overlay) {
    s.setProperty(
      '--ag-ambient-wash',
      light
        ? `radial-gradient(ellipse 120% 46% at 50% -6%, rgba(${ar}, ${ag}, ${ab}, 0.17) 0%, rgba(${ar}, ${ag}, ${ab}, 0.07) 48%, transparent 100%), radial-gradient(ellipse 70% 40% at 8% 0%, rgba(${sr}, ${sg}, ${sb}, 0.07) 0%, transparent 100%)`
        : `radial-gradient(ellipse 120% 58% at 50% -8%, rgba(${ar}, ${ag}, ${ab}, 0.26) 0%, rgba(${pr2}, ${pg2}, ${pb2}, 0.14) 52%, transparent 100%), radial-gradient(ellipse 64% 46% at 6% 0%, rgba(${sr}, ${sg}, ${sb}, 0.12) 0%, transparent 100%)`,
    );
    s.setProperty('--ag-playbar-tint', rgba(effectiveAccent, light ? 0.065 : 0.14));
    s.setProperty('--ag-playbar-border-tint', rgba(effectiveAccent, light ? 0.24 : 0.30));
    root.dataset.agAlbumSync = 'on';
  } else {
    s.setProperty('--ag-ambient-wash', 'none');
    s.setProperty('--ag-playbar-tint', 'transparent');
    s.setProperty('--ag-playbar-border-tint', light ? 'rgba(20, 28, 40, 0.10)' : 'rgba(255, 255, 255, 0.12)');
    root.dataset.agAlbumSync = 'off';
  }

  // 全局文字
  const base = inkFor(p.canvasBg);
  const ink = p.text && contrastRatio(p.text, p.canvasBg) >= 2.2 ? p.text : base.ink;
  const ink2 = p.text && ink === p.text ? rgba(p.text, 0.7) : base.ink2;
  const ink3 = p.text && ink === p.text ? rgba(p.text, 0.48) : base.ink3;
  s.setProperty('--ag-ink', ink);
  s.setProperty('--ag-ink-2', ink2);
  s.setProperty('--ag-ink-3', ink3);
  s.setProperty('--text', ink);
  s.setProperty('--muted', ink2);
  s.setProperty('--ag-muted', ink2);
  s.setProperty('--ag-accent-ink', accentForText(effectiveAccent, p.canvasBg));
  s.setProperty('--ag-lyric-active', accentForText(effectiveLyric, p.canvasBg));
  s.setProperty('--ag-lyric-idle', ink2);
  s.setProperty('--ag-on-accent', isLightHex(effectiveAccent) ? '#1a1420' : '#ffffff');
  // Dedicated high-contrast colors for the dark-mode Discover primary button.
  let primaryBg = effectiveAccent;
  const useDarkPrimaryInk = contrastRatio(effectiveAccent, '#0b1220') >= contrastRatio(effectiveAccent, '#ffffff');
  const primaryInk = useDarkPrimaryInk ? '#0b1220' : '#ffffff';
  for (let i = 0; i < 20 && contrastRatio(primaryBg, primaryInk) < 4.5; i++) {
    primaryBg = mix(primaryBg, useDarkPrimaryInk ? '#ffffff' : '#000000', 0.1);
  }
  s.setProperty('--ag-dark-primary-bg', primaryBg);
  s.setProperty('--ag-dark-primary-ink', primaryInk);

  if (light) {
    s.setProperty('--ag-line', 'rgba(22, 30, 46, 0.10)');
    s.setProperty('--line', 'rgba(22, 30, 46, 0.10)');
    s.setProperty('--ag-glass', rgba(p.cardBg, 0.72));
    s.setProperty('--ag-glass-strong', rgba(p.cardBg, 0.9));
    s.setProperty('--ag-glass-highlight', 'rgba(255, 255, 255, 0.85)');
    s.setProperty('--ag-input-bg', 'rgba(255, 255, 255, 0.72)');
    s.setProperty('--ag-shadow', '0 18px 44px -18px rgba(30, 41, 59, 0.22)');
    s.setProperty('--ag-soft-fill', 'rgba(22, 30, 46, 0.045)');
    s.setProperty('--ag-soft-fill-2', 'rgba(22, 30, 46, 0.075)');
    s.setProperty('--glass-bg', rgba(p.cardBg, 0.86));
    s.setProperty('--glass-strong', rgba(p.cardBg, 0.92));
    s.setProperty('--glass-line', 'rgba(22, 30, 46, 0.10)');
    s.setProperty('--surface', 'rgba(255, 255, 255, 0.6)');
    s.setProperty('--surface-2', 'rgba(255, 255, 255, 0.8)');
  } else {
    s.setProperty('--ag-line', 'rgba(255, 255, 255, 0.10)');
    s.setProperty('--line', 'rgba(255, 255, 255, 0.10)');
    s.setProperty('--ag-glass', 'rgba(255, 255, 255, 0.045)');
    s.setProperty('--ag-glass-strong', rgba(p.cardBg, 0.72));
    s.setProperty('--ag-glass-highlight', 'rgba(255, 255, 255, 0.16)');
    s.setProperty('--ag-input-bg', 'rgba(255, 255, 255, 0.05)');
    s.setProperty('--ag-shadow', '0 24px 60px rgba(0, 0, 0, 0.34)');
    s.setProperty('--ag-soft-fill', 'rgba(255, 255, 255, 0.045)');
    s.setProperty('--ag-soft-fill-2', 'rgba(255, 255, 255, 0.08)');
    s.setProperty('--glass-bg', rgba(p.cardBg, 0.66));
    s.setProperty('--glass-strong', rgba(p.cardBg, 0.86));
    s.setProperty('--glass-line', 'rgba(255, 255, 255, 0.12)');
    s.setProperty('--surface', 'rgba(255, 255, 255, 0.045)');
    s.setProperty('--surface-2', 'rgba(255, 255, 255, 0.075)');
  }
  s.setProperty(
    '--glass-btn',
    `linear-gradient(135deg, ${rgba(effectiveAccent, 0.94)}, ${rgba(effectiveAura2, 0.9)})`,
  );
  s.setProperty('--glass-cyan', rgba(effectiveAccent, 0.12));

  const cardMode = setZoneInk(root, 'card', p.cardBg, p.text);
  const navMode = setZoneInk(root, 'nav', p.navBg, p.text);
  const playbarMode = setZoneInk(root, 'playbar', p.playbarBg, p.text);
  s.setProperty('--ag-nav-accent', accentForText(effectiveAccent, p.navBg));
  s.setProperty('--ag-playbar-accent', accentForText(effectiveAccent, p.playbarBg));
  s.setProperty('--ag-card-accent', accentForText(effectiveAccent, p.cardBg));

  const [nr, ng, nb] = hexToRgb(p.navBg);
  const [pr, pg, pb] = hexToRgb(p.playbarBg);
  s.setProperty('--ag-nav-rgb', `${nr}, ${ng}, ${nb}`);
  s.setProperty('--ag-playbar-rgb', `${pr}, ${pg}, ${pb}`);
  s.setProperty('--ag-card-surface', rgba(p.cardBg, isLightHex(p.cardBg) ? 0.82 : 0.62));
  s.setProperty('--ag-card-surface-strong', rgba(p.cardBg, isLightHex(p.cardBg) ? 0.96 : 0.92));
  s.setProperty('--ag-nav-surface', rgba(p.navBg, isLightHex(p.navBg) ? 0.86 : 0.78));
  s.setProperty('--ag-playbar-surface', rgba(p.playbarBg, isLightHex(p.playbarBg) ? 0.9 : 0.8));
  s.setProperty('--ag-canvas-surface', rgba(p.canvasBg, 0.92));

  root.dataset.agColorMode = p.mode;
  root.dataset.agCardMode = cardMode;
  root.dataset.agNavMode = navMode;
  root.dataset.agPlaybarMode = playbarMode;
  root.dataset.agTheme = p.preset.id;
  root.style.colorScheme = p.mode;

  try {
    window.dispatchEvent(new CustomEvent(ALBUM_PALETTE_EVENT, { detail: albumVis }));
  } catch {
    /* ignore */
  }
  return p;
}

/* ---------- 主题预设切换广播：任何入口切换预设，都清空按区域的手动覆盖 ---------- */
export const PRESET_EVENT = 'afterglow:theme-preset-applied';

export function broadcastPresetApplied(id: string): void {
  try {
    window.dispatchEvent(new CustomEvent(PRESET_EVENT, { detail: id }));
  } catch {
    /* ignore */
  }
}
