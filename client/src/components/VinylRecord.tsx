import { useEffect, useRef, useState } from 'react';

interface Props {
  src: string;
  fallback: boolean;
  playing: boolean;
  size: 'mini' | 'md' | 'lg' | 'compact' | 'large' | 'pure';
  showTonearm?: boolean;
  onClick?: () => void;
}

/** 彩胶唱片（Picture-Disc）：当前歌曲专辑图铺满约 78% 盘面，外圈留黑曜石沟槽边，叠加微沟槽、斜向高光与金属中心轴。 */
export function VinylRecord({ src, fallback, playing, size, showTonearm, onClick }: Props) {
  const rotor = useRef<HTMLSpanElement>(null);
  const angle = useRef(0);
  const playingRef = useRef(playing);
  const prevPlaying = useRef(playing);
  playingRef.current = playing;
  // 没有专辑图时用 Afterglow 默认图标铺满彩胶盘面
  const artSrc = fallback || !src ? '/icons/icon-512.png' : src;
  const [shown, setShown] = useState(artSrc);
  const [clear, setClear] = useState(true);
  const [ripple, setRipple] = useState(false);

  const armVisible = showTonearm ?? (size !== 'mini' && size !== 'compact');
  const picture = size !== 'mini' && size !== 'compact';

  useEffect(() => {
    if (artSrc === shown) return;
    setClear(false);
    const timer = window.setTimeout(() => {
      setShown(artSrc);
      setClear(true);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [artSrc, shown]);

  useEffect(() => {
    if (playing && !prevPlaying.current) {
      setRipple(true);
      const t = window.setTimeout(() => setRipple(false), 900);
      prevPlaying.current = playing;
      return () => window.clearTimeout(t);
    }
    prevPlaying.current = playing;
    return undefined;
  }, [playing]);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reduced.matches) return;
    if (!playing && angle.current === 0) return;

    let frame = 0;
    let last = performance.now();
    let coast: { start: number } | null = playing ? null : { start: last };
    const degPerMs = 360 / 15000;

    const tick = (now: number) => {
      const dt = Math.min(48, now - last);
      last = now;
      if (playingRef.current) {
        angle.current = (angle.current + dt * degPerMs) % 360;
        coast = null;
        if (rotor.current) rotor.current.style.transform = `rotate(${angle.current}deg)`;
        frame = requestAnimationFrame(tick);
      } else {
        if (!coast) coast = { start: now };
        const t = Math.min(1, (now - coast.start) / 620);
        const velocity = degPerMs * (1 - t) * (1 - t);
        angle.current = (angle.current + dt * velocity) % 360;
        if (rotor.current) rotor.current.style.transform = `rotate(${angle.current}deg)`;
        if (t < 1) {
          frame = requestAnimationFrame(tick);
        }
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  return (
    <div className={`vinyl-deck vinyl-deck-${size}${playing ? ' is-playing' : ''}${picture ? ' is-picture-disc' : ''}`}>
      <button
        type="button"
        className={`vinyl-stage vinyl-${size}${fallback ? '' : ' has-cover'}${picture ? ' vinyl-picture' : ''}`}
        onClick={onClick}
        aria-label="黑胶唱片，点击切换歌词或控制"
      >
        <span className="vinyl-platter-rim" aria-hidden="true" />
        {ripple && <span className="vinyl-drop-ripple" aria-hidden="true" />}
        <span className="vinyl-rotor" ref={rotor} data-vinyl-rotor>
          <span className="vinyl-grooves" aria-hidden="true" />
          <span className="vinyl-label">
            <img src={shown} alt="" className={fallback ? 'cover-fallback' : undefined} style={{ opacity: clear ? 1 : 0 }} />
            {picture && <span className="vinyl-picture-grooves" aria-hidden="true" />}
            {picture && <span className="vinyl-picture-sheen" aria-hidden="true" />}
            <span className="vinyl-label-ring" aria-hidden="true" />
          </span>
          {picture && <span className="vinyl-spindle" aria-hidden="true" />}
          <span className="vinyl-hole" aria-hidden="true" />
        </span>
        <span className="vinyl-gloss" aria-hidden="true" />
      </button>

      {armVisible && (
        <div className={playing ? 'vinyl-tonearm is-engaged' : 'vinyl-tonearm'} aria-hidden="true">
          <span className="vinyl-arm-base">
            <span className="vinyl-arm-pivot" />
          </span>
          <span className="vinyl-arm-wand">
            <span className="vinyl-arm-headshell">
              <span className="vinyl-arm-stylus">
                {ripple && (
                  <>
                    <span className="vinyl-stylus-ripple" aria-hidden="true" />
                    <span className="vinyl-stylus-ripple ring-2" aria-hidden="true" />
                  </>
                )}
              </span>
            </span>
          </span>
        </div>
      )}
    </div>
  );
}
