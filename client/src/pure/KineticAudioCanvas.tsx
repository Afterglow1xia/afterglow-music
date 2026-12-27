import { useEffect, useRef } from 'react';
import { readAudioEnergy, readFrequencyBins } from '../audio/energy';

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
      r: 0.9 + rand3 * 1.3, // 0.9..2.2px varied depth
      vy: 0.007 + rand3 * 0.013,
      vx: (rand1 - 0.5) * 0.0035,
      alpha: 0.28 + rand2 * 0.22, // 0.28..0.50
      phase: rand1 * Math.PI * 2,
    });
  }
  return arr;
}

/**
 * BIB-35 R2 · Single 60fps Audio-Reactive Canvas
 * - 20 warm amber/peach depth specks (0.9–2.2px, soft shadowBlur: 5)
 * - Transient 650ms soft radial beat ripple ONLY on line change / kick peak (zero persistent wireframe circle, hidden when HUD is open)
 * - Dual-layer luminous Afterglow horizon ribbon (#F5A263 -> #E87A90 -> #7CC4E8) + ghost harmonic wave, smoothly fading out when HUD is open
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

  // Trigger a brief 650ms soft beat ripple ONLY on actual line changes (not static initial mount)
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

      // Smoothly fade ribbon & ripples out to 0 when HUD is open
      const hudTarget = hudVisibleRef.current ? 0 : 1;
      ribbonFadeRef.current += (hudTarget - ribbonFadeRef.current) * Math.min(1, dt * 11);
      const hudFade = ribbonFadeRef.current;

      const e = isLivePlaying
        ? readAudioEnergy(true)
        : { bass: 0.14, mid: 0.12, treble: 0.1, level: 0.12, live: false };
      smoothBass += (e.bass - smoothBass) * 0.14;
      smoothLevel += (e.level - smoothLevel) * 0.12;
      bassAvg += (e.bass - bassAvg) * Math.min(1, dt * 1.8);

      // Kick peak transient ripple (strictly 650ms, never while HUD open)
      if (isLivePlaying && !reduced && !hudVisibleRef.current && e.bass - bassAvg > 0.14 && now - lastKick > 950) {
        lastKick = now;
        if (ripplesRef.current.length < 2) {
          ripplesRef.current.push({ startedAt: now, durationMs: 650, maxAlpha: 0.13 });
        }
      }

      ctx.clearRect(0, 0, width, height);

      // 1. Transient 650ms soft radial beat ripple (ZERO persistent static circle)
      if (hudFade > 0.05 && isLivePlaying && !reduced) {
        const cx = width * 0.5;
        const cy = height * 0.48;
        const baseRadius = Math.min(width, height) * 0.21;
        const ripples = ripplesRef.current;
        for (let i = ripples.length - 1; i >= 0; i -= 1) {
          const rp = ripples[i];
          const p = (now - rp.startedAt) / rp.durationMs;
          if (p >= 1 || p < 0) {
            ripples.splice(i, 1);
            continue;
          }
          const ease = 1 - Math.pow(1 - p, 2.4);
          const radius = baseRadius * (0.7 + ease * 0.9); // 0.7 -> 1.6
          const alpha = rp.maxAlpha * (1 - p) * hudFade;
          if (alpha > 0.004) {
            ctx.save();
            const rGrad = ctx.createRadialGradient(cx, cy, Math.max(1, radius - 14), cx, cy, radius + 14);
            rGrad.addColorStop(0, 'rgba(245, 162, 99, 0)');
            rGrad.addColorStop(0.5, `rgba(255, 224, 198, ${alpha.toFixed(3)})`);
            rGrad.addColorStop(1, 'rgba(245, 162, 99, 0)');
            ctx.beginPath();
            ctx.arc(cx, cy, radius, 0, Math.PI * 2);
            ctx.strokeStyle = rGrad;
            ctx.lineWidth = 10;
            ctx.stroke();
            ctx.restore();
          }
        }
      } else {
        ripplesRef.current.length = 0;
      }

      // 2. 20 warm amber/peach depth specks (NO plain grey/white pepper dots)
      const particles = particlesRef.current!;
      const speedBoost = isLivePlaying && !reduced ? 1 + smoothBass * 1.5 : 0;
      ctx.save();
      ctx.shadowColor = 'rgba(245, 172, 120, 0.45)';
      ctx.shadowBlur = 5;
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        if (speedBoost > 0) {
          p.y -= p.vy * dt * speedBoost;
          p.x += (p.vx + Math.sin(t * 0.42 + p.phase) * 0.0025) * dt;
          if (p.y < -0.02) {
            p.y = 1.02;
            p.x = 0.04 + ((p.x + 0.37) % 0.92);
          }
          if (p.x < 0.02) p.x = 0.98;
          if (p.x > 0.98) p.x = 0.02;
        }
        const twinkle = 0.76 + 0.24 * Math.sin(t * 1.3 + p.phase);
        const a = Math.min(0.52, p.alpha * twinkle * (0.85 + smoothLevel * 0.4));
        ctx.beginPath();
        ctx.arc(p.x * width, p.y * height, Math.max(0.8, p.r), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 224, 198, ${a.toFixed(3)})`;
        ctx.fill();
      }
      ctx.restore();

      // 3. Dual-layer luminous Afterglow horizon ribbon (fades cleanly to 0 when HUD is open)
      if (hudFade > 0.02) {
        const bins = binsRef.current;
        readFrequencyBins(bins, isLivePlaying && !reduced);

        const ribbonY = height * 0.80;
        const ribbonMargin = width < 640 ? width * 0.08 : width * 0.16;
        const ribbonW = width - ribbonMargin * 2;
        const segments = 32;
        const ampBase = (width < 640 ? 11 : 14) * (0.65 + smoothBass * 0.75 + smoothLevel * 0.35);

        const mainPts: { x: number; y: number }[] = [];
        const ghostPts: { x: number; y: number }[] = [];
        for (let i = 0; i <= segments; i += 1) {
          const u = i / segments;
          const env = Math.pow(Math.sin(u * Math.PI), 1.15);
          const binIdx = Math.min(bins.length - 1, Math.floor(u * 28) + 2);
          const binNorm = bins[binIdx] / 255;

          const waveMain = isLivePlaying && !reduced
            ? (
                Math.sin(u * Math.PI * 3.4 + t * 1.8) * 0.52 +
                Math.cos(u * Math.PI * 6.2 - t * 2.4) * 0.28 +
                (binNorm - 0.34) * 0.85
              ) * ampBase * env
            : Math.sin(u * Math.PI * 3.0) * 5.5 * env;

          const waveGhost = isLivePlaying && !reduced
            ? (
                Math.sin(u * Math.PI * 4.8 - t * 1.45 + 0.9) * 0.58 +
                Math.cos(u * Math.PI * 2.6 + t * 1.1) * 0.3
              ) * (ampBase * 0.62) * env
            : Math.cos(u * Math.PI * 4.0) * 3.2 * env;

          const x = ribbonMargin + u * ribbonW;
          mainPts.push({ x, y: ribbonY + waveMain });
          ghostPts.push({ x, y: ribbonY + waveGhost });
        }

        const makeGrad = (alphaScale: number) => {
          const g = ctx.createLinearGradient(ribbonMargin, ribbonY, ribbonMargin + ribbonW, ribbonY);
          g.addColorStop(0, 'rgba(245, 162, 99, 0)');
          g.addColorStop(0.2, `rgba(245, 162, 99, ${(0.72 * alphaScale).toFixed(3)})`);
          g.addColorStop(0.5, `rgba(232, 122, 144, ${(0.84 * alphaScale).toFixed(3)})`);
          g.addColorStop(0.8, `rgba(124, 196, 232, ${(0.68 * alphaScale).toFixed(3)})`);
          g.addColorStop(1, 'rgba(124, 196, 232, 0)');
          return g;
        };

        // Pass A: Soft underglow (3px, shadowBlur 10, opacity 0.38)
        ctx.save();
        drawRibbonPath(mainPts);
        ctx.strokeStyle = makeGrad(0.38 * hudFade);
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.shadowColor = 'rgba(242, 138, 91, 0.55)';
        ctx.shadowBlur = 10;
        ctx.stroke();
        ctx.restore();

        // Pass B: Secondary thin ghost harmonic wave (0.8px, opacity 0.28)
        ctx.save();
        drawRibbonPath(ghostPts);
        ctx.strokeStyle = makeGrad(0.28 * hudFade);
        ctx.lineWidth = 0.85;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.restore();

        // Pass C: Crisp main luminous horizon line (1.5px, opacity 0.78)
        ctx.save();
        drawRibbonPath(mainPts);
        ctx.strokeStyle = makeGrad(0.78 * hudFade);
        ctx.lineWidth = 1.5;
        ctx.lineCap = 'round';
        ctx.shadowColor = 'rgba(255, 224, 198, 0.48)';
        ctx.shadowBlur = 6;
        ctx.stroke();
        ctx.restore();
      }
    };

    drawFrame(performance.now(), playing);

    if (!playing || reduced) {
      return () => window.removeEventListener('resize', resize);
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
