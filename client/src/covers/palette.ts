/** 从专辑封面提取柔光主色，并通过「余晖色域安全阀」约束 HSL 与暖色混色，写入 --aura 与 --ag-aura-1 / --ag-aura-2。 */

export interface CoverPalette {
  accent: string;
  glow: string;
  accent3: string;
  soft: string;
}

export const DEFAULT_PALETTE: CoverPalette = {
  accent: '#5b7cd6',
  glow: '#7f8fe0',
  accent3: '#6d55b8',
  soft: 'rgba(91, 124, 214, 0.32)',
};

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

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

function toHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((n) => clamp(n, 0, 255).toString(16).padStart(2, '0')).join('');
}

/** 余晖色域安全阀：强制约束 L ∈ [48%, 68%]、S ∈ [45%, 78%]，并向暮色琥珀/绯红做 20% 混色。 */
function sunsetSafetyValve(r: number, g: number, b: number): CoverPalette {
  const mr = r * 0.8 + 244 * 0.2;
  const mg = g * 0.8 + 162 * 0.2;
  const mb = b * 0.8 + 97 * 0.2;
  let [h, s, l] = rgbToHsl(mr, mg, mb);
  s = clamp(s, 0.45, 0.78);
  l = clamp(l, 0.48, 0.68);
  const [ar, ag, ab] = hslToRgb(h, s, l);

  const grRaw = ar * 0.8 + 231 * 0.2;
  const ggRaw = ag * 0.8 + 111 * 0.2;
  const gbRaw = ab * 0.8 + 81 * 0.2;
  let [gh, gs, gl] = rgbToHsl(grRaw, ggRaw, gbRaw);
  gs = clamp(gs, 0.45, 0.78);
  gl = clamp(gl, 0.48, 0.64);
  const [gr, gg, gb] = hslToRgb((gh - 12 + 360) % 360, gs, gl);

  const [t3r, t3g, t3b] = hslToRgb((gh + 148) % 360, clamp(gs * 0.85, 0.36, 0.66), clamp(gl * 0.78, 0.34, 0.52));

  return {
    accent: toHex(ar, ag, ab),
    glow: toHex(gr, gg, gb),
    accent3: toHex(t3r, t3g, t3b),
    soft: `rgba(${ar}, ${ag}, ${ab}, 0.34)`,
  };
}

export function applyPalette(palette: CoverPalette): void {
  const root = document.documentElement;
  root.style.setProperty('--aura', palette.accent);
  root.style.setProperty('--aura-glow', palette.glow);
  root.style.setProperty('--aura-soft', palette.soft);
  root.style.setProperty('--ag-aura-1', palette.accent);
  root.style.setProperty('--ag-aura-2', palette.glow);
  root.style.setProperty('--ag-aura-3', palette.accent3);
}

export async function extractCoverPalette(url: string, fallback: boolean): Promise<CoverPalette> {
  if (fallback || !url) return DEFAULT_PALETTE;
  try {
    const image = new Image();
    image.decoding = 'async';
    image.crossOrigin = 'anonymous';
    const loaded = new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('cover'));
    });
    image.src = url;
    await loaded;
    const canvas = document.createElement('canvas');
    canvas.width = 24;
    canvas.height = 24;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return DEFAULT_PALETTE;
    ctx.drawImage(image, 0, 0, 24, 24);
    const data = ctx.getImageData(0, 0, 24, 24).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let weight = 0;
    for (let i = 0; i < data.length; i += 4) {
      const pr = data[i];
      const pg = data[i + 1];
      const pb = data[i + 2];
      const [, s, l] = rgbToHsl(pr, pg, pb);
      if (l < 0.16 || l > 0.9 || s < 0.12) continue;
      const w = 0.35 + s;
      r += pr * w;
      g += pg * w;
      b += pb * w;
      weight += w;
    }
    if (weight < 4) return DEFAULT_PALETTE;
    return sunsetSafetyValve(r / weight, g / weight, b / weight);
  } catch {
    return DEFAULT_PALETTE;
  }
}
