/** PureStage 四层可独立开关的暗房氛围图层：胶片颗粒、雨滴玻璃、暗房暗角、指尖光晕涟漪。 */

import { useEffect, useRef, type RefObject } from 'react';

interface Props {
  containerRef: RefObject<HTMLElement | null>;
  active: boolean;
  filmGrain: boolean;
  rainGlass: boolean;
  vignette: boolean;
  pointerRipple: boolean;
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
  width: number;
}

interface Ripple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
}

export function StageAtmosphere({
  containerRef,
  active,
  filmGrain,
  rainGlass,
  vignette,
  pointerRipple,
}: Props) {
  const rainCanvasRef = useRef<HTMLCanvasElement>(null);
  const rippleCanvasRef = useRef<HTMLCanvasElement>(null);

  // Subtle falling rain-on-glass streaks (pauses when hidden or reduced-motion)
  useEffect(() => {
    if (!active || !rainGlass) return;
    const canvas = rainCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reduced.matches) return;

    let raf = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    const drops: RainDrop[] = [];

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = canvas.clientWidth || window.innerWidth;
      height = canvas.clientHeight || window.innerHeight;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const count = Math.min(68, Math.max(28, Math.round(width / 22)));
      drops.length = 0;
      for (let i = 0; i < count; i++) {
        drops.push({
          x: Math.random() * width,
          y: Math.random() * height,
          len: 14 + Math.random() * 28,
          speed: 1.6 + Math.random() * 2.8,
          alpha: 0.08 + Math.random() * 0.16,
          width: 0.7 + Math.random() * 0.9,
        });
      }
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let last = performance.now();
    const draw = (now: number) => {
      if (document.hidden) {
        last = now;
        raf = requestAnimationFrame(draw);
        return;
      }
      const dt = Math.min(34, now - last) / 16.67;
      last = now;
      ctx.clearRect(0, 0, width, height);

      for (const d of drops) {
        d.y += d.speed * dt * 2.2;
        d.x -= d.speed * dt * 0.22;
        if (d.y - d.len > height) {
          d.y = -d.len - Math.random() * 40;
          d.x = Math.random() * (width + 60);
        }
        const grad = ctx.createLinearGradient(d.x, d.y - d.len, d.x - 2, d.y);
        grad.addColorStop(0, 'rgba(220, 232, 255, 0)');
        grad.addColorStop(0.75, `rgba(232, 238, 252, ${d.alpha.toFixed(3)})`);
        grad.addColorStop(1, `rgba(255, 224, 196, ${(d.alpha * 1.35).toFixed(3)})`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = d.width;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(d.x, d.y - d.len);
        ctx.lineTo(d.x - 2.2, d.y);
        ctx.stroke();
      }
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [active, rainGlass]);

  // Interactive soft warm-amber light ripples following cursor / touch
  useEffect(() => {
    if (!active || !pointerRipple) return;
    const canvas = rippleCanvasRef.current;
    const host = containerRef.current;
    if (!canvas || !host) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reduced.matches) return;

    let raf = 0;
    let width = host.clientWidth || window.innerWidth;
    let height = host.clientHeight || window.innerHeight;
    let lastEmit = 0;
    const ripples: Ripple[] = [];

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = canvas.clientWidth || host.clientWidth || window.innerWidth;
      height = canvas.clientHeight || host.clientHeight || window.innerHeight;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const startLoop = () => {
      if (raf) return;
      raf = requestAnimationFrame(tick);
    };

    const spawn = (clientX: number, clientY: number, strong: boolean) => {
      const rect = host.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      ripples.push({
        x,
        y,
        r: strong ? 10 : 6,
        maxR: strong ? 135 : 88,
        alpha: strong ? 0.34 : 0.18,
      });
      if (ripples.length > 24) ripples.shift();
      startLoop();
    };

    const onMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastEmit < 52) return;
      lastEmit = now;
      spawn(e.clientX, e.clientY, false);
    };

    const onDown = (e: PointerEvent) => {
      spawn(e.clientX, e.clientY, true);
    };

    const tick = () => {
      raf = 0;
      if (document.hidden) {
        ripples.length = 0;
        ctx.clearRect(0, 0, width, height);
        return;
      }
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'screen';

      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.r += (rp.maxR - rp.r) * 0.085 + 0.9;
        rp.alpha *= 0.945;
        if (rp.alpha < 0.008 || rp.r >= rp.maxR) {
          ripples.splice(i, 1);
          continue;
        }
        const g = ctx.createRadialGradient(rp.x, rp.y, rp.r * 0.25, rp.x, rp.y, rp.r);
        g.addColorStop(0, `rgba(245, 162, 99, ${(rp.alpha * 0.28).toFixed(3)})`);
        g.addColorStop(0.68, `rgba(245, 162, 99, ${(rp.alpha * 0.52).toFixed(3)})`);
        g.addColorStop(0.86, `rgba(226, 98, 116, ${(rp.alpha * 0.28).toFixed(3)})`);
        g.addColorStop(1, 'rgba(245, 162, 99, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
      if (ripples.length > 0) {
        raf = requestAnimationFrame(tick);
      }
    };

    host.addEventListener('pointermove', onMove, { passive: true });
    host.addEventListener('pointerdown', onDown, { passive: true });

    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerdown', onDown);
    };
  }, [active, pointerRipple, containerRef]);

  if (!filmGrain && !rainGlass && !vignette && !pointerRipple) return null;

  return (
    <div
      className="ag-stage-atmo"
      aria-hidden="true"
      data-atmo-grain={filmGrain ? 'on' : 'off'}
      data-atmo-rain={rainGlass ? 'on' : 'off'}
      data-atmo-vignette={vignette ? 'on' : 'off'}
      data-atmo-ripple={pointerRipple ? 'on' : 'off'}
    >
      {vignette && <div className="ag-atmo-vignette" />}
      {filmGrain && <div className="ag-atmo-grain" />}
      {rainGlass && <canvas ref={rainCanvasRef} className="ag-atmo-rain" />}
      {pointerRipple && <canvas ref={rippleCanvasRef} className="ag-atmo-ripple" />}
    </div>
  );
}
