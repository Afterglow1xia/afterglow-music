/**
 * 「封面炼金术」Cover Alchemy（BIB-29）
 * 从当前曲目封面提取和谐主色（离屏 24×24 canvas），按 4 种「调色人格」映射到 8 个区域颜色。
 * 无外部封面 / CORS 污染时，用歌名+歌手哈希生成确定性回退色板。
 */

import { resolveCover } from '../covers/resolve';
import { hexToRgb, isLightHex, mix, rgbToHex, accentForText, contrastRatio, clampAutomaticAccent, DEFAULT_ALBUM_PALETTE, type AlbumThemePalette } from './colorEngine';

export type AlchemyPersonality = 'darkroom' | 'morandi' | 'cyber' | 'paper';

export const ALCHEMY_PERSONALITIES: readonly { id: AlchemyPersonality; label: string; desc: string }[] = [
  { id: 'darkroom', label: '深色', desc: '深色底 + 封面主色' },
  { id: 'morandi', label: '柔和', desc: '低饱和、柔和的配色' },
  { id: 'cyber', label: '鲜明', desc: '深色底 + 高饱和亮色' },
  { id: 'paper', label: '浅色', desc: '浅色底 + 深色主色' },
];

export function isAlchemyPersonality(v: unknown): v is AlchemyPersonality {
  return v === 'darkroom' || v === 'morandi' || v === 'cyber' || v === 'paper';
}

export interface AlchemyZones {
  canvasBg: string;
  cardBg: string;
  navBg: string;
  playbarBg: string;
  accentColor: string;
  aura2Color: string;
  textColor: string;
  lyricColor: string;
}

export interface CoverSwatches {
  /** 主色相 0..360 */
  hue: number;
  /** 副色相 */
  hue2: number;
  /** 主色饱和度 0..1 */
  sat: number;
  source: 'cover' | 'hash';
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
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
  return [h * 60, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const hh = ((h % 360) + 360) % 360;
  const ss = clamp(s, 0, 1);
  const ll = clamp(l, 0, 1);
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

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 歌名/歌手哈希 → 确定性色板（偏向余晖暖色附近，也覆盖冷色） */
export function hashSwatches(title: string, artist: string, id = ''): CoverSwatches {
  const h = hashString(`${id}::${title}::${artist}`);
  // Curated rich mood anchors (sunset amber, glacier blue, emerald twilight, rose dusk, violet horizon, teal aurora)
  const moodAnchors = [16, 206, 162, 340, 258, 186, 32, 224];
  const baseHue = moodAnchors[h % moodAnchors.length];
  const jitter = ((h >>> 5) % 24) - 12;
  const hue = (baseHue + jitter + 360) % 360;
  const hue2 = (hue + 148 + ((h >>> 11) % 36)) % 360;
  const sat = 0.56 + ((h >>> 17) % 24) / 100;
  return { hue, hue2, sat, source: 'hash' };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    if (!url.startsWith('blob:') && !url.startsWith('data:') && !url.startsWith('/')) {
      image.crossOrigin = 'anonymous';
    }
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('cover'));
    image.src = url;
  });
}

/** 24×24 采样 + 12 色相桶加权投票，取主色相与最远的次色相 */
export async function extractCoverSwatches(url: string, fallback: boolean, title: string, artist: string): Promise<CoverSwatches> {
  if (fallback || !url) return hashSwatches(title, artist);
  try {
    const image = await loadImage(url);
    const canvas = document.createElement('canvas');
    canvas.width = 24;
    canvas.height = 24;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return hashSwatches(title, artist);
    ctx.drawImage(image, 0, 0, 24, 24);
    const data = ctx.getImageData(0, 0, 24, 24).data; // throws on tainted canvas
    const buckets = new Array(12).fill(0).map(() => ({ w: 0, x: 0, y: 0, s: 0 }));
    let allHueX = 0;
    let allHueY = 0;
    let allW = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
      if (l < 0.08 || l > 0.95) continue;
      const rad = (h * Math.PI) / 180;
      const wAll = 0.2 + s;
      allHueX += Math.cos(rad) * wAll;
      allHueY += Math.sin(rad) * wAll;
      allW += wAll;
      if (s < 0.1) continue;
      const w = s * (1 - Math.abs(l - 0.5));
      const b = buckets[Math.floor(h / 30) % 12];
      b.w += w;
      b.x += Math.cos(rad) * w;
      b.y += Math.sin(rad) * w;
      b.s += s * w;
    }
    const ranked = buckets.map((b, i) => ({ ...b, i })).sort((a, b) => b.w - a.w);
    const top = ranked[0];
    if (!top || top.w < 1.5) {
      if (allW > 0 && Math.hypot(allHueX, allHueY) / allW > 0.05) {
        const hue = ((Math.atan2(allHueY, allHueX) * 180) / Math.PI + 360) % 360;
        return { hue, hue2: (hue + 32) % 360, sat: 0.3, source: 'cover' };
      }
      return hashSwatches(title, artist);
    }
    const hue = ((Math.atan2(top.y, top.x) * 180) / Math.PI + 360) % 360;
    const sat = top.s / top.w;
    let hue2 = (hue + 32) % 360;
    for (const cand of ranked.slice(1, 5)) {
      if (cand.w < top.w * 0.18) break;
      const ch = ((Math.atan2(cand.y, cand.x) * 180) / Math.PI + 360) % 360;
      const diff = Math.abs(((ch - hue + 540) % 360) - 180);
      if (diff >= 28) {
        hue2 = ch;
        break;
      }
    }
    return { hue, hue2, sat, source: 'cover' };
  } catch {
    return hashSwatches(title, artist);
  }
}

export interface AlchemyTrackRef {
  source: string;
  trackId: string;
  title: string;
  artist: string;
}

export async function swatchesForTrack(track: AlchemyTrackRef | null): Promise<CoverSwatches> {
  if (!track) return hashSwatches('Afterglow', '余晖');
  try {
    const art = await resolveCover({ source: track.source, trackId: track.trackId, title: track.title, artist: track.artist });
    return await extractCoverSwatches(art.url, art.fallback, track.title, track.artist);
  } catch {
    return hashSwatches(track.title, track.artist);
  }
}

/**
 * 把提取出的封面色相映射成「一曲一境」光学专辑配色（BIB-36）：
 * - Pure Mode 保留 Round 2 光学甜点区（L: 34%-46%, S: 58%-74%）冷暖对冲极光
 * - 底部双层地平线声波 3 色渐变 + 柔亮扫光前沿 glow
 * - 整机浅/深模式各自 WCAG 可读强调色
 */
export function buildAlbumPalette(sw: CoverSwatches): AlbumThemePalette {
  const h1 = ((sw.hue % 360) + 360) % 360;
  let h2 = ((sw.hue2 % 360) + 360) % 360;
  const diff = Math.abs(((h2 - h1 + 540) % 360) - 180);
  // Guarantee rich optical contrast between primary orb and secondary orb
  if (diff < 45) {
    const isWarm = h1 < 65 || h1 > 315;
    h2 = isWarm ? (h1 + 190) % 360 : (h1 + 48) % 360;
  }

  // Cool-Hue Luminance Compensation (H ∈ [180°, 280°]): cool blues/indigos absorb light on dark backdrops
  const isCool1 = h1 >= 180 && h1 <= 280;
  const isCool2 = h2 >= 180 && h2 <= 280;
  const sBase = clamp(sw.sat, 0.52, 0.82);
  const primary = isCool1
    ? hslToHex(h1, clamp(sBase * 1.04, 0.68, 0.78), 0.50)
    : hslToHex(h1, clamp(sBase * 0.96, 0.62, 0.74), 0.43);
  const secondary = isCool2
    ? hslToHex(h2, clamp(sBase * 0.96, 0.62, 0.74), 0.43)
    : hslToHex(h2, clamp(sBase * 0.9, 0.58, 0.68), 0.37);
  const coreHue = (h1 + (diff > 100 ? 22 : -22) + 360) % 360;
  const coreOrb = hslToHex(coreHue, clamp(sBase * 0.94, 0.62, 0.74), isCool1 ? 0.53 : 0.48);

  // Soft luminous highlight (guaranteed L >= 78%, cool hues lifted to L = 84% ice-luminous)
  const glow = hslToHex((h1 + 6) % 360, clamp(sBase * 0.95, 0.68, 0.92), isCool1 ? 0.84 : 0.83);

  // 3-stop luminous horizon ribbon (smooth shift from primary -> companion -> contrast tail)
  const horizonA = hslToHex(h1, clamp(sBase * 1.05, 0.72, 0.88), isCool1 ? 0.69 : 0.66);
  const horizonB = hslToHex((h1 + 26) % 360, clamp(sBase * 0.98, 0.66, 0.82), isCool1 ? 0.72 : 0.68);
  const horizonC = hslToHex(h2, clamp(sBase * 0.94, 0.64, 0.80), isCool2 ? 0.74 : 0.70);

  // v0.5.11 r5 · 低饱和专辑强调色：浅色主题压到 S≤45%、L 55–62%（本例 ≈ hsl(248 42% 58%)），
  // 深色主题统一到 hsl(H 55% 72%)。只影响随专辑自动提取的强调色，从不改动用户手动自定义 RGB。
  const accentLight = hslToHex(h1, clamp(sBase * 0.52, 0.30, 0.45), 0.58);
  const accentDark = hslToHex(h1, 0.55, 0.72);

  return {
    primary,
    secondary,
    coreOrb,
    glow,
    horizonA,
    horizonB,
    horizonC,
    accentLight,
    accentDark,
    source: sw.source,
  };
}

export async function albumPaletteForTrack(track: AlchemyTrackRef | null): Promise<AlbumThemePalette> {
  if (!track) return DEFAULT_ALBUM_PALETTE;
  try {
    const art = await resolveCover({
      source: track.source,
      trackId: track.trackId,
      title: track.title,
      artist: track.artist,
    });
    const sw = art.fallback || !art.url
      ? hashSwatches(track.title, track.artist, track.trackId)
      : await extractCoverSwatches(art.url, art.fallback, track.title, track.artist);
    return buildAlbumPalette(sw);
  } catch {
    return buildAlbumPalette(hashSwatches(track.title, track.artist, track.trackId));
  }
}

function ensureAccentOnCanvas(accent: string, canvas: string): string {
  let c = accent;
  const light = isLightHex(canvas);
  for (let i = 0; i < 10 && contrastRatio(c, canvas) < 2.4; i += 1) {
    c = light ? mix(c, '#000000', 0.12) : mix(c, '#ffffff', 0.12);
  }
  return c;
}

/** 按调色人格把封面色板映射成 8 区域颜色（textColor 留空 = 自动对比） */
export function mapSwatchesToZones(sw: CoverSwatches, personality: AlchemyPersonality): AlchemyZones {
  const h = sw.hue;
  const h2 = sw.hue2;
  let z: AlchemyZones;
  switch (personality) {
    case 'morandi': {
      z = {
        canvasBg: hslToHex(h, 0.2, 0.89),
        cardBg: hslToHex(h, 0.22, 0.955),
        navBg: hslToHex(h, 0.18, 0.93),
        playbarBg: hslToHex(h, 0.2, 0.945),
        accentColor: hslToHex(h, clamp(sw.sat * 0.55, 0.26, 0.4), 0.46),
        aura2Color: hslToHex(h2, 0.3, 0.66),
        textColor: '',
        lyricColor: hslToHex(h, 0.36, 0.36),
      };
      break;
    }
    case 'cyber': {
      const base = mix(hslToHex(248, 0.55, 0.06), hslToHex(h, 0.6, 0.08), 0.35);
      z = {
        canvasBg: base,
        cardBg: mix(base, hslToHex(h, 0.7, 0.5), 0.1),
        navBg: mix(base, hslToHex(250, 0.6, 0.5), 0.05),
        playbarBg: mix(base, hslToHex(h, 0.7, 0.5), 0.13),
        accentColor: hslToHex(h, 0.95, 0.6),
        aura2Color: hslToHex(h2, 0.92, 0.62),
        textColor: '',
        lyricColor: hslToHex(h, 0.95, 0.74),
      };
      break;
    }
    case 'paper': {
      const paper = mix('#f7f1e6', hslToHex(h, 0.35, 0.9), 0.22);
      z = {
        canvasBg: paper,
        cardBg: mix(paper, '#ffffff', 0.7),
        navBg: mix(paper, '#ffffff', 0.45),
        playbarBg: mix(paper, '#ffffff', 0.6),
        accentColor: hslToHex(h, clamp(sw.sat * 0.7, 0.32, 0.55), 0.3),
        aura2Color: hslToHex(h2, 0.3, 0.55),
        textColor: '',
        lyricColor: hslToHex(h, clamp(sw.sat * 0.75, 0.35, 0.6), 0.26),
      };
      break;
    }
    case 'darkroom':
    default: {
      const warm = (hh: number) => hh; // keep cover hue, but bias saturation warm
      z = {
        canvasBg: hslToHex(warm(h), 0.32, 0.065),
        cardBg: hslToHex(h, 0.28, 0.115),
        navBg: hslToHex(h, 0.28, 0.09),
        playbarBg: hslToHex(h, 0.3, 0.125),
        accentColor: hslToHex(h, clamp(sw.sat + 0.2, 0.62, 0.86), 0.64),
        aura2Color: hslToHex(h2, 0.62, 0.58),
        textColor: '',
        lyricColor: hslToHex(h, 0.8, 0.8),
      };
      break;
    }
  }
  // 提取整套配色属于自动配色：最终写入前同样应用低饱和自动强调色钳制
  z.accentColor = clampAutomaticAccent(
    ensureAccentOnCanvas(z.accentColor, z.canvasBg),
    isLightHex(z.canvasBg),
  );
  z.lyricColor = accentForText(z.lyricColor, z.canvasBg);
  return z;
}

export const ALCHEMY_ZONE_KEYS: readonly (keyof AlchemyZones)[] = [
  'canvasBg',
  'cardBg',
  'navBg',
  'playbarBg',
  'accentColor',
  'aura2Color',
  'textColor',
  'lyricColor',
];

function parseCss(v: string): string | null {
  const t = v.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(t)) return t.toLowerCase();
  const m = t.match(/rgba?\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) return rgbToHex(Number(m[1]), Number(m[2]), Number(m[3]));
  return null;
}

const VAR_OF: Record<keyof AlchemyZones, string> = {
  canvasBg: '--ag-bg',
  cardBg: '--ag-card-bg',
  navBg: '--ag-nav-bg',
  playbarBg: '--ag-playbar-bg',
  accentColor: '--ag-amber',
  aura2Color: '--ag-aura-2',
  textColor: '--ag-ink',
  lyricColor: '--ag-lyric-active',
};

let tweenFrame = 0;

/**
 * 500ms 平滑溶变：先记录当前生效颜色，应用新皮肤后从旧色插值到新色。
 * apply 负责真正写入配置（触发统一配色引擎）。
 */
export function transitionZones(target: AlchemyZones, apply: (zones: Partial<AlchemyZones>) => void, duration = 500): void {
  cancelAnimationFrame(tweenFrame);
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const from: Partial<Record<keyof AlchemyZones, string>> = {};
  for (const k of ALCHEMY_ZONE_KEYS) {
    const c = parseCss(cs.getPropertyValue(VAR_OF[k]));
    if (c) from[k] = c;
  }
  apply(target);
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduce || duration <= 0) return;
  const start = performance.now();
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    const e = 1 - Math.pow(1 - t, 3);
    if (t >= 1) {
      apply(target);
      return;
    }
    const mid: Partial<AlchemyZones> = {};
    for (const k of ALCHEMY_ZONE_KEYS) {
      const a = from[k];
      const b = target[k];
      if (!a || !b) continue;
      const [ar, ag, ab] = hexToRgb(a);
      const [br, bg, bb] = hexToRgb(b);
      mid[k] = rgbToHex(ar + (br - ar) * e, ag + (bg - ag) * e, ab + (bb - ab) * e);
    }
    apply(mid);
    tweenFrame = requestAnimationFrame(tick);
  };
  tweenFrame = requestAnimationFrame(() => {
    tweenFrame = requestAnimationFrame(tick);
  });
}
