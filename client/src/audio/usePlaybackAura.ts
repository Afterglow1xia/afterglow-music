import { useEffect } from 'react';
import { usePlayer } from '../player';
import { publishEnergyVars, readAudioEnergy, unlockAudioGraph } from './energy';

/** 把实时音频频谱能量写到根节点，供播放条、纯享页和氛围光共用。（封面配色已由 CoverAlchemySync + applyUnifiedPalette 统一管理） */
export function usePlaybackAura(): void {
  const player = usePlayer();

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
