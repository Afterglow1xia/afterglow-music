import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { readAudioEnergy } from '../audio/energy';
import { formatClock } from '../format';

export interface WaveMarker {
  id: string;
  time: number;
  note: string;
  lyric?: string;
}

interface Props {
  current: number;
  duration: number;
  onSeek: (time: number) => void;
  playing?: boolean;
  compact?: boolean;
  markers?: WaveMarker[];
  activeMarkerId?: string | null;
  loopA?: number | null;
  loopB?: number | null;
  /** 播放栏专用：雾化玻璃滑动杆（细玻璃轨道 + 玻璃滑块 + 玻璃后的轻水波） */
  glass?: boolean;
}

interface WaveLayer {
  amp: number;
  wavelength: number;
  harm: number;
  phaseShift: number;
  speed: number;
  sway: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const rgbMatch = hex.match(/rgba?\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
  const raw = hex.replace('#', '').trim();
  const full = raw.length === 3 ? raw.split('').map((ch) => ch + ch).join('') : raw;
  const n = Number.parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(n)) return [244, 162, 97];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgba(rgb: [number, number, number], alpha: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

function sampleWave(x: number, amp: number, wavelength: number, harm: number, phase: number): number {
  const t = (x / Math.max(24, wavelength)) * Math.PI * 2;
  return Math.sin(t + phase) * amp + Math.sin(t * harm + phase * 1.27) * amp * 0.28;
}

function traceCrest(
  ctx: CanvasRenderingContext2D,
  width: number,
  mid: number,
  amp: number,
  wavelength: number,
  harm: number,
  phase: number,
): void {
  const step = 2;
  ctx.beginPath();
  ctx.moveTo(0, mid + sampleWave(0, amp, wavelength, harm, phase));
  for (let x = step; x < width; x += step) {
    ctx.lineTo(x, mid + sampleWave(x, amp, wavelength, harm, phase));
  }
  ctx.lineTo(width, mid + sampleWave(width, amp, wavelength, harm, phase));
}

function fillRibbon(
  ctx: CanvasRenderingContext2D,
  width: number,
  mid: number,
  amp: number,
  depth: number,
  wavelength: number,
  harm: number,
  phase: number,
): void {
  const step = 2;
  ctx.beginPath();
  ctx.moveTo(0, mid + sampleWave(0, amp, wavelength, harm, phase));
  for (let x = step; x < width; x += step) {
    ctx.lineTo(x, mid + sampleWave(x, amp, wavelength, harm, phase));
  }
  ctx.lineTo(width, mid + sampleWave(width, amp, wavelength, harm, phase));
  for (let x = width; x >= 0; x -= step) {
    ctx.lineTo(x, mid + depth + sampleWave(x, amp * 0.42, wavelength, harm, phase + 0.55));
  }
  ctx.closePath();
  ctx.fill();
}

export function WaveSeek({
  current,
  duration,
  onSeek,
  playing = false,
  compact = false,
  markers = [],
  activeMarkerId = null,
  loopA = null,
  loopB = null,
  glass = false,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const hoverX = useRef<number | null>(null);
  const currentRef = useRef(current);
  const durationRef = useRef(duration);
  const playingRef = useRef(playing);
  const glassRef = useRef(glass);
  const [preview, setPreview] = useState<{ x: number; time: number } | null>(null);
  currentRef.current = current;
  durationRef.current = duration;
  playingRef.current = playing;
  glassRef.current = glass;

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frame = 0;
    let width = wrap.clientWidth;
    let height = wrap.clientHeight;
    let amp = glass ? 0.18 : compact ? 2.6 : 4.8;
    let glow = 0.28;
    let bass = 0.22;
    const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    let amber: [number, number, number] = [244, 162, 97];
    let rose: [number, number, number] = [231, 111, 81];

    const refreshColors = () => {
      const styles = getComputedStyle(document.documentElement);
      const a1 = styles.getPropertyValue('--ag-accent').trim() || styles.getPropertyValue('--ag-album-primary').trim() || styles.getPropertyValue('--ag-aura-1').trim() || '#f4a261';
      const a2 = styles.getPropertyValue('--ag-album-horizon-b').trim() || styles.getPropertyValue('--ag-aura-2').trim() || a1;
      amber = hexToRgb(a1);
      rose = hexToRgb(a2);
    };
    refreshColors();

    const mo = new MutationObserver(refreshColors);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-ag-album-sync', 'data-ag-color-mode'] });

    const syncSize = () => {
      width = wrap.clientWidth;
      height = wrap.clientHeight;
    };
    const ro = new ResizeObserver(syncSize);
    ro.observe(wrap);

    // 雾化玻璃滑动杆：轨道与滑块由 DOM/CSS 画，画布只负责玻璃后面的轻水波和已播放的低饱和淡染。
    let dark = false;
    const readMode = () => {
      dark = document.documentElement.dataset.agColorMode !== 'light';
    };
    readMode();
    const moGlass = new MutationObserver(readMode);
    moGlass.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ag-color-mode'] });

    const drawGlass = (now: number, ratio: number) => {
      const pixelW = Math.floor(width * ratio);
      const pixelH = Math.floor(height * ratio);
      if (canvas.width !== pixelW || canvas.height !== pixelH) {
        canvas.width = pixelW;
        canvas.height = pixelH;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        canvas.style.position = 'absolute';
        canvas.style.left = '0';
        canvas.style.top = '0';
        canvas.style.pointerEvents = 'none';
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.shadowBlur = 0;

      const reduced = reducedQuery.matches;
      const live = playingRef.current;
      const energy = readAudioEnergy(live);
      bass = lerp(bass, live ? energy.bass : 0, reduced ? 1 : 0.06);
      // 静止 / 暂停：几乎平直；播放时随音乐轻轻起伏，幅度限制在玻璃轨道内
      const cap = Math.max(0.3, Math.min(height * 0.5 - 1.6, compact ? 0.6 : 1.4));
      const target = live ? Math.min(cap, (compact ? 0.9 : 1.3) + bass * (compact ? 0.9 : 1.5) + energy.level * 0.7) : 0.18;
      amp = lerp(amp, target, reduced ? 1 : 0.06);

      const durationNow = durationRef.current;
      const progress = durationNow > 0 ? Math.min(1, Math.max(0, currentRef.current / durationNow)) : 0;
      const playX = progress * width;
      const mid = height / 2;
      const t = reduced ? 0 : now / 1000;
      const wavelength = compact ? 64 : 118;
      const phase = t * 0.9;
      const yAt = (x: number, a: number, ph: number) =>
        mid + Math.sin((x / wavelength) * Math.PI * 2 + ph) * a + Math.sin((x / (wavelength * 0.53)) * Math.PI * 2 - ph * 0.7) * a * 0.22;

      const crest = (a: number, ph: number, dy: number) => {
        ctx.beginPath();
        ctx.moveTo(0, yAt(0, a, ph) + dy);
        for (let x = 2; x < width; x += 2) ctx.lineTo(x, yAt(x, a, ph) + dy);
        ctx.lineTo(width, yAt(width, a, ph) + dy);
      };

      // 已播放段：低饱和主色渐变（.35 → .70），带一层很柔的外发光
      const radius = height / 2;
      const rodPath = () => {
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') ctx.roundRect(0, 0, width, height, radius);
        else ctx.rect(0, 0, width, height);
      };
      ctx.save();
      rodPath();
      ctx.clip();
      if (playX > 0.5) {
        const played = ctx.createLinearGradient(0, 0, Math.max(1, playX), 0);
        played.addColorStop(0, rgba(amber, 0.35));
        played.addColorStop(1, rgba(amber, 0.7));
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, playX, height);
        ctx.clip();
        ctx.shadowColor = rgba(amber, 0.28);
        ctx.shadowBlur = 8;
        ctx.fillStyle = played;
        ctx.fillRect(0, 0, playX, height);
        ctx.restore();
        ctx.shadowBlur = 0;
      }

      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      // 玻璃里的轻水波：透明度约 .35
      if (live && amp > 0.4) {
        crest(amp * 0.62, -phase * 0.8 + 1.9, 0.4);
        ctx.strokeStyle = rgba(amber, 0.24);
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      crest(amp, phase, 0);
      ctx.strokeStyle = 'rgba(52, 56, 68, 0.32)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      if (playX > 0.5) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, playX, height);
        ctx.clip();
        crest(amp, phase, 0);
        ctx.strokeStyle = rgba(amber, 0.55);
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    };

    const draw = (now: number) => {
      if (width < 2 || height < 2) {
        syncSize();
        frame = requestAnimationFrame(draw);
        return;
      }
      const ratio = Math.min(2.5, window.devicePixelRatio || 1);
      // Give the progress bead and its halo room beyond the original track
      // without changing the wave geometry or the pointer interaction area.
      const beadPadding = compact ? 0 : 10;
      const pixelW = Math.floor(width * ratio);
      const pixelH = Math.floor((height + beadPadding * 2) * ratio);
      if (canvas.width !== pixelW || canvas.height !== pixelH) {
        canvas.width = pixelW;
        canvas.height = pixelH;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height + beadPadding * 2}px`;
        if (!compact) {
          canvas.style.position = 'absolute';
          canvas.style.left = '0';
          canvas.style.top = `-${beadPadding}px`;
          canvas.style.pointerEvents = 'none';
        }
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, beadPadding * ratio);
      ctx.clearRect(0, -beadPadding, width, height + beadPadding * 2);

      if (glassRef.current) {
        drawGlass(now, ratio);
        frame = requestAnimationFrame(draw);
        return;
      }
      const reduced = reducedQuery.matches;
      const livePlaying = playingRef.current;
      const energy = readAudioEnergy(livePlaying);
      bass = lerp(bass, livePlaying ? energy.bass : 0.08, reduced ? 1 : 0.08);
      const room = Math.max(2.8, height * 0.38);
      const targetAmp = livePlaying
        ? Math.min(room, (compact ? 3.6 : 6.6) + bass * (compact ? 2.4 : 4.2) + energy.level * (compact ? 1.0 : 1.8))
        : compact ? 1.25 : 1.85;
      const targetGlow = livePlaying ? 0.48 + energy.level * 0.42 + bass * 0.2 : 0.22;
      amp = lerp(amp, targetAmp, reduced ? 1 : 0.07);
      glow = lerp(glow, targetGlow, reduced ? 1 : 0.09);

      const pearl: [number, number, number] = [255, 240, 224];
      const violet: [number, number, number] = [148, 130, 198];
      const durationNow = durationRef.current;
      const progress = durationNow > 0 ? Math.min(1, currentRef.current / durationNow) : 0;
      const playX = progress * width;
      const mid = height * 0.52;
      const t = now / 1000;
      const layers: WaveLayer[] = compact
        ? [
            { amp: amp * 0.7, wavelength: 46, harm: 1.7, phaseShift: 1.35, speed: 0.78, sway: 0.95 },
            { amp, wavelength: 62, harm: 1.95, phaseShift: 0, speed: 1.08, sway: 1.2 },
          ]
        : [
            { amp: amp * 0.58, wavelength: 78, harm: 1.62, phaseShift: 1.7, speed: 0.66, sway: 0.88 },
            { amp: amp * 0.82, wavelength: 104, harm: 1.84, phaseShift: 0.65, speed: 0.9, sway: 1.08 },
            { amp, wavelength: 128, harm: 2.02, phaseShift: 0, speed: 1.14, sway: 1.26 },
          ];

      const phaseOf = (layer: WaveLayer) => {
        if (reduced) return layer.phaseShift;
        const flow = t * layer.speed;
        const backForth = Math.sin(t * 0.58 + layer.phaseShift) * layer.sway;
        return flow + backForth + layer.phaseShift;
      };

      const paintSide = (played: boolean) => {
        layers.forEach((layer, index) => {
          const phase = phaseOf(layer);
          const isMain = index === layers.length - 1;
          const depth = (compact ? 6.2 : 10) + layer.amp * 0.4;
          if (played) {
            const fill = ctx.createLinearGradient(0, mid - amp, width, mid + depth + amp);
            fill.addColorStop(0, rgba(amber, isMain ? 0.52 + glow * 0.24 : 0.2));
            fill.addColorStop(0.55, rgba(rose, isMain ? 0.34 + glow * 0.16 : 0.12));
            fill.addColorStop(1, rgba(violet, isMain ? 0.14 : 0.05));
            ctx.fillStyle = fill;
            fillRibbon(ctx, width, mid, layer.amp, depth, layer.wavelength, layer.harm, phase);

            const crestGrad = ctx.createLinearGradient(0, 0, Math.max(24, playX), 0);
            crestGrad.addColorStop(0, rgba(amber, isMain ? 0.96 : 0.54));
            crestGrad.addColorStop(0.65, rgba(rose, isMain ? 0.94 : 0.5));
            crestGrad.addColorStop(1, rgba(pearl, isMain ? 0.98 : 0.62));
            ctx.strokeStyle = crestGrad;
            ctx.lineWidth = isMain ? 2.1 : 1.25;
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            ctx.shadowColor = rgba(amber, 0.55 + glow * 0.28);
            ctx.shadowBlur = isMain ? 10 + glow * 9 : 0;
            traceCrest(ctx, width, mid, layer.amp, layer.wavelength, layer.harm, phase);
            ctx.stroke();
            if (isMain) {
              ctx.shadowBlur = 0;
              ctx.strokeStyle = `rgba(255, 248, 240, ${0.46 + glow * 0.28})`;
              ctx.lineWidth = 1.25;
              traceCrest(ctx, width, mid - 0.7, layer.amp * 0.92, layer.wavelength, layer.harm, phase + 0.08);
              ctx.stroke();
            }
          } else {
            ctx.shadowBlur = 0;
            const idleFill = ctx.createLinearGradient(0, 0, width, 0);
            idleFill.addColorStop(0, rgba(amber, isMain ? 0.08 : 0.04));
            idleFill.addColorStop(0.5, rgba(amber, isMain ? 0.11 : 0.05));
            idleFill.addColorStop(1, rgba(amber, isMain ? 0.06 : 0.03));
            ctx.fillStyle = idleFill;
            fillRibbon(ctx, width, mid, layer.amp * 0.78, depth * 0.78, layer.wavelength, layer.harm, phase);

            const idleStroke = ctx.createLinearGradient(0, 0, width, 0);
            idleStroke.addColorStop(0, rgba(amber, isMain ? 0.18 : 0.09));
            idleStroke.addColorStop(0.5, rgba(amber, isMain ? 0.22 : 0.11));
            idleStroke.addColorStop(1, rgba(amber, isMain ? 0.16 : 0.08));
            ctx.strokeStyle = idleStroke;
            ctx.lineWidth = isMain ? 1.45 : 1.0;
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            traceCrest(ctx, width, mid, layer.amp * 0.78, layer.wavelength, layer.harm, phase);
            ctx.stroke();
          }
        });
        ctx.shadowBlur = 0;
      };

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, Math.max(0, playX), height);
      ctx.clip();
      paintSide(true);
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.rect(playX, 0, Math.max(0, width - playX), height);
      ctx.clip();
      paintSide(false);
      ctx.restore();

      if (durationNow > 0) {
        const main = layers[layers.length - 1];
        const dropY = mid + sampleWave(playX, main.amp, main.wavelength, main.harm, phaseOf(main));
        const radius = compact ? 3.2 : 4.4;
        ctx.beginPath();
        ctx.fillStyle = rgba(amber, 0.34 + glow * 0.3);
        ctx.arc(playX, dropY, radius + 3.6, 0, Math.PI * 2);
        ctx.fill();
        const bead = ctx.createRadialGradient(playX - 1, dropY - 1.2, 0.4, playX, dropY, radius);
        bead.addColorStop(0, '#fff8f0');
        bead.addColorStop(0.42, rgba(amber, 0.98));
        bead.addColorStop(1, rgba(rose, 0.92));
        ctx.beginPath();
        ctx.fillStyle = bead;
        ctx.arc(playX, dropY, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      if (hoverX.current !== null && durationNow > 0) {
        const hx = Math.max(1, Math.min(width - 1, hoverX.current));
        const main = layers[layers.length - 1];
        const hy = mid + sampleWave(hx, main.amp * 0.85, main.wavelength, main.harm, phaseOf(main));
        ctx.beginPath();
        ctx.fillStyle = 'rgba(255, 244, 232, 0.92)';
        ctx.arc(hx, hy, compact ? 2.4 : 3.0, 0, Math.PI * 2);
        ctx.fill();
      }

      frame = requestAnimationFrame(draw);
    };

    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      mo.disconnect();
      moGlass.disconnect();
    };
  }, [compact]);

  function timeAt(clientX: number): { x: number; time: number } {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return { x: 0, time: 0 };
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const ratio = x / rect.width;
    return { x, time: duration > 0 ? ratio * duration : 0 };
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (duration <= 0) return;
    dragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    const next = timeAt(event.clientX);
    hoverX.current = next.x;
    setPreview(next);
    onSeek(next.time);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const next = timeAt(event.clientX);
    hoverX.current = next.x;
    setPreview(next);
    if (dragging.current) onSeek(next.time);
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    if (!dragging.current) return;
    dragging.current = false;
    const next = timeAt(event.clientX);
    onSeek(next.time);
    if (event.pointerType !== 'mouse') {
      hoverX.current = null;
      setPreview(null);
    }
  }

  function onPointerLeave() {
    if (dragging.current) return;
    hoverX.current = null;
    setPreview(null);
  }

  return (
    <div className={(compact ? 'wave-seek compact' : 'wave-seek') + (glass ? ' glass' : '')}>
      {!compact && <span className="time">{formatClock(current)}</span>}
      <div
        ref={wrapRef}
        className={preview ? 'wave-track hot' : 'wave-track'}
        role="slider"
        tabIndex={0}
        aria-label="播放进度"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration || 0)}
        aria-valuenow={Math.round(current)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerLeave}
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight') onSeek(Math.min(duration, current + 5));
          if (event.key === 'ArrowLeft') onSeek(Math.max(0, current - 5));
        }}
      >
        <canvas ref={canvasRef} aria-hidden="true" />
        {glass && duration > 0 && (
          <span
            className={preview ? 'wave-glass-thumb hot' : 'wave-glass-thumb'}
            aria-hidden="true"
            style={{ left: `${Math.min(100, Math.max(0, (current / duration) * 100))}%` }}
          />
        )}
        {duration > 0 && loopA !== null && (
          <div className="wave-ab-layer" aria-hidden="true">
            {loopB !== null && loopB > loopA + 0.5 && (
              <span
                className="wave-ab-range"
                data-ab-range="active"
                style={{
                  left: `${Math.max(0, Math.min(100, (loopA / duration) * 100))}%`,
                  width: `${Math.max(1, Math.min(100, ((loopB - loopA) / duration) * 100))}%`,
                }}
              />
            )}
            <span
              className="wave-ab-marker mark-a"
              data-ab-marker="A"
              style={{ left: `${Math.max(1, Math.min(99, (loopA / duration) * 100))}%` }}
            >
              A
            </span>
            {loopB !== null && loopB > loopA + 0.5 && (
              <span
                className="wave-ab-marker mark-b"
                data-ab-marker="B"
                style={{ left: `${Math.max(1, Math.min(99, (loopB / duration) * 100))}%` }}
              >
                B
              </span>
            )}
          </div>
        )}
        {duration > 0 && markers.length > 0 && (
          <div className="wave-stars" aria-hidden="true">
            {markers.map((m) => {
              const pct = Math.max(2, Math.min(98, (m.time / duration) * 100));
              const isBloom = activeMarkerId === m.id;
              return (
                <span
                  key={m.id}
                  className={isBloom ? 'wave-star bloom' : 'wave-star'}
                  style={{ left: `${pct}%` }}
                />
              );
            })}
          </div>
        )}
        {preview && duration > 0 && (
          <span className="wave-preview" style={{ left: preview.x }}>
            {formatClock(preview.time)}
          </span>
        )}
      </div>
      {!compact && <span className="time">{formatClock(duration)}</span>}
    </div>
  );
}
