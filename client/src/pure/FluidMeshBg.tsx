import { useEffect, useRef } from 'react';
import { readAudioEnergy } from '../audio/energy';

interface FluidMeshBgProps {
  playing: boolean;
  coverUrl?: string;
}

function parseColorToRgb(raw: string): [number, number, number] | null {
  const s = raw.trim();
  if (!s) return null;
  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      return [
        parseInt(hex[0] + hex[0], 16),
        parseInt(hex[1] + hex[1], 16),
        parseInt(hex[2] + hex[2], 16),
      ];
    }
    if (hex.length >= 6) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
      ];
    }
  }
  const m = s.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return null;
}

/**
 * Clamp RGB into lush optical-glass HSL range (never pitch-black, never neon plastic).
 * Falls back to curated Afterglow warm/cool aurora colors when cover color is neutral/grey.
 */
function gradeAuroraOrb(
  raw: string,
  fallback: string,
  sRange: [number, number],
  lRange: [number, number],
): string {
  const rgb = parseColorToRgb(raw);
  if (!rgb || rgb.some((v) => !Number.isFinite(v))) return fallback;
  const r = rgb[0] / 255;
  const g = rgb[1] / 255;
  const b = rgb[2] / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  // If extracted color is nearly achromatic (e.g. Classic White theme default), use curated Afterglow aurora fallback
  if (d < 0.08) return fallback;

  let h = 0;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;

  const sPct = Math.round(Math.min(sRange[1], Math.max(sRange[0], s * 100)));
  const lPct = Math.round(Math.min(lRange[1], Math.max(lRange[0], l * 100)));
  return `hsl(${Math.round(h)} ${sPct}% ${lPct}%)`;
}

/**
 * BIB-35 R2 · Optical Afterglow Aurora Backdrop
 * Base #0B0C14 + 3 mix-blend-mode: screen warm-vs-cool fluid orbs + relaxed optical vignette + subtle SVG grain.
 */
export function FluidMeshBg({ playing, coverUrl }: FluidMeshBgProps) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const syncColors = () => {
      const rootStyle = getComputedStyle(document.documentElement);
      const a1 = rootStyle.getPropertyValue('--ag-aura-1');
      const a2 = rootStyle.getPropertyValue('--ag-aura-2');
      const a3 = rootStyle.getPropertyValue('--ag-aura-3');
      // Orb A: Warm Afterglow (#C86D42 / #B84A62, L 38-46%, S 62-74%)
      el.style.setProperty('--mesh-orb-1', gradeAuroraOrb(a1, '#C86D42', [62, 74], [38, 46]));
      // Orb B: Cool Aurora (#2A4D7A / #4A3575, L 34-42%, S 58-68%)
      el.style.setProperty('--mesh-orb-2', gradeAuroraOrb(a2, '#2A4D7A', [58, 68], [34, 42]));
      // Orb C: Subtle Core Breath behind lyrics (muted rose-plum / warm amber core, L 48-54%, S 65%)
      el.style.setProperty('--mesh-orb-3', gradeAuroraOrb(a3, '#B84A62', [60, 68], [46, 52]));
    };
    syncColors();
    const timer = window.setTimeout(syncColors, 360);
    return () => window.clearTimeout(timer);
  }, [coverUrl]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const reset = () => {
      el.style.setProperty('--mesh-bass', '0.18');
      el.style.setProperty('--mesh-energy', '0.18');
      el.style.setProperty('--mesh-scale', '1');
      el.style.setProperty('--mesh-glow', '0.56');
    };

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (!playing || reduced) {
      reset();
      return;
    }

    let frame = 0;
    let lastWrite = 0;
    let smoothBass = 0.2;
    let smoothLevel = 0.2;

    const tick = (now: number) => {
      const e = readAudioEnergy(true);
      smoothBass += (e.bass - smoothBass) * 0.12;
      smoothLevel += (e.level - smoothLevel) * 0.11;

      if (now - lastWrite >= 33) {
        lastWrite = now;
        const scale = 1 + smoothBass * 0.095 + smoothLevel * 0.035;
        const glow = Math.min(0.88, 0.48 + smoothLevel * 0.3 + smoothBass * 0.18);
        el.style.setProperty('--mesh-bass', smoothBass.toFixed(3));
        el.style.setProperty('--mesh-energy', smoothLevel.toFixed(3));
        el.style.setProperty('--mesh-scale', scale.toFixed(4));
        el.style.setProperty('--mesh-glow', glow.toFixed(3));
      }
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      reset();
    };
  }, [playing]);

  return (
    <div
      ref={hostRef}
      className={playing ? 'ag-fluid-mesh is-playing' : 'ag-fluid-mesh'}
      aria-hidden="true"
    >
      {coverUrl && (
        <div
          className="ag-fluid-mesh-cover-bleed"
          style={{ backgroundImage: `url(${coverUrl})` }}
        />
      )}
      <div className="ag-fluid-mesh-orbs">
        <span className="ag-mesh-orb ag-mesh-orb-1" />
        <span className="ag-mesh-orb ag-mesh-orb-2" />
        <span className="ag-mesh-orb ag-mesh-orb-3" />
      </div>
      <div className="ag-fluid-mesh-vignette" />
      <div className="ag-fluid-mesh-grain" />
    </div>
  );
}
