import { useEffect, useMemo, useRef } from 'react';
import type { LyricLine } from '../../../shared/types';
import { splitLyricPhrases } from './phraseTokenizer';
import { transliterationFor } from './transliterate';

export type MvShot = 'dollySplit' | 'pivot90' | 'diagonal' | 'zdepth';

const SHOTS: readonly MvShot[] = ['dollySplit', 'pivot90', 'diagonal', 'zdepth'];

export function pickShot(lineIndex: number): MvShot {
  const safe = Math.max(0, lineIndex);
  return SHOTS[safe % 4];
}

function pad2(n: number): string {
  return String(Math.max(1, n)).padStart(2, '0');
}

export interface ChoreographyStageProps {
  lines: LyricLine[];
  active: number;
  now: number;
  playing: boolean;
  showTranslation: boolean;
  showRomanization: boolean;
  fontStyle: string;
  onSeek: (time: number) => void;
}

/**
 * BIB-35 · 4-Shot MV Camera Choreography Stage (Default Pure Mode View)
 * Renders ONLY prev (exiting / vertical-margin echo), active (MV hero with
 * smart tokenized phrase blocks & 60fps feathered karaoke sweep), and next
 * (minimal 1-line whisper preview) inside a virtual 3D camera rig.
 */
export function ChoreographyStage({
  lines,
  active,
  now,
  playing,
  showTranslation,
  showRomanization,
  fontStyle,
  onSeek,
}: ChoreographyStageProps) {
  const safeActive = Math.max(0, Math.min(lines.length - 1, active));
  const activeLine = lines[safeActive];
  const prevLine = safeActive > 0 ? lines[safeActive - 1] : null;
  const nextLine = safeActive < lines.length - 1 ? lines[safeActive + 1] : null;

  const shot = pickShot(safeActive);

  const phrases = useMemo(
    () => (activeLine ? splitLyricPhrases(activeLine.text) : []),
    [activeLine],
  );

  const activeLineRef = useRef<HTMLDivElement>(null);
  const phraseRefs = useRef<(HTMLSpanElement | null)[]>([]);

  // Track sub-frame time for silky 60fps --lyric-progress without React re-renders
  const syncRef = useRef({
    now,
    syncedAt: performance.now(),
    playing,
    lineStart: activeLine?.time ?? 0,
    lineDuration: 4.5,
  });

  const lineStart = activeLine?.time ?? 0;
  const nextTime = nextLine?.time;
  const lineDuration =
    typeof nextTime === 'number' && nextTime > lineStart
      ? Math.max(1.2, Math.min(14, nextTime - lineStart))
      : 4.8;

  syncRef.current = {
    now,
    syncedAt: performance.now(),
    playing,
    lineStart,
    lineDuration,
  };

  // Precompute normalized cumulative weight ranges for each phrase
  const phraseRanges = useMemo(() => {
    const weights = phrases.map((p) => Math.max(1, Array.from(p).length));
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    let acc = 0;
    return weights.map((w) => {
      const start = acc / total;
      acc += w;
      const end = acc / total;
      return { start, end };
    });
  }, [phrases]);

  const phraseRangesRef = useRef(phraseRanges);
  phraseRangesRef.current = phraseRanges;

  useEffect(() => {
    const applyProgress = (p: number) => {
      const clamped = Math.max(0, Math.min(1, p));
      const host = activeLineRef.current;
      if (host) {
        host.style.setProperty('--lyric-progress', clamped.toFixed(4));
      }
      const ranges = phraseRangesRef.current;
      for (let i = 0; i < ranges.length; i += 1) {
        const el = phraseRefs.current[i];
        if (!el) continue;
        const { start, end } = ranges[i];
        const span = Math.max(0.001, end - start);
        const localP = Math.max(0, Math.min(1, (clamped - start) / span));
        el.style.setProperty('--phrase-p', localP.toFixed(4));
      }
    };

    const computeNowProgress = (ts: number) => {
      const s = syncRef.current;
      const elapsedSinceSync = s.playing ? Math.max(0, (ts - s.syncedAt) / 1000) : 0;
      const estTime = s.now + Math.min(elapsedSinceSync, 0.35);
      // Slight lead-in feel so the feathered sweep never looks stuck at 0% on fresh render
      const rawP = (estTime - s.lineStart) / s.lineDuration;
      return Math.max(0.06, Math.min(1, rawP));
    };

    applyProgress(computeNowProgress(performance.now()));

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (!playing || reduced) return;

    let frame = 0;
    const tick = (ts: number) => {
      applyProgress(computeNowProgress(ts));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [safeActive, playing, phrases.length]);

  if (!activeLine) {
    return null;
  }

  const romaText = showRomanization
    ? activeLine.romanization || transliterationFor(activeLine) || ''
    : '';
  const transText = showTranslation ? activeLine.translation || '' : '';

  const indexLabel = `${pad2(safeActive + 1)} / ${pad2(lines.length)}`;

  return (
    <div
      className={`mv-stage lyric-font-${fontStyle}`}
      data-mv-stage="true"
      data-shot={shot}
      data-active-index={safeActive}
    >
      <div className={`mv-camera mv-shot-${shot}`} data-mv-camera="true">
        {/* Previous line: vertical editorial margin echo in pivot90, fly-past in zdepth, subtle whisper otherwise */}
        {prevLine && (
          <div
            key={`prev-${safeActive - 1}-${shot}`}
            className={`mv-prev mv-prev-${shot}`}
            onClick={(e) => {
              e.stopPropagation();
              onSeek(prevLine.time);
            }}
          >
            <span className="mv-prev-text">{prevLine.text}</span>
          </div>
        )}

        {/* Active MV Hero */}
        <div
          key={`active-${safeActive}-${shot}`}
          ref={activeLineRef}
          className={`mv-active-line mv-active-${shot} ${phrases.length > 1 ? 'is-multi' : 'is-single'}`}
          data-mv-active="true"
        >
          {/* Ultra-subtle filmic metadata index + 1px hairline */}
          <div className="mv-meta-row" aria-hidden="true">
            <span className="mv-meta-index">{indexLabel}</span>
            <span className="mv-meta-hairline" />
          </div>

          {/* Tokenized phrase blocks */}
          <div className="mv-phrases">
            {phrases.map((phrase, idx) => (
              <div
                key={`${safeActive}-${idx}`}
                className={`mv-phrase mv-phrase-${idx} ${idx === 0 ? 'mv-phrase-primary' : 'mv-phrase-secondary'}`}
                style={{ '--phrase-i': idx } as React.CSSProperties}
              >
                <span
                  ref={(node) => {
                    phraseRefs.current[idx] = node;
                  }}
                  className="mv-phrase-text"
                  data-mv-phrase-text={idx === 0 ? 'primary' : 'secondary'}
                >
                  {phrase}
                </span>
              </div>
            ))}
          </div>

          {/* Optional translation / romanization (strictly OFF by default) */}
          {romaText && <p className="mv-sub mv-sub-roma">{romaText}</p>}
          {transText && <p className="mv-sub mv-sub-trans">{transText}</p>}
        </div>

        {/* Next line: minimal 1-line whisper preview */}
        {nextLine && (
          <div
            key={`next-${safeActive + 1}`}
            className={`mv-next mv-next-${shot}`}
            onClick={(e) => {
              e.stopPropagation();
              onSeek(nextLine.time);
            }}
          >
            <span className="mv-next-text">{nextLine.text}</span>
          </div>
        )}
      </div>
    </div>
  );
}
