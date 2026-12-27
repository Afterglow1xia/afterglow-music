import { useEffect, useRef } from 'react';
import { readAudioEnergy, readFrequencyBins } from '../audio/energy';
import { ALBUM_PALETTE_EVENT } from '../personal/colorEngine';

interface KineticAudioCanvasProps {
  playing: boolean;
  activeIndex: number;
  hudVisible?: boolean;
}

interface DustParticle {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
  phase: number;
}

interface RippleRing {
  startedAt: number;
  durationMs: number;
  maxAlpha: number;
}

type Rgb = [number, number, number];

interface CanvasColors {
  horizonA: Rgb;
  horizonB: Rgb;
  horizonC: Rgb;
  glow: Rgb;
  primary: Rgb;
}

function parseRgbVar(raw: string, fallback: Rgb): Rgb {
  const parts = raw.split(',').map((n) => Number(n.trim()));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return [parts[0], parts[1], parts[2]];
  }
  return fallback;
}

function readRootCanvasColors(): CanvasColors {
  const cs = getComputedStyle(document.documentElement);
  return {
    horizonA: parseRgbVar(cs.getPropertyValue('--ag-album-horizon-a-rgb'), [245, 162, 99]),
    horizonB: parseRgbVar(cs.getPropertyValue('--ag-album-horizon-b-rgb'), [232, 122, 144]),
    horizonC: parseRgbVar(cs.getPropertyValue('--ag-album-horizon-c-rgb'), [124, 196, 232]),
    glow: parseRgbVar(cs.getPropertyValue('--ag-album-glow-rgb'), [255, 216, 180]),
    primary: parseRgbVar(cs.getPropertyValue('--ag-album-hud-accent-rgb'), [242, 138, 91]),
  };
}

function lerpRgb(curr: Rgb, target: Rgb, factor: number): void {
  curr[0] += (target[0] - curr[0]) * factor;
  curr[1] += (target[1] - curr[1]) * factor;
  curr[2] += (target[2] - curr[2]) * factor;
}

function rgbaStr(c: Rgb, alpha: number): string {
  return `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}, ${alpha.toFixed(3)})`;
}

function createParticles(count: number): DustParticle[] {
  const arr: DustParticle[] = [];
  for (let i = 0; i < count; i += 1) {
    const seed = ((i + 1) * 2654435761) >>> 0;
    const rand1 = (seed % 1000) / 1000;
    const rand2 = ((seed >>> 8) % 1000) / 1000;
    const rand3 = ((seed >>> 16) % 1000) / 1000;
    arr.push({
      x: 0.04 + rand1 * 0.92,
      y: 0.04 + rand2 * 0.92,
      r: 0.9 + rand3 * 1.3,
      vy: 0.007 + rand3 * 0.013,
      vx: (rand1 - 0.5) * 0.0035,
      alpha: 0.28 + rand2 * 0.22,
      phase: rand1 * Math.PI * 2,
    });
  }
  return arr;
}

/**
 * BIB-36 · Album-Synced 60fps Audio-Reactive Canvas
 * Reads --ag-album-horizon-a/b/c-rgb & --ag-album-glow-rgb and smoothly interpolates
 * all 20 stardust specks, ephemeral beat ripple, and dual-layer luminous horizon ribbon on track changes.
 */
export function KineticAudioCanvas({ playing, activeIndex, hudVisible = false }: KineticAudioCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ripplesRef = useRef<RippleRing[]>([]);
  const particlesRef = useRef<DustParticle[] | null>(null);
  const binsRef = useRef<Uint8Array>(new Uint8Array(64));
  const hudVisibleRef = useRef(hudVisible);
  hudVisibleRef.current = hudVisible;
  const ribbonFadeRef = useRef(hudVisible ? 0 : 1);
  const prevIndexRef = useRef(activeIndex);
  const targetColorsRef = useRef<CanvasColors | null>(null);
  const currColorsRef = useRef<CanvasColors | null>(null);

  useEffect(() => {
    if (prevIndexRef.current !== activeIndex) {
      prevIndexRef.current = activeIndex;
      if (!hudVisibleRef.current && ripplesRef.current.length < 2) {
        ripplesRef.current.push({
          startedAt: performance.now(),
          durationMs: 650,
          maxAlpha: 0.14,
        });
      }
    }
  }, [activeIndex]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!particlesRef.current) {
      particlesRef.current = createParticles(20);
    }

    const initial = readRootCanvasColors();
    targetColorsRef.current = initial;
    if (!currColorsRef.current) {
      currColorsRef.current = {
        horizonA: [...initial.horizonA],
        horizonB: [...initial.horizonB],
        horizonC: [...initial.horizonC],
        glow: [...initial.glow],
        primary: [...initial.primary],
      };
    }

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let width = 0;
    let height = 0;
    let dpr = 1;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth || window.innerWidth;
      height = canvas.clientHeight || window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    let smoothBass = 0.2;
    let smoothLevel = 0.2;
    let bassAvg = 0.24;
    let lastKick = 0;
    let lastTime = performance.now();

    const drawRibbonPath = (pts: { x: number; y: number }[]) => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 0; i < pts.length - 1; i += 1) {
        const curr = pts[i];
        const next = pts[i + 1];
        ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) * 0.5, (curr.y + next.y) * 0.5);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
    };

    const drawFrame = (now: number, isLivePlaying: boolean) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const t = now / 1000;

      const currC = currColorsRef.current!;
      const targetC = targetColorsRef.current!;
      const colorStep = isLivePlaying && !reduced ? Math.min(1, dt * 6.5) : 1;
      lerpRgb(currC.horizonA, targetC.horizonA, colorStep);
      lerpRgb(currC.horizonB, targetC.horizonB, colorStep);
      lerpRgb(currC.horizonC, targetC.horizonC, colorStep);
      lerpRgb(currC.glow, targetC.glow, colorStep);
      lerpRgb(currC.primary, targetC.primary, colorStep);

      const hudTarget = hudVisibleRef.current ? 0 : 1;
      ribbonFadeRef.current += (hudTarget - ribbonFadeRef.current) * Math.min(1, dt * 11);
      const hudFade = ribbonFadeRef.current;

      const e = isLivePlaying
        ? readAudioEnergy(true)
        : { bass: 0.14, mid: 0.12, treble: 0.1, level: 0.12, live: false };
      smoothBass += (e.bass - smoothBass) * 0.14;
      smoothLevel += (e.level - smoothLevel) * 0.12;
      bassAvg += (e.bass - bassAvg) * Math.min(1, dt * 1.8);

      // Beat ring disabled to keep center typography and index unobstructed

      ctx.clearRect(0, 0, width, height);

      // Center stage kept 100% clean: no circular beat ring over lyrics or index
      // 2. 20 album-tinted stardust specks
      const speedMult = isLivePlaying && !reduced ? 0.55 + smoothBass * 1.45 + smoothLevel * 0.6 : 0;
      const particles = particlesRef.current!;
      ctx.save();
      ctx.shadowColor = rgbaStr(currC.glow, 0.48);
      ctx.shadowBlur = 5;
      for (let i = 0; i < particles.length; i += 1) {
        const pt = particles[i];
        if (speedMult > 0) {
          pt.y -= pt.vy * speedMult * dt;
          pt.x += (pt.vx + Math.sin(t * 0.5 + pt.phase) * 0.0018) * dt;
          if (pt.y < -0.02) pt.y = 1.02;
          if (pt.x < -0.02) pt.x = 1.02;
          if (pt.x > 1.02) pt.x = -0.02;
        }
        const twinkle = isLivePlaying ? 0.78 + 0.22 * Math.sin(t * 1.4 + pt.phase) : 0.78;
        const a = Math.min(0.5, pt.alpha * twinkle * (0.85 + smoothLevel * 0.25));
        const px = pt.x * width;
        const py = pt.y * height;
        ctx.beginPath();
        ctx.arc(px, py, pt.r, 0, Math.PI * 2);
        ctx.fillStyle = rgbaStr(currC.glow, a);
        ctx.fill();
      }
      ctx.restore();

      // 3. Dual-layer album-synced luminous horizon ribbon
      if (hudFade > 0.02) {
        const bins = binsRef.current;
        readFrequencyBins(bins, isLivePlaying);
        const ribbonY = height - Math.max(44, Math.min(68, height * 0.072));
        const padX = width >= 1024 ? width * 0.14 : width * 0.08;
        const spanW = width - padX * 2;
        const points = 40;
        const maxAmp = (isLivePlaying ? 10 + smoothBass * 8 + smoothLevel * 5 : 4.5) * hudFade;

        const mainPts: { x: number; y: number }[] = [];
        const ghostPts: { x: number; y: number }[] = [];

        for (let i = 0; i <= points; i += 1) {
          const u = i / points;
          const x = padX + u * spanW;
          const env = Math.sin(u * Math.PI);
          const binIdx = Math.min(bins.length - 1, Math.floor(u * bins.length * 0.55));
          const freq = (bins[binIdx] || 0) / 255;
          const harmonic =
            Math.sin(u * Math.PI * 4.2 + t * 2.1) * 0.45 +
            Math.cos(u * Math.PI * 7.5 - t * 1.6) * 0.25;
          const dy = env * maxAmp * (0.38 * harmonic + 0.62 * (freq - 0.32) * 1.65);
          mainPts.push({ x, y: ribbonY + dy });

          const ghostHarmonic = Math.sin(u * Math.PI * 3.1 - t * 1.45 + 1.1) * 0.6;
          ghostPts.push({ x, y: ribbonY + env * maxAmp * 0.62 * ghostHarmonic });
        }

        const makeGrad = (alphaScale: number) => {
          const g = ctx.createLinearGradient(padX, ribbonY, padX + spanW, ribbonY);
          g.addColorStop(0, rgbaStr(currC.horizonA, 0));
          g.addColorStop(0.2, rgbaStr(currC.horizonA, 0.72 * alphaScale));
          g.addColorStop(0.5, rgbaStr(currC.horizonB, 0.84 * alphaScale));
          g.addColorStop(0.8, rgbaStr(currC.horizonC, 0.68 * alphaScale));
          g.addColorStop(1, rgbaStr(currC.horizonC, 0));
          return g;
        };

        // Pass A: Soft underglow
        ctx.save();
        drawRibbonPath(mainPts);
        ctx.strokeStyle = makeGrad(0.38 * hudFade);
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.shadowColor = rgbaStr(currC.primary, 0.55);
        ctx.shadowBlur = 10;
        ctx.stroke();
        ctx.restore();

        // Pass B: Secondary thin ghost harmonic wave
        ctx.save();
        drawRibbonPath(ghostPts);
        ctx.strokeStyle = makeGrad(0.28 * hudFade);
        ctx.lineWidth = 0.85;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.restore();

        // Pass C: Crisp main luminous horizon line
        ctx.save();
        drawRibbonPath(mainPts);
        ctx.strokeStyle = makeGrad(0.78 * hudFade);
        ctx.lineWidth = 1.5;
        ctx.lineCap = 'round';
        ctx.shadowColor = rgbaStr(currC.glow, 0.48);
        ctx.shadowBlur = 6;
        ctx.stroke();
        ctx.restore();
      }
    };

    const onPaletteChange = () => {
      targetColorsRef.current = readRootCanvasColors();
      if (!playing || reduced) {
        drawFrame(performance.now(), false);
      }
    };
    window.addEventListener(ALBUM_PALETTE_EVENT, onPaletteChange);

    drawFrame(performance.now(), playing);

    if (!playing || reduced) {
      return () => {
        window.removeEventListener('resize', resize);
        window.removeEventListener(ALBUM_PALETTE_EVENT, onPaletteChange);
      };
    }

    let frame = 0;
    const loop = (now: number) => {
      drawFrame(now, true);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      window.removeEventListener(ALBUM_PALETTE_EVENT, onPaletteChange);
    };
  }, [playing]);

  return (
    <canvas
      ref={canvasRef}
      className="ag-kinetic-audio-canvas"
      aria-hidden="true"
    />
  );
}
