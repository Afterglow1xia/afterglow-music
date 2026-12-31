import { useEffect, useRef } from 'react';
import { readAudioEnergy, readFrequencyBins } from '../audio/energy';
import type { VisualizerMode } from '../personal/themeStore';

interface Props {
  mode: VisualizerMode;
  playing: boolean;
  /** 'ring' mounts tightly around the vinyl deck; 'stardust' and 'curtain' span the darkroom stage. */
  variant: 'orbit' | 'backdrop';
}

interface StarParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  hueShift: number;
}

export function RhythmVisualizer({ mode, playing, variant }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playingRef = useRef(playing);
  playingRef.current = playing;

  const active =
    (variant === 'orbit' && mode === 'ring') ||
    (variant === 'backdrop' && (mode === 'stardust' || mode === 'curtain'));

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const bins = new Uint8Array(64);
    const smoothBins = new Float32Array(64);
    let stars: StarParticle[] = [];
    let cachedW = 0;
    let cachedH = 0;
    let accent = '#5b7cd6';
    let rose = '#7f8fe0';

    const refreshColors = () => {
      const styles = getComputedStyle(document.documentElement);
      accent = styles.getPropertyValue('--ag-aura-1').trim() || styles.getPropertyValue('--ag-amber').trim() || '#5b7cd6';
      rose = styles.getPropertyValue('--ag-aura-2').trim() || styles.getPropertyValue('--ag-rose').trim() || '#7f8fe0';
    };
    refreshColors();

    const mo = new MutationObserver(refreshColors);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      cachedW = rect.width;
      cachedH = rect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(cachedW * dpr));
      canvas.height = Math.max(1, Math.round(cachedH * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (mode === 'stardust') {
        const count = Math.max(36, Math.min(72, Math.round((cachedW * cachedH) / 22000)));
        stars = Array.from({ length: count }, () => ({
          x: Math.random() * cachedW,
          y: Math.random() * cachedH,
          vx: (Math.random() - 0.5) * 0.35,
          vy: -0.15 - Math.random() * 0.42,
          r: 1.1 + Math.random() * 2.4,
          alpha: 0.16 + Math.random() * 0.52,
          hueShift: Math.random(),
        }));
      }
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let frame = 0;
    let idleFrames = 0;

    const draw = (now: number) => {
      const w = cachedW;
      const h = cachedH;
      if (w <= 0 || h <= 0) {
        if (playingRef.current) frame = requestAnimationFrame(draw);
        return;
      }

      const isPlaying = playingRef.current && !reduced;
      readFrequencyBins(bins, isPlaying);
      const energy = readAudioEnergy(isPlaying);
      let maxBin = 0;
      for (let i = 0; i < bins.length; i += 1) {
        const target = bins[i] / 255;
        smoothBins[i] += (target - smoothBins[i]) * (isPlaying ? 0.16 : 0.12);
        if (smoothBins[i] > maxBin) maxBin = smoothBins[i];
      }

      ctx.clearRect(0, 0, w, h);
      const t = now / 1000;

      if (mode === 'ring') {
        const cx = w / 2;
        const cy = h / 2;
        const baseR = Math.min(w, h) * 0.365;
        const points = 48;

        const haloR = baseR + 18 + energy.bass * 26;
        const halo = ctx.createRadialGradient(cx, cy, baseR * 0.82, cx, cy, haloR + 28);
        halo.addColorStop(0, 'rgba(91, 124, 214, 0)');
        halo.addColorStop(0.55, isPlaying ? 'rgba(91, 124, 214, 0.12)' : 'rgba(91, 124, 214, 0.05)');
        halo.addColorStop(1, 'rgba(127, 143, 224, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(cx, cy, haloR + 28, 0, Math.PI * 2);
        ctx.fill();

        for (let layer = 0; layer < 2; layer += 1) {
          const pts: Array<{ x: number; y: number }> = [];
          const phase = layer === 0 ? t * 0.32 : -t * 0.24 + 1.2;
          const ampScale = layer === 0 ? 34 : 22;
          for (let i = 0; i < points; i += 1) {
            const angle = (i / points) * Math.PI * 2 + phase;
            const binIdx = Math.floor(((i % (points / 2)) / (points / 2)) * 36);
            const val = smoothBins[binIdx] ?? 0.15;
            const harmonic = isPlaying ? Math.sin(angle * 3 + t * 1.4) * 3.5 : 0;
            const r = baseR + (layer === 0 ? 10 : 5) + val * ampScale + harmonic;
            pts.push({ x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r });
          }

          ctx.beginPath();
          for (let i = 0; i < points; i += 1) {
            const p0 = pts[i];
            const p1 = pts[(i + 1) % points];
            const mx = (p0.x + p1.x) / 2;
            const my = (p0.y + p1.y) / 2;
            if (i === 0) {
              const prev = pts[points - 1];
              ctx.moveTo((prev.x + p0.x) / 2, (prev.y + p0.y) / 2);
            }
            ctx.quadraticCurveTo(p0.x, p0.y, mx, my);
          }
          ctx.closePath();

          const grad = ctx.createLinearGradient(cx - baseR, cy - baseR, cx + baseR, cy + baseR);
          grad.addColorStop(0, accent);
          grad.addColorStop(0.55, rose);
          grad.addColorStop(1, accent);

          ctx.strokeStyle = grad;
          ctx.globalAlpha = layer === 0 ? (isPlaying ? 0.72 : 0.32) : (isPlaying ? 0.34 : 0.15);
          ctx.lineWidth = layer === 0 ? 2.1 : 1.3;
          ctx.shadowColor = accent;
          ctx.shadowBlur = layer === 0 ? 14 : 6;
          ctx.stroke();
          ctx.shadowBlur = 0;
          ctx.globalAlpha = 1;
        }
      } else if (mode === 'stardust') {
        const boost = 1 + energy.bass * (isPlaying ? 3.2 : 0.3);
        for (const p of stars) {
          if (isPlaying) {
            p.x += p.vx * boost + Math.sin(t * 0.8 + p.hueShift * 6.28) * 0.25;
            p.y += p.vy * boost;
            if (p.y < -12) {
              p.y = h + 10;
              p.x = Math.random() * w;
            }
            if (p.x < -12) p.x = w + 10;
            if (p.x > w + 12) p.x = -10;
          }

          const pulse = isPlaying ? 0.75 + 0.35 * Math.sin(t * 2.4 + p.hueShift * 12) + energy.mid * 0.45 : 0.65;
          const radius = p.r * (0.85 + energy.bass * 0.6);
          const color = p.hueShift > 0.48 ? accent : rose;
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius * 4.2);
          g.addColorStop(0, color);
          g.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.globalAlpha = Math.min(0.85, p.alpha * pulse);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x, p.y, radius * 4.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      } else if (mode === 'curtain') {
        const cols = 32;
        const colW = w / cols;
        for (let i = 0; i < cols; i += 1) {
          const val = smoothBins[i] ?? 0.14;
          const barH = h * (0.14 + val * 0.42);
          const x = i * colW + colW * 0.5;
          const g = ctx.createLinearGradient(x, h, x, h - barH);
          g.addColorStop(0, i % 2 === 0 ? accent : rose);
          g.addColorStop(0.55, 'rgba(91, 124, 214, 0.10)');
          g.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.globalAlpha = isPlaying ? 0.32 : 0.14;
          ctx.fillStyle = g;
          ctx.fillRect(i * colW + 2, h - barH, Math.max(2, colW - 4), barH);
        }
        ctx.globalAlpha = 1;
      }

      if (isPlaying) {
        idleFrames = 0;
        frame = requestAnimationFrame(draw);
      } else if (maxBin > 0.015 && idleFrames < 45) {
        idleFrames += 1;
        frame = requestAnimationFrame(draw);
      }
      // Once paused and settled, stop rAF completely to save CPU/battery!
    };

    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      mo.disconnect();
    };
  }, [active, mode, playing]);

  if (!active) return null;
  return (
    <canvas
      ref={canvasRef}
      className={variant === 'orbit' ? 'rhythm-orbit-canvas' : 'rhythm-backdrop-canvas'}
      aria-hidden="true"
    />
  );
}
