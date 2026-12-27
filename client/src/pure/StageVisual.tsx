import { useEffect, useRef } from 'react';
import { readAudioEnergy, readFrequencyBins } from '../audio/energy';
import { VinylRecord } from '../components/VinylRecord';
import { stageTilt } from '../components/tilt';
import type { PlaybackStageMode } from '../personal/uiConfigStore';

export const STAGE_MODE_META: { id: PlaybackStageMode; label: string; desc: string }[] = [
  { id: 'fluid', label: '流体', desc: '悬浮立体封面 + 流体光影' },
  { id: 'spectrum', label: '声波', desc: '实时频谱光环与谐波音浪' },
  { id: 'cassette', label: '磁带', desc: '暗房烟熏玻璃复古磁带机' },
  { id: 'lyrics', label: '歌词', desc: '全舞台沉浸式排版歌词影院' },
  { id: 'vinyl', label: '黑胶', desc: '经典大画幅彩胶旋转唱片' },
];

interface StageVisualProps {
  mode: PlaybackStageMode;
  coverUrl: string;
  fallback: boolean;
  title: string;
  artist: string;
  playing: boolean;
  compact?: boolean;
  onActivate?: () => void;
}

/** Shared glossy cover artwork (with bespoke darkroom sunset sleeve when track has no external cover). */
function CoverArtwork({
  coverUrl,
  fallback,
  title,
  artist,
  compact = false,
}: {
  coverUrl: string;
  fallback: boolean;
  title: string;
  artist: string;
  /** Tiny thumbnail usage (cassette / lyric pill): hide the caption so it never collides with the emblem. */
  compact?: boolean;
}) {
  if (!fallback && coverUrl) {
    return <img src={coverUrl} alt="" className="ag-stage-cover-img" draggable={false} />;
  }
  return (
    <div className={compact ? 'ag-stage-cover-art-fallback is-compact' : 'ag-stage-cover-art-fallback'} aria-hidden="true">
      <span className="ag-art-orb ag-art-orb-a" />
      <span className="ag-art-orb ag-art-orb-b" />
      {/* Single minimalist eclipse + waveform emblem (no nested icon / double ring). */}
      <svg className="ag-art-emblem-svg" viewBox="0 0 120 120" aria-hidden="true">
        <defs>
          <linearGradient id="agEmblemGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffd9ad" />
            <stop offset="0.55" stopColor="#f5a263" />
            <stop offset="1" stopColor="#e26274" />
          </linearGradient>
          <mask id="agEmblemEclipse">
            <rect width="120" height="120" fill="#fff" />
            <circle cx="70" cy="46" r="24" fill="#000" />
          </mask>
        </defs>
        <circle cx="60" cy="52" r="27" fill="url(#agEmblemGrad)" mask="url(#agEmblemEclipse)" opacity="0.95" />
        <g fill="url(#agEmblemGrad)">
          <rect x="24" y="88" width="4" height="8" rx="2" />
          <rect x="33" y="84" width="4" height="16" rx="2" />
          <rect x="42" y="80" width="4" height="24" rx="2" />
          <rect x="51" y="85" width="4" height="14" rx="2" />
          <rect x="60" y="78" width="4" height="28" rx="2" />
          <rect x="69" y="83" width="4" height="18" rx="2" />
          <rect x="78" y="86" width="4" height="12" rx="2" />
          <rect x="87" y="89" width="4" height="6" rx="2" />
        </g>
      </svg>
      {!compact && (
        <div className="ag-art-caption">
          <span>AFTERGLOW</span>
          <small>{artist || title}</small>
        </div>
      )}
    </div>
  );
}

/** Delicate live audio-reactive harmonic wave bar below the Fluid cover card. */
function FluidWaveAccent({ playing }: { playing: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bars = 28;
    const bins = new Uint8Array(64);
    const smooth = new Float32Array(bars);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    const drawFrame = (live: boolean) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || 260;
      const h = canvas.clientHeight || 28;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      if (live) {
        readFrequencyBins(bins, true);
      } else {
        bins.fill(0);
      }

      const rootStyle = getComputedStyle(document.documentElement);
      const c1 = rootStyle.getPropertyValue('--ag-aura-1').trim() || '#f5a263';
      const c2 = rootStyle.getPropertyValue('--ag-aura-2').trim() || '#e26274';

      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, c2);
      grad.addColorStop(0.5, c1);
      grad.addColorStop(1, c2);

      const gap = 5;
      const barW = Math.max(2.5, (w - gap * (bars - 1)) / bars);
      const half = bars / 2;

      for (let i = 0; i < bars; i += 1) {
        const mirrorIdx = Math.floor(Math.abs(i - half + 0.5) * 2.2);
        const raw = live ? (bins[Math.min(63, mirrorIdx + 1)] || 0) / 255 : 0.08;
        const target = live ? Math.max(0.12, Math.pow(raw, 0.85)) : 0.1;
        smooth[i] += (target - smooth[i]) * (live ? 0.24 : 0.18);
        const bh = Math.max(3, smooth[i] * (h - 4));
        const x = i * (barW + gap);
        const y = (h - bh) / 2;
        ctx.fillStyle = grad;
        ctx.globalAlpha = live ? 0.42 + smooth[i] * 0.55 : 0.26;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, bh, barW / 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    if (!playing || reduced) {
      drawFrame(false);
      return;
    }

    let raf = 0;
    const loop = () => {
      drawFrame(true);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  return <canvas ref={canvasRef} className="ag-fluid-wave-canvas" aria-hidden="true" />;
}

/** Real-time Web Audio radial + mirrored bar spectrum around floating cover art. */
function SpectrumStage({
  coverUrl,
  fallback,
  title,
  artist,
  playing,
  onActivate,
}: Omit<StageVisualProps, 'mode' | 'compact'>) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bins = new Uint8Array(64);
    const smooth = new Float32Array(64);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    const render = (live: boolean, t: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = canvas.clientWidth || 340;
      if (canvas.width !== Math.round(size * dpr) || canvas.height !== Math.round(size * dpr)) {
        canvas.width = Math.round(size * dpr);
        canvas.height = Math.round(size * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      if (live) readFrequencyBins(bins, true);
      else bins.fill(0);

      const style = getComputedStyle(document.documentElement);
      const c1 = style.getPropertyValue('--ag-aura-1').trim() || '#f5a263';
      const c2 = style.getPropertyValue('--ag-aura-2').trim() || '#e26274';

      const cx = size / 2;
      const cy = size / 2;
      const innerR = size * 0.34;
      const maxBar = size * 0.145;
      const count = 64;

      // Soft ambient halo ring
      const halo = ctx.createRadialGradient(cx, cy, innerR * 0.86, cx, cy, innerR + maxBar * 1.15);
      halo.addColorStop(0, 'rgba(245, 162, 99, 0.04)');
      halo.addColorStop(0.55, 'rgba(245, 162, 99, 0.16)');
      halo.addColorStop(1, 'rgba(245, 162, 99, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, innerR + maxBar * 1.15, 0, Math.PI * 2);
      ctx.fill();

      const rotOffset = live ? t * 0.00018 : 0;

      for (let i = 0; i < count; i += 1) {
        const binIdx = i < count / 2 ? i : count - 1 - i;
        const raw = live ? (bins[Math.min(63, binIdx * 1 + 1)] || 0) / 255 : 0.08;
        const target = live ? Math.max(0.08, Math.pow(raw, 0.82)) : 0.08;
        smooth[i] += (target - smooth[i]) * (live ? 0.25 : 0.16);

        const angle = (i / count) * Math.PI * 2 - Math.PI / 2 + rotOffset;
        const len = Math.max(4, smooth[i] * maxBar);
        const x0 = cx + Math.cos(angle) * innerR;
        const y0 = cy + Math.sin(angle) * innerR;
        const x1 = cx + Math.cos(angle) * (innerR + len);
        const y1 = cy + Math.sin(angle) * (innerR + len);

        const grad = ctx.createLinearGradient(x0, y0, x1, y1);
        grad.addColorStop(0, c2);
        grad.addColorStop(1, c1);

        ctx.strokeStyle = grad;
        ctx.lineWidth = Math.max(2.2, (size / 340) * 3.1);
        ctx.lineCap = 'round';
        ctx.globalAlpha = live ? 0.45 + smooth[i] * 0.55 : 0.28;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    if (!playing || reduced) {
      render(false, 0);
      return;
    }

    let raf = 0;
    const loop = (now: number) => {
      render(true, now);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  return (
    <div className={playing ? 'ag-spectrum-stage is-playing' : 'ag-spectrum-stage'} data-stage-visual="spectrum">
      <canvas ref={canvasRef} className="ag-spectrum-canvas" aria-hidden="true" />
      <button
        type="button"
        className="ag-spectrum-core ag-tilt-card"
        onClick={onActivate}
        aria-label="声波舞台封面"
        {...stageTilt}
      >
        <CoverArtwork coverUrl={coverUrl} fallback={fallback} title={title} artist={artist} />
        <span className="ag-cover-sheen" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Smoked-glass retro Cassette Tape Deck with spinning reels & glowing amber VU bars. */
function CassetteStage({
  coverUrl,
  fallback,
  title,
  artist,
  playing,
  onActivate,
}: Omit<StageVisualProps, 'mode' | 'compact'>) {
  const vuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = vuRef.current;
    if (!el) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (!playing || reduced) {
      el.style.setProperty('--vu-l', '0.08');
      el.style.setProperty('--vu-r', '0.08');
      return;
    }

    let raf = 0;
    let lastWrite = 0;
    let vuL = 0.2;
    let vuR = 0.2;

    const tick = (now: number) => {
      const e = readAudioEnergy(true);
      const targetL = Math.min(1, e.bass * 0.65 + e.mid * 0.45);
      const targetR = Math.min(1, e.mid * 0.55 + e.treble * 0.55 + e.level * 0.2);
      vuL += (targetL - vuL) * 0.22;
      vuR += (targetR - vuR) * 0.22;
      if (now - lastWrite >= 30) {
        lastWrite = now;
        el.style.setProperty('--vu-l', vuL.toFixed(3));
        el.style.setProperty('--vu-r', vuR.toFixed(3));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const reelSvg = (
    <svg viewBox="0 0 64 64" className="ag-cassette-reel-svg" aria-hidden="true">
      <circle cx="32" cy="32" r="29" fill="rgba(12, 9, 16, 0.72)" stroke="rgba(255, 224, 192, 0.24)" strokeWidth="1.5" />
      <circle cx="32" cy="32" r="22" fill="none" stroke="rgba(245, 162, 99, 0.28)" strokeWidth="4" strokeDasharray="6 4" />
      <circle cx="32" cy="32" r="13" fill="rgba(255, 240, 224, 0.1)" stroke="rgba(255, 236, 214, 0.48)" strokeWidth="1.5" />
      {[0, 60, 120, 180, 240, 300].map((deg) => (
        <rect
          key={deg}
          x="30"
          y="16"
          width="4"
          height="7"
          rx="1.2"
          fill="rgba(255, 238, 220, 0.85)"
          transform={`rotate(${deg} 32 32)`}
        />
      ))}
      <circle cx="32" cy="32" r="5" fill="#0d0a12" stroke="rgba(255, 236, 214, 0.42)" strokeWidth="1.2" />
    </svg>
  );

  return (
    <div
      className={playing ? 'ag-cassette-deck ag-tilt-card is-playing' : 'ag-cassette-deck ag-tilt-card'}
      data-stage-visual="cassette"
      onClick={onActivate}
      role="button"
      tabIndex={0}
      aria-label="复古磁带机"
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onActivate?.();
        }
      }}
      {...stageTilt}
    >
      <span className="ag-cassette-glass-glare" aria-hidden="true" />
      <span className="ag-cassette-screw tl" aria-hidden="true" />
      <span className="ag-cassette-screw tr" aria-hidden="true" />
      <span className="ag-cassette-screw bl" aria-hidden="true" />
      <span className="ag-cassette-screw br" aria-hidden="true" />

      <div className="ag-cassette-header">
        <span className="ag-cassette-badge">AFTERGLOW · TYPE II</span>
        <span className="ag-cassette-spec">C-90 · {playing ? 'PLAYING' : 'PAUSED'}</span>
      </div>

      <div className="ag-cassette-window">
        <div className="ag-cassette-reel left">{reelSvg}</div>
        <div className="ag-cassette-label-slot">
          <div className="ag-cassette-thumb">
            <CoverArtwork compact coverUrl={coverUrl} fallback={fallback} title={title} artist={artist} />
          </div>
          <div className="ag-cassette-meta">
            <strong>{title}</strong>
            <small>{artist}</small>
          </div>
        </div>
        <div className="ag-cassette-reel right">{reelSvg}</div>
      </div>

      <div ref={vuRef} className="ag-cassette-vu" aria-hidden="true">
        <div className="ag-vu-row">
          <span className="ag-vu-ch">L</span>
          <div className="ag-vu-track">
            <span className="ag-vu-fill ag-vu-fill-l" />
          </div>
        </div>
        <div className="ag-vu-row">
          <span className="ag-vu-ch">R</span>
          <div className="ag-vu-track">
            <span className="ag-vu-fill ag-vu-fill-r" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Main 5-mode Stage Visual component for Pure Mode. */
export function StageVisual({
  mode,
  coverUrl,
  fallback,
  title,
  artist,
  playing,
  compact = false,
  onActivate,
}: StageVisualProps) {
  if (mode === 'vinyl') {
    return (
      <div className="ag-stage-vinyl-wrap" data-stage-visual="vinyl">
        <VinylRecord
          src={fallback ? '/icons/icon-512.png' : coverUrl}
          fallback={fallback}
          playing={playing}
          size={compact ? 'md' : 'lg'}
          showTonearm
          onClick={onActivate}
        />
      </div>
    );
  }

  if (mode === 'spectrum') {
    return (
      <SpectrumStage
        coverUrl={coverUrl}
        fallback={fallback}
        title={title}
        artist={artist}
        playing={playing}
        onActivate={onActivate}
      />
    );
  }

  if (mode === 'cassette') {
    return (
      <CassetteStage
        coverUrl={coverUrl}
        fallback={fallback}
        title={title}
        artist={artist}
        playing={playing}
        onActivate={onActivate}
      />
    );
  }

  if (mode === 'lyrics') {
    return (
      <div className="ag-lyrics-cinema-pill" data-stage-visual="lyrics">
        <div className="ag-lyrics-pill-thumb">
          <CoverArtwork compact coverUrl={coverUrl} fallback={fallback} title={title} artist={artist} />
        </div>
        <div className="ag-lyrics-pill-meta">
          <strong>{title}</strong>
          <small>{artist}</small>
        </div>
        <span className={playing ? 'ag-lyrics-pill-eq is-playing' : 'ag-lyrics-pill-eq'} aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </div>
    );
  }

  // Default: 'fluid' — floating glossy album cover card with 3D perspective tilt + subtle audio wave accent
  return (
    <div className={playing ? 'ag-fluid-stage is-playing' : 'ag-fluid-stage'} data-stage-visual="fluid">
      <button
        type="button"
        className="ag-fluid-cover-card ag-tilt-card"
        onClick={onActivate}
        aria-label="流体光影封面"
        {...stageTilt}
      >
        <CoverArtwork coverUrl={coverUrl} fallback={fallback} title={title} artist={artist} />
        <span className="ag-cover-sheen" aria-hidden="true" />
        <span className="ag-cover-rim" aria-hidden="true" />
      </button>
      <FluidWaveAccent playing={playing} />
    </div>
  );
}

/** Compact floating glossy cover for Desktop Split-View (follows stageMode, defaults to glossy fluid cover). */
export function SplitStageCover({
  mode,
  coverUrl,
  fallback,
  title,
  artist,
  playing,
}: {
  mode: PlaybackStageMode;
  coverUrl: string;
  fallback: boolean;
  title: string;
  artist: string;
  playing: boolean;
}) {
  if (mode === 'vinyl') {
    return (
      <div className={playing ? 'ag-split-disc ag-split-picture is-playing' : 'ag-split-disc ag-split-picture'}>
        <VinylRecord
          src={fallback ? '/icons/icon-512.png' : coverUrl}
          fallback={fallback}
          playing={playing}
          size="md"
          showTonearm={false}
        />
      </div>
    );
  }

  return (
    <div
      className={playing ? 'ag-split-fluid-cover ag-tilt-card is-playing' : 'ag-split-fluid-cover ag-tilt-card'}
      {...stageTilt}
    >
      <CoverArtwork coverUrl={coverUrl} fallback={fallback} title={title} artist={artist} />
      <span className="ag-cover-sheen" aria-hidden="true" />
      <span className="ag-cover-rim" aria-hidden="true" />
    </div>
  );
}
