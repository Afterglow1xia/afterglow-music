import { useEffect, useRef } from 'react';
import { readAudioEnergy } from '../audio/energy';

interface FluidMeshBgProps {
  playing: boolean;
  coverUrl?: string;
}

/**
 * Apple Music-inspired GPU-composited Fluid Mesh Gradient background.
 * Driven by extracted cover colors (--ag-aura-1, --ag-aura-2, --ag-aura-3)
 * and live audio bass/energy while playing; cleanly stops rAF when paused.
 */
export function FluidMeshBg({ playing, coverUrl }: FluidMeshBgProps) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const reset = () => {
      el.style.setProperty('--mesh-bass', '0.16');
      el.style.setProperty('--mesh-energy', '0.16');
      el.style.setProperty('--mesh-scale', '1');
      el.style.setProperty('--mesh-glow', '0.58');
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
      smoothBass += (e.bass - smoothBass) * 0.14;
      smoothLevel += (e.level - smoothLevel) * 0.12;

      if (now - lastWrite >= 33) {
        lastWrite = now;
        const scale = 1 + smoothBass * 0.13 + smoothLevel * 0.05;
        const glow = Math.min(1, 0.56 + smoothLevel * 0.44 + smoothBass * 0.22);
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
        <span className="ag-mesh-orb ag-mesh-orb-4" />
      </div>
      <div className="ag-fluid-mesh-ribbon" />
      <div className="ag-fluid-mesh-vignette" />
    </div>
  );
}
