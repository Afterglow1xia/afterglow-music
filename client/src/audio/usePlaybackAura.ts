import { useEffect } from 'react';
import { useCoverArt } from '../covers/useCoverArt';
import { applyPalette, DEFAULT_PALETTE, extractCoverPalette } from '../covers/palette';
import { usePlayer } from '../player';
import { publishEnergyVars, readAudioEnergy, unlockAudioGraph } from './energy';

/** 把封面主色和频谱能量写到根节点，供播放条、纯享页和氛围光共用。 */
export function usePlaybackAura(): void {
  const player = usePlayer();
  const item = player.item;
  const art = useCoverArt(
    item ? { source: item.source, trackId: item.sourceTrackId, title: item.title, artist: item.artist } : null,
  );

  useEffect(() => {
    applyPalette(DEFAULT_PALETTE);
  }, []);

  useEffect(() => {
    let stop = false;
    void extractCoverPalette(art.url, art.fallback || !item).then((palette) => {
      if (!stop) applyPalette(palette);
    });
    return () => {
      stop = true;
    };
  }, [art.url, art.fallback, item]);

  useEffect(() => {
    const unlock = () => unlockAudioGraph();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    let frame = 0;
    let last = 0;
    const playing = player.status === 'playing';
    if (!playing) {
      publishEnergyVars(readAudioEnergy(false));
      return;
    }
    const tick = (now: number) => {
      if (now - last > 32) {
        publishEnergyVars(readAudioEnergy(true));
        last = now;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [player.status]);
}
