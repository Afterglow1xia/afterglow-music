import { useEffect, useRef } from 'react';
import { readAudioEnergy } from '../audio/energy';
import { ALBUM_PALETTE_EVENT } from '../personal/colorEngine';
import type { PureBackdropMode } from '../personal/uiConfigStore';

interface FluidMeshBgProps {
  playing: boolean;
  coverUrl?: string;
  backdropMode?: PureBackdropMode;
}

/**
 * BIB-36 · Album-Driven Optical Aurora + Optional 「唱片柔焦」 Blurred Cover Backdrop
 * - Aurora mode (default): Base #0B0C14 + 3 mix-blend-mode: screen orbs driven by --ag-album-primary/secondary/core + relaxed vignette (0.50) + 0.03 film grain
 * - Blurred-cover mode (唱片柔焦): Real album artwork at scale(1.28) blur(56px) saturate(1.28) brightness(0.42) behind subtle dusk veil + vignette + grain
 */
export function FluidMeshBg({ playing, coverUrl, backdropMode = 'aurora' }: FluidMeshBgProps) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const syncColors = () => {
      const rootStyle = getComputedStyle(document.documentElement);
      const p1 = rootStyle.getPropertyValue('--ag-album-primary').trim() || '#c86d42';
      const p2 = rootStyle.getPropertyValue('--ag-album-secondary').trim() || '#2a4d7a';
      const p3 = rootStyle.getPropertyValue('--ag-album-core').trim() || '#b84a62';
      el.style.setProperty('--mesh-orb-1', p1);
      el.style.setProperty('--mesh-orb-2', p2);
      el.style.setProperty('--mesh-orb-3', p3);
    };
    syncColors();
    const timer = window.setTimeout(syncColors, 120);
    window.addEventListener(ALBUM_PALETTE_EVENT, syncColors);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(ALBUM_PALETTE_EVENT, syncColors);
    };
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

  const isBlurredCover = backdropMode === 'blurred-cover' && Boolean(coverUrl);

  return (
    <div
      ref={hostRef}
      className={`ag-fluid-mesh ${playing ? 'is-playing' : ''} ${isBlurredCover ? 'is-blurred-cover' : 'is-aurora'}`}
      data-pure-backdrop={isBlurredCover ? 'blurred-cover' : 'aurora'}
      aria-hidden="true"
    >
      {isBlurredCover && coverUrl ? (
        <>
          <div
            className="ag-fluid-mesh-blurred-cover"
            style={{ backgroundImage: `url("${coverUrl}")` }}
          />
          <div className="ag-fluid-mesh-cover-veil" />
        </>
      ) : (
        coverUrl && (
          <div
            className="ag-fluid-mesh-cover-bleed"
            style={{ backgroundImage: `url("${coverUrl}")` }}
          />
        )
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
