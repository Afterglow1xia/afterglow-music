import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { LyricLine } from '../../../shared/types';
import { LYRIC_ROLE_LABEL, moveLyricRole, type LyricRole } from '../../../shared/lyric-order';
import { useLyricOrder, useLyricVisibility } from '../lyric-order';
import { usePlayer } from '../player';
import { usePersonal, type LyricFontStyle, type LyricPathMode } from '../personal/themeStore';
import { transliterationFor } from '../pure/transliterate';
import { useShowRoma } from '../pure/romaPref';
import { readAudioEnergy } from '../audio/energy';
import type { LyricLayout } from '../personal/uiConfigStore';
import { kineticStates, splitKineticUnits, splitPosterChunks } from '../pure/kineticLyrics';
import '../pure/lyric-layouts.css';
import { formatClock } from '../format';

interface Props {
  lines: LyricLine[];
  active: number;
  onSeek: (time: number) => void;
  /** 纯享里不画顶部排序条，当前行对准歌词区域 45% 的高度。 */
  pure?: boolean;
  path?: LyricPathMode;
  fontStyle?: LyricFontStyle;
  trackMeta?: { title: string; artist: string };
  /** 词境工坊排版 */
  layout?: LyricLayout;
  /** 打开金句卡 */
  onOpenQuote?: (index: number) => void;
  /** 外部时钟（纯享示例曲用 demoTime）；不传则用播放器时间 */
  now?: number;
}

interface WordToken {
  time: number;
  text: string;
}

const WORD_TAG_RE = /<(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?>/g;

function parseEnhancedWords(raw: string, lineStart: number): WordToken[] | null {
  if (!raw.includes('<')) return null;
  WORD_TAG_RE.lastIndex = 0;
  const matches = [...raw.matchAll(WORD_TAG_RE)];
  if (matches.length === 0) return null;
  const tokens: WordToken[] = [];
  if (matches[0].index && matches[0].index > 0) {
    const prefix = raw.slice(0, matches[0].index);
    if (prefix) tokens.push({ time: lineStart, text: prefix });
  }
  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i];
    const min = Number(m[1]);
    const sec = Number(m[2]);
    const frac = m[3] ? Number(`0.${m[3]}`) : 0;
    const t = min * 60 + sec + frac;
    const startIdx = (m.index ?? 0) + m[0].length;
    const endIdx = i + 1 < matches.length ? (matches[i + 1].index ?? raw.length) : raw.length;
    const text = raw.slice(startIdx, endIdx);
    if (text) tokens.push({ time: t, text });
  }
  return tokens.length > 0 ? tokens : null;
}

function stripWordTags(raw: string): string {
  return raw.replace(WORD_TAG_RE, '').trim();
}

function textOf(line: LyricLine, role: LyricRole): string {
  if (role === 'original') return line.text.trim();
  if (role === 'romanization') return transliterationFor(line) ?? '';
  return (line.translation || '').trim();
}


/** BIB-33：逐字弹跳 + 扫光。progress 为整句进度 0..1。 */
function KineticText({ text, progress, live }: { text: string; progress: number; live: boolean }) {
  const units = splitKineticUnits(text);
  const states = kineticStates(units, live ? progress : 0);
  return (
    <span className="verse-text verse-text-original ag-kinetic-text" aria-label={text}>
      {units.map((u, i) => {
        if (u.weight === 0) {
          return (
            <span key={i} className={`ag-k-char ag-k-gap is-${states[i]}`} aria-hidden="true">
              {u.text}
            </span>
          );
        }
        return (
          <span key={i} className={`ag-k-char is-${states[i]}`} aria-hidden="true">
            {u.text}
          </span>
        );
      })}
    </span>
  );
}


/** BIB-33 · 大字节奏：只显示当前句，拆成 2–3 个左右错落的大字分块，角落淡显下一句。 */
function PosterStage({
  lines,
  active,
  now,
  duration,
  onSeek,
  showTranslation,
  showRomanization,
}: {
  lines: LyricLine[];
  active: number;
  now: number;
  duration: number;
  onSeek: (time: number) => void;
  showTranslation: boolean;
  showRomanization: boolean;
}) {
  const idx = Math.max(0, active);
  const line = lines[idx];
  if (!line) return null;
  const text = stripWordTags(line.text);
  const chunks = splitPosterChunks(text);
  const nextTime = lines[idx + 1]?.time ?? Math.max(line.time + 4.5, duration || line.time + 5);
  const lineDur = Math.max(0.6, nextTime - line.time);
  const progress = active < 0 ? 0 : Math.max(0, Math.min(1, (now - line.time) / lineDur));
  const next = lines[idx + 1] ? stripWordTags(lines[idx + 1].text) : '';
  const sub = showTranslation ? line.translation?.trim() : showRomanization ? transliterationFor(line) ?? '' : '';
  const totalWeight = chunks.reduce((s, c) => s + Math.max(1, Array.from(c.replace(/\s/g, '')).length), 0) || 1;
  let acc = 0;
  return (
    <div className="ag-poster" data-poster-stage="true">
      <div
        key={`${idx}-${line.time}`}
        className={`ag-poster-line ag-poster-chunks-${chunks.length}`}
        role="button"
        tabIndex={0}
        onClick={(event) => {
          event.stopPropagation();
          onSeek(line.time);
        }}
      >
        {chunks.map((chunk, ci) => {
          const w = Math.max(1, Array.from(chunk.replace(/\s/g, '')).length);
          const start = acc / totalWeight;
          acc += w;
          const end = acc / totalWeight;
          const local = progress <= start ? 0 : progress >= end ? 1 : (progress - start) / Math.max(0.001, end - start);
          return (
            <div
              key={ci}
              className={`ag-poster-chunk ag-poster-chunk-${ci % 3}`}
              style={{ '--chunk-delay': `${ci * 60}ms` } as CSSProperties}
            >
              <KineticText text={chunk} progress={local} live={active >= 0} />
            </div>
          );
        })}
        {sub && <p className="ag-poster-sub">{sub}</p>}
      </div>
      {next && (
        <p className="ag-poster-next" aria-hidden="true">
          {next}
        </p>
      )}
    </div>
  );
}

/** 余晖逐字双语歌词栈：支持 5 种歌词路径、6 种艺术字体、逐字扫光、景深虚化、单句循环与时空胶囊收藏。 */
export function LyricStack({
  lines,
  active,
  onSeek,
  pure = false,
  path = 'center',
  fontStyle = 'sans',
  trackMeta,
  layout = 'kinetic',
  onOpenQuote,
  now,
}: Props) {
  const player = usePlayer();
  const { addCapsule } = usePersonal();
  const [order, setOrder] = useLyricOrder();
  const [visibility, setShown] = useLyricVisibility();
  const [showRoma, setShowRoma] = useShowRoma();
  // 音译只由「歌词音译」开关（afterglow.showRoma.v1）决定，全站唯一数据源。
  const shown = useMemo(() => ({ ...visibility, romanization: showRoma }), [visibility, showRoma]);
  const [sorting, setSorting] = useState(false);
  const [capsuleDraft, setCapsuleDraft] = useState<{ index: number; text: string; translation?: string } | null>(null);
  const [capsuleNote, setCapsuleNote] = useState('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const orderRef = useRef(order);
  orderRef.current = order;
  const scroller = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<Array<HTMLDivElement | null>>([]);
  const drag = useRef<{ role: LyricRole; startX: number; width: number; snapshot: LyricRole[]; pointerId: number } | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const lyricPlaying = player.status === 'playing';

  // 当前歌词行随音乐律动：播放时订阅实时低频/节拍能量，暂停后归零并彻底停止 rAF。
  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const reset = () => {
      sheet.style.setProperty('--ag-lyric-beat', '0');
      sheet.style.setProperty('--ag-lyric-vibe-x', '0px');
      sheet.style.setProperty('--ag-lyric-vibe-y', '0px');
      sheet.style.setProperty('--ag-lyric-glow', '0');
    };
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!lyricPlaying || reduced) {
      reset();
      return;
    }
    let frame = 0;
    let last = performance.now();
    let beat = 0;
    let glow = 0;
    let bassAvg = 0.3;
    let prevBass = 0;
    let lastWrite = 0;
    const tick = (now: number) => {
      const dt = Math.min(50, now - last) / 1000;
      last = now;
      const e = readAudioEnergy(true);
      bassAvg += (e.bass - bassAvg) * Math.min(1, dt * 1.6);
      const flux = Math.max(0, e.bass - prevBass);
      prevBass = e.bass;
      const onset = Math.max(0, e.bass - bassAvg - 0.025) * 3.2 + flux * 4.5;
      const target = Math.max(0, Math.min(1, onset + Math.max(0, e.bass - 0.42) * 0.9));
      // 快起慢落：击打时迅速抬升，随后指数衰减
      const attack = 1 - Math.exp(-dt * 26);
      const decay = 1 - Math.exp(-dt * 5.2);
      beat += (target - beat) * (target > beat ? attack : decay);
      const glowTarget = Math.max(0, Math.min(1, e.level * 0.85 + beat * 0.45));
      glow += (glowTarget - glow) * (glowTarget > glow ? attack : decay);
      if (now - lastWrite > 24) {
        lastWrite = now;
        const t = now / 1000;
        const wobbleX = Math.sin(t * 41.0) * 0.62 + Math.sin(t * 23.0 + 1.3) * 0.38;
        const wobbleY = Math.sin(t * 33.0 + 0.7) * 0.7 + Math.sin(t * 17.0) * 0.3;
        const vx = Math.max(-1.6, Math.min(1.6, wobbleX * beat * 1.6));
        const vy = Math.max(-2.2, Math.min(1.4, wobbleY * beat * 1.9 - beat * 0.35));
        sheet.style.setProperty('--ag-lyric-beat', beat.toFixed(3));
        sheet.style.setProperty('--ag-lyric-vibe-x', vx.toFixed(2) + 'px');
        sheet.style.setProperty('--ag-lyric-vibe-y', vy.toFixed(2) + 'px');
        sheet.style.setProperty('--ag-lyric-glow', glow.toFixed(3));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      reset();
    };
  }, [lyricPlaying]);

  const enhancedMap = useMemo(
    () => lines.map((line) => parseEnhancedWords(line.text, line.time)),
    [lines],
  );

  useEffect(() => {
    let frame = 0;
    let stopped = false;
    const measure = () => {
      const node = lineRefs.current[active];
      const port = scroller.current;
      if (!node || !port || active < 0) return;

      if (pure && (path === 'vertical' || layout === 'vertical')) {
        node.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        return;
      }

      const nodeBox = node.getBoundingClientRect();
      const portBox = port.getBoundingClientRect();
      const vinyl = pure ? null : port.closest('.player-split')?.querySelector('.vinyl-stage');
      const vinylBox = vinyl?.getBoundingClientRect();
      const targetMid = vinylBox
        ? vinylBox.top + vinylBox.height / 2 + 14
        : portBox.top + portBox.height * (pure ? 0.44 : 0.48);
      const delta = nodeBox.top + nodeBox.height / 2 - targetMid;
      const start = port.scrollTop;
      const max = Math.max(0, port.scrollHeight - port.clientHeight);
      const end = Math.max(0, Math.min(max, start + delta));
      if (Math.abs(end - start) < 2) return;
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!pure || reduce) {
        port.scrollTop = end;
        return;
      }
      const t0 = performance.now();
      const tick = (now: number) => {
        if (stopped) return;
        const progress = Math.min(1, (now - t0) / 340);
        const eased = 1 - (1 - progress) ** 3;
        port.scrollTop = start + (end - start) * eased;
        if (progress < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(measure);
    });
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
    };
  }, [active, lines, order, shown, pure, path]);

  function onPointerDown(event: PointerEvent<HTMLButtonElement>, role: LyricRole) {
    if (!sorting) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      role,
      startX: event.clientX,
      width: Math.max(56, event.currentTarget.getBoundingClientRect().width + 8),
      snapshot: orderRef.current,
      pointerId: event.pointerId,
    };
  }

  function onPointerMove(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointerId) return;
    const from = current.snapshot.indexOf(current.role);
    const shift = Math.round((event.clientX - current.startX) / current.width);
    setOrder(moveLyricRole(current.snapshot, current.role, from + shift));
  }

  function onPointerUp(event: PointerEvent<HTMLButtonElement>) {
    if (!drag.current || event.pointerId !== drag.current.pointerId) return;
    drag.current = null;
  }

  function toggleLineLoop(index: number) {
    if (player.loopLine?.index === index) {
      player.setLoopLine(null);
      return;
    }
    const start = lines[index]?.time ?? 0;
    const nextStart = lines[index + 1]?.time ?? Math.max(start + 4, player.duration || start + 6);
    const end = Math.max(start + 0.8, nextStart);
    player.setLoopLine({ index, start, end });
    onSeek(start);
  }

  function openCapsule(index: number, line: LyricLine) {
    const cleanText = stripWordTags(line.text);
    if (!cleanText) return;
    setCapsuleDraft({
      index,
      text: cleanText,
      translation: line.translation?.trim() || undefined,
    });
    setCapsuleNote('');
  }

  function commitCapsule() {
    if (!capsuleDraft) return;
    const title = trackMeta?.title || player.item?.title || 'Afterglow 预览曲目';
    const artist = trackMeta?.artist || player.item?.artist || 'Afterglow';
    addCapsule({
      text: capsuleDraft.text,
      translation: capsuleDraft.translation,
      trackTitle: title,
      trackArtist: artist,
      note: capsuleNote.trim(),
    });
    setCapsuleDraft(null);
    setCapsuleNote('');
    setSavedNotice('已封存至「个人主页 · 时空胶囊」');
    window.setTimeout(() => setSavedNotice(null), 2400);
  }

  const visible = order.filter((role) => shown[role]);
  const hasTranslation = lines.some((l) => Boolean(l.translation?.trim()));
  const hasRomanization = useMemo(() => lines.some((l) => Boolean(transliterationFor(l))), [lines]);

  const posterMode = pure && layout === 'poster';
  const kineticLike = pure && (layout === 'kinetic' || layout === 'diagonal' || layout === 'depth3d' || layout === 'poster');

  const pathClass = pure ? ` lyric-path-${path} lyric-layout-${layout}` : '';
  const fontClass = pure ? ` lyric-font-${fontStyle}` : '';

  return (
    <div ref={sheetRef} className={`${pure ? 'lyric-sheet lyric-sheet-pure' : 'lyric-sheet'}${pathClass}${fontClass}`}>
      {pure ? (
        <div className="lyric-pure-bar">
          {player.loopLine && (
            <button
              type="button"
              className="lyric-loop-badge"
              onClick={() => player.setLoopLine(null)}
              title="点击关闭单句循环"
            >
              <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
                <path d="M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>单句循环中 · 点击取消</span>
            </button>
          )}
          {savedNotice && <span className="lyric-capsule-toast" role="status">{savedNotice}</span>}
          {onOpenQuote && (
            <button
              type="button"
              className="lyric-quote-btn"
              data-quote-open="true"
              title="生成歌词金句卡"
              onClick={(e) => {
                e.stopPropagation();
                onOpenQuote(Math.max(0, active));
              }}
            >
              <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M7 9.5h10M7 13h7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
              <span>金句卡</span>
            </button>
          )}
        </div>
      ) : (
        <div className="lyric-toolbar">
          {order.map((role) => (
            <button
              key={role}
              type="button"
              className={shown[role] ? 'lyric-chip on' : 'lyric-chip'}
              onClick={() => {
                if (sorting) return;
                const visibleCount = order.filter((item) => shown[item]).length;
                if (shown[role] && visibleCount <= 1) return;
                if (role === 'romanization') setShowRoma(!showRoma);
                else setShown(role, !shown[role]);
              }}
              onPointerDown={(event) => onPointerDown(event, role)}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            >
              {sorting ? '⋮⋮ ' : ''}
              {LYRIC_ROLE_LABEL[role]}
            </button>
          ))}
          <button type="button" className={sorting ? 'lyric-chip sort active' : 'lyric-chip sort'} onClick={() => setSorting((value) => !value)}>
            排序
          </button>
          {player.loopLine && (
            <button
              type="button"
              className="lyric-loop-badge"
              onClick={() => player.setLoopLine(null)}
            >
              单句循环中 ×
            </button>
          )}
        </div>
      )}

      {capsuleDraft && (
        <div className="capsule-composer" role="dialog" aria-label="保存歌词时空胶囊" onClick={(e) => e.stopPropagation()}>
          <p className="capsule-composer-quote">“{capsuleDraft.text}”</p>
          <div className="capsule-composer-row">
            <input
              value={capsuleNote}
              onChange={(e) => setCapsuleNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitCapsule();
                if (e.key === 'Escape') setCapsuleDraft(null);
              }}
              placeholder="写一句此刻的心情贴纸（可选）…"
              maxLength={80}
              autoFocus
            />
            <button type="button" className="capsule-save-btn" onClick={commitCapsule}>
              封存
            </button>
            <button type="button" className="capsule-cancel-btn" onClick={() => setCapsuleDraft(null)}>
              取消
            </button>
          </div>
        </div>
      )}

      <div className={posterMode ? 'lyric-scroll ag-poster-scroll' : 'lyric-scroll'} ref={scroller}>
        {posterMode ? (
          <PosterStage
            lines={lines}
            active={active}
            now={(now ?? player.currentTime)}
            duration={player.duration}
            onSeek={onSeek}
            showTranslation={shown.translation}
            showRomanization={shown.romanization}
          />
        ) : lines.map((line, index) => {
          const isActive = index === active;
          const isLooping = player.loopLine?.index === index;
          const signedDelta = active < 0 ? index : index - active;
          const dist = active < 0 ? 0 : Math.min(4, Math.abs(signedDelta));
          const nextTime = lines[index + 1]?.time ?? Math.max(line.time + 4.5, player.duration || line.time + 5);
          const lineDur = Math.max(0.6, nextTime - line.time);
          const sweepPct = isActive
            ? Math.max(0, Math.min(100, (((now ?? player.currentTime) - line.time) / lineDur) * 100))
            : index < active
              ? 100
              : 0;
          const words = enhancedMap[index];

          // Compute per-line path offset for Arc / Diagonal / Wave modes
          let pathStyle: CSSProperties = { '--sweep': `${sweepPct.toFixed(1)}%` } as CSSProperties;
          if (pure && layout === 'diagonal') {
            const clamped = Math.max(-4, Math.min(4, signedDelta));
            pathStyle = {
              ...pathStyle,
              '--diag-x': `${Math.round(clamped * 14)}px`,
              '--diag-y': `${Math.round(clamped * -3)}px`,
            } as CSSProperties;
          }
          if (pure) {
            if (path === 'arc') {
              const clamped = Math.max(-4, Math.min(4, signedDelta));
              const arcX = Math.round(Math.pow(clamped, 2) * 11);
              const arcRot = Number((clamped * -2.2).toFixed(2));
              pathStyle = {
                ...pathStyle,
                '--path-x': `${arcX}px`,
                '--path-rot': `${arcRot}deg`,
              } as CSSProperties;
            } else if (path === 'diagonal') {
              const clamped = Math.max(-4, Math.min(4, signedDelta));
              const diagX = Math.round(clamped * 24);
              pathStyle = {
                ...pathStyle,
                '--path-x': `${diagX}px`,
              } as CSSProperties;
            } else if (path === 'wave') {
              const waveX = Math.round(Math.sin(index * 0.95) * 32);
              const waveY = Math.round(Math.cos(index * 0.85) * 5);
              pathStyle = {
                ...pathStyle,
                '--path-x': `${waveX}px`,
                '--path-y': `${waveY}px`,
              } as CSSProperties;
            }
          }

          return (
            <div
              key={`${line.time}-${index}`}
              ref={(node) => {
                lineRefs.current[index] = node;
              }}
              data-dist={dist}
              data-side={signedDelta < 0 ? 'past' : signedDelta > 0 ? 'future' : 'now'}
              className={`verse${isActive ? ' on' : ''}${isLooping ? ' is-looping' : ''}`}
              style={pathStyle}
              data-time={line.time.toFixed(2)}
              onClick={(event) => {
                event.stopPropagation();
                onSeek(line.time);
              }}
              role="button"
              tabIndex={0}
              title={`跳转到 ${formatClock(line.time)}`}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  event.stopPropagation();
                  onSeek(line.time);
                }
              }}
            >
              <div className="verse-lines lyric-main-text">
                {visible.map((role) => {
                  if (role === 'original' && kineticLike && isActive) {
                    const kText = stripWordTags(line.text);
                    return (
                      <KineticText
                        key={role}
                        text={kText}
                        progress={Math.max(0, Math.min(1, ((now ?? player.currentTime) - line.time) / lineDur))}
                        live
                      />
                    );
                  }
                  if (role === 'original' && words) {
                    return (
                      <span key={role} className="verse-text verse-text-original verse-words">
                        {words.map((w, wi) => {
                          const wEnd = words[wi + 1]?.time ?? nextTime;
                          const wDur = Math.max(0.12, wEnd - w.time);
                          const wPct = isActive
                            ? Math.max(0, Math.min(100, (((now ?? player.currentTime) - w.time) / wDur) * 100))
                            : index < active
                              ? 100
                              : 0;
                          return (
                            <span
                              key={wi}
                              className={wPct > 2 ? 'verse-word lit' : 'verse-word'}
                              style={{ '--w-sweep': `${wPct.toFixed(1)}%` } as CSSProperties}
                            >
                              {w.text}
                            </span>
                          );
                        })}
                      </span>
                    );
                  }
                  const rawText = textOf(line, role);
                  const text = role === 'original' ? stripWordTags(rawText) : rawText;
                  if (!text) return null;
                  return (
                    <span key={role} className={`verse-text verse-text-${role}`}>
                      {text}
                    </span>
                  );
                })}
              </div>
              <div className="verse-actions">
                <span className="verse-seek-time" aria-hidden="true">{formatClock(line.time)}</span>
                <button
                  type="button"
                  className={isLooping ? 'verse-loop-btn on' : 'verse-loop-btn'}
                  title={isLooping ? '关闭单句循环' : '单句循环这句'}
                  aria-label={isLooping ? '关闭单句循环' : '单句循环这句'}
                  onClick={(event) => {
                    event.stopPropagation();
                    toggleLineLoop(index);
                  }}
                >
                  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                    <path d="M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="verse-capsule-btn"
                  title="封存这句到歌词时空胶囊"
                  aria-label="封存这句到歌词时空胶囊"
                  onClick={(event) => {
                    event.stopPropagation();
                    openCapsule(index, line);
                  }}
                >
                  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                    <path d="M6 4h12v17l-6-4-6 4V4z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
                  </svg>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
