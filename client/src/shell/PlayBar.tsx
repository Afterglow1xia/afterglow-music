import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { CoverImage } from '../components/CoverImage';
import { SeekBar, Transport } from '../components/Transport';
import { type WaveMarker } from '../components/WaveSeek';
import { useOpenPure } from '../pure/context';
import { usePlayer } from '../player';
import { FreeDraggable } from '../components/FreeDraggable';
import { AudioConsole } from '../components/AudioConsole';
import { useDspSettings, useSleepState } from '../audio/dspEngine';
import { useAmbience } from '../audio/ambienceEngine';
import { SHOWCASE_CAPSULE } from '../audio/showcaseSynth';
import { usePersonal } from '../personal/themeStore';
import { useUiConfig } from '../personal/uiConfigStore';
import { formatClock } from '../format';


/** BIB-43 · 竖向雾化玻璃音量杆：悬停 / 点击喇叭弹出，向上拖更响；点喇叭静音；滚轮与方向键可调。 */
function VolumePop({ volume, onVolume }: { volume: number; onVolume: (v: number) => void }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const rodRef = useRef<HTMLDivElement>(null);
  const beforeMute = useRef(0.8);
  const closeTimer = useRef<number>(0);
  const dragging = useRef(false);
  const [adjusting, setAdjusting] = useState(false);
  const volumeRef = useRef(volume);
  volumeRef.current = volume;

  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const show = () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = 0;
    setOpen(true);
  };
  const hideLater = () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => {
      // 鼠标离开后收起；拖动中不收。键盘焦点留在杆上时也不收，方便方向键继续调。
      const active = document.activeElement;
      const keyboardFocus = active === rodRef.current && active?.matches(':focus-visible');
      if (!dragging.current && !keyboardFocus) setOpen(false);
    }, 300);
  };

  useEffect(() => () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
  }, []);

  // 滚轮调节（非 passive，避免页面跟着滚）
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const dir = event.deltaY < 0 ? 1 : -1;
      onVolume(clamp(Math.round((volumeRef.current + dir * 0.05) * 100) / 100));
      show();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [onVolume]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const fromPointer = (clientY: number) => {
    const rect = rodRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return;
    onVolume(clamp(Math.round((1 - (clientY - rect.top) / rect.height) * 100) / 100));
  };

  const toggleMute = () => {
    if (volume > 0.001) {
      beforeMute.current = volume;
      onVolume(0);
    } else {
      onVolume(beforeMute.current > 0.001 ? beforeMute.current : 0.8);
    }
    show();
  };

  const pct = Math.round(volume * 100);
  const muted = volume <= 0.001;
  return (
    <div
      ref={wrapRef}
      className={open ? 'play-volume play-vol-pop-host is-open' : 'play-volume play-vol-pop-host'}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') show(); }}
      onPointerLeave={hideLater}
    >
      <button
        type="button"
        className={muted ? 'play-icon play-vol-btn spring-press is-muted' : 'play-icon play-vol-btn spring-press'}
        aria-label={muted ? '取消静音' : '静音'}
        aria-expanded={open}
        title={muted ? '取消静音' : '静音'}
        onClick={toggleMute}
        onFocus={show}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <path fill="currentColor" d="M4 9h3.2L12 5.2v13.6L7.2 15H4V9z" />
          {muted ? (
            <path d="M15 9.5l5 5m0-5l-5 5" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />
          ) : (
            <>
              <path d="M14.2 10.2a3.2 3.2 0 0 1 0 3.6" stroke="currentColor" strokeWidth="1.5" fill="none" />
              {volume > 0.5 && <path d="M16.4 8a6 6 0 0 1 0 8" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />}
            </>
          )}
        </svg>
      </button>
      <div className={adjusting ? 'play-vol-pop is-adjusting' : 'play-vol-pop'} aria-hidden={!open}>
        <span className="play-vol-pct ag-tabular">{pct}</span>
        <div
          ref={rodRef}
          className="play-vol-rod"
          role="slider"
          tabIndex={open ? 0 : -1}
          aria-label="音量"
          aria-orientation="vertical"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          aria-valuetext={`${pct}%`}
          style={{ ['--vol' as string]: `${pct}%` }}
          onPointerEnter={(e) => { if (e.pointerType === 'mouse') setAdjusting(true); }}
          onPointerLeave={() => { if (!dragging.current) setAdjusting(false); }}
          onPointerDown={(e) => {
            dragging.current = true;
            setAdjusting(true);
            e.currentTarget.setPointerCapture(e.pointerId);
            fromPointer(e.clientY);
          }}
          onPointerMove={(e) => { if (dragging.current) fromPointer(e.clientY); }}
          onPointerUp={(e) => {
            if (!dragging.current) return;
            dragging.current = false;
            if (e.pointerType !== 'mouse') setAdjusting(false);
            fromPointer(e.clientY);
          }}
          onPointerCancel={() => { dragging.current = false; setAdjusting(false); }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 0.1 : 0.05;
            if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); onVolume(clamp(volume + step)); }
            else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); onVolume(clamp(volume - step)); }
            else if (e.key === 'Home') { e.preventDefault(); onVolume(0); }
            else if (e.key === 'End') { e.preventDefault(); onVolume(1); }
          }}
        >
          <i className="play-vol-fill" aria-hidden="true" />
          <i className="play-vol-thumb" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}

export function AmbientFlow({ active }: { active: boolean }) {
  return (
    <div className={active ? 'ambient-flow on' : 'ambient-flow'} aria-hidden="true">
      <i />
      <i />
      <i />
    </div>
  );
}

export function PlayBar({ compact = false }: { compact?: boolean }) {
  const player = usePlayer();
  const openPure = useOpenPure();
  const { capsules } = usePersonal();
  const { config: uiConfig } = useUiConfig();
  const [queueOpen, setQueueOpen] = useState(false);
  const [eqOpen, setEqOpen] = useState(false);
  const dsp = useDspSettings();
  const ambience = useAmbience();
  const sleep = useSleepState();
  const ambienceActive = Object.values(ambience).some((v) => v > 0.005);
  const audioFeatureActive =
    (dsp.eqEnabled && dsp.preset !== 'flat') ||
    dsp.reverbMode !== 'off' ||
    ambienceActive ||
    sleep.mode !== 'off';

  const audioFeatureTooltip = useMemo(() => {
    const parts: string[] = [];
    if (dsp.eqEnabled && dsp.preset !== 'flat') parts.push('EQ 已调音');
    if (dsp.reverbMode !== 'off') parts.push('声场实验室已开启');
    if (ambienceActive) parts.push('氛围音景运行中');
    if (sleep.mode !== 'off') parts.push('日落定时已开启');
    return parts.length ? `听感调音台 · ${parts.join(' / ')}` : '听感调音台 (EQ / 声场 / 氛围音景 / 日落定时)';
  }, [dsp.eqEnabled, dsp.preset, dsp.reverbMode, ambienceActive, sleep.mode]);

  const [islandOn, setIslandOn] = useState(false);
  const [shift, setShift] = useState(0);
  const [dir, setDir] = useState<'next' | 'prev' | ''>('');
  const [activeEcho, setActiveEcho] = useState<WaveMarker | null>(null);
  const firedCapsulesRef = useRef<Set<string>>(new Set());
  const echoTimerRef = useRef<number>(0);
  const barRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ x: number; y: number; active: boolean } | null>(null);
  const lastIndex = useRef(player.index);

  // Active track Time-Capsule markers (including built-in showcase echo)
  const markers = useMemo<WaveMarker[]>(() => {
    const item = player.item;
    if (!item) return [];
    const list: WaveMarker[] = [];
    if (item.source === 'showcase') {
      list.push({
        id: SHOWCASE_CAPSULE.id,
        time: SHOWCASE_CAPSULE.time,
        note: SHOWCASE_CAPSULE.note,
        lyric: SHOWCASE_CAPSULE.lyric,
      });
    }
    for (const c of capsules) {
      if (c.trackKey === item.key || (c.trackTitle === item.title && c.trackArtist === item.artist)) {
        const matchedLine = player.lyrics.find((l) => l.text.trim() === c.text.trim());
        const markerTime = typeof c.time === 'number' ? c.time : matchedLine?.time;
        if (typeof markerTime === 'number' && Number.isFinite(markerTime)) {
          list.push({ id: c.id, time: markerTime, note: c.note || c.text, lyric: c.text });
        }
      }
    }
    return list;
  }, [player.item, player.lyrics, capsules]);

  useEffect(() => {
    firedCapsulesRef.current.clear();
    setActiveEcho(null);
    if (echoTimerRef.current) {
      window.clearTimeout(echoTimerRef.current);
      echoTimerRef.current = 0;
    }
  }, [player.item?.key]);

  useEffect(() => {
    if (player.status !== 'playing' || markers.length === 0) return;
    const t = player.currentTime;
    // Allow re-triggering if user scrubbed back before a marker
    for (const m of markers) {
      if (t < m.time - 2.0) firedCapsulesRef.current.delete(m.id);
    }
    for (const m of markers) {
      if (firedCapsulesRef.current.has(m.id)) continue;
      if (t >= m.time - 0.12 && t <= m.time + 1.2) {
        firedCapsulesRef.current.add(m.id);
        setActiveEcho(m);
        if (echoTimerRef.current) window.clearTimeout(echoTimerRef.current);
        echoTimerRef.current = window.setTimeout(() => {
          echoTimerRef.current = 0;
          setActiveEcho(null);
        }, 3600);
        break;
      }
    }
  }, [player.currentTime, player.status, markers]);

  useEffect(() => {
    void window.feimaoDesktop?.getIsland?.().then((value) => setIslandOn(Boolean(value)));
    const onOpenEq = () => {
      setQueueOpen(false);
      setEqOpen(true);
    };
    window.addEventListener('afterglow-open-eq', onOpenEq);
    return () => window.removeEventListener('afterglow-open-eq', onOpenEq);
  }, []);

  useEffect(() => {
    if (player.index === lastIndex.current) return;
    setDir(player.index >= lastIndex.current ? 'next' : 'prev');
    lastIndex.current = player.index;
    const timer = window.setTimeout(() => setDir(''), 420);
    return () => window.clearTimeout(timer);
  }, [player.index, player.item?.key]);

  const playing = player.status === 'playing';
  const duration = player.duration || (player.item ? player.item.durationMs / 1000 : 0);
  const totalQueueSec = useMemo(
    () => player.queue.reduce((acc, q) => acc + (q.durationMs ? q.durationMs / 1000 : 0), 0),
    [player.queue],
  );

  function onMove(event: PointerEvent<HTMLDivElement>) {
    const bar = barRef.current;
    if (!bar || compact) return;
    const box = bar.getBoundingClientRect();
    bar.style.setProperty('--gx', `${event.clientX - box.left}px`);
    bar.style.setProperty('--gy', `${event.clientY - box.top}px`);
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!compact || !player.item) return;
    const target = event.target as HTMLElement;
    // .play-now is itself a <button>; allow swipes that start on it, but not on transport buttons.
    if (target.closest('.play-mini-controls button, .wave-seek, input')) return;
    gesture.current = { x: event.clientX, y: event.clientY, active: true };
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    onMove(event);
    if (!gesture.current?.active) return;
    const dx = event.clientX - gesture.current.x;
    const dy = event.clientY - gesture.current.y;
    if (Math.abs(dx) > Math.abs(dy)) setShift(Math.max(-72, Math.min(72, dx)));
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    if (!gesture.current?.active) {
      setShift(0);
      return;
    }
    const dx = event.clientX - gesture.current.x;
    const dy = event.clientY - gesture.current.y;
    gesture.current = null;
    setShift(0);
    if (dy < -36 && Math.abs(dy) > Math.abs(dx) * 1.2) {
      // Upward swipe on the mobile mini bar opens Pure Mode (ignore horizontal swipes).
      openPure();
      return;
    }
    if (dx <= -56 && Math.abs(dx) > Math.abs(dy)) player.next();
    else if (dx >= 56 && Math.abs(dx) > Math.abs(dy)) player.prev();
  }

  const dock = (
    <div className={compact ? 'play-dock compact' : 'play-dock'}>
      <div className="play-fade" aria-hidden="true" />
      <AmbientFlow active={Boolean(player.item)} />
      {activeEcho && !eqOpen && !queueOpen && (
        <div className="ag-capsule-whisper" role="status" aria-live="polite">
          <span className="ag-capsule-whisper-tag">歌词胶囊</span>
          <span className="ag-capsule-whisper-sep">·</span>
          <span className="ag-capsule-whisper-text">“{activeEcho.note}”</span>
        </div>
      )}
      <AudioConsole open={eqOpen} onClose={() => setEqOpen(false)} compact={compact} />
      {compact && queueOpen && player.queue.length > 0 && (
        <div className="play-queue" role="dialog" aria-label="播放队列">
          <header>
            <div className="play-queue-title">
              <strong>播放队列</strong>
              <small className="ag-tabular">
                {player.queue.length} 首{totalQueueSec > 0 ? ` · ${formatClock(totalQueueSec)}` : ''}
              </small>
            </div>
            <div className="play-queue-actions">
              <button
                type="button"
                className="ghost-button spring-press"
                onClick={() => {
                  player.clearQueue();
                  setQueueOpen(false);
                }}
              >
                清空
              </button>
              <button type="button" className="ghost-button spring-press" onClick={() => setQueueOpen(false)}>关闭</button>
            </div>
          </header>
          <ol>
            {player.queue.map((item, index) => (
              <li key={`${item.key}-${index}`} className="play-queue-row">
                <button type="button" className={index === player.index ? 'on' : ''} onClick={() => player.playQueue(player.queue, index)}>
                  <span>{item.title}</span>
                  <small>{item.artist}</small>
                </button>
                <button
                  type="button"
                  className="play-queue-remove"
                  title="从队列移除"
                  aria-label={`移除 ${item.title}`}
                  onClick={() => player.removeFromQueue(index)}
                >
                  ×
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
      <div
        ref={barRef}
        className={(player.item ? 'play-bar' : 'play-bar idle') + (playing ? ' is-playing' : '')}
        style={compact ? { transform: `translate3d(${shift}px, 0, 0)` } : undefined}
        onPointerMove={onPointerMove}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { gesture.current = null; setShift(0); }}
      >
        <button
          type="button"
          className={dir ? `play-now spring-press slide-${dir}` : 'play-now spring-press'}
          onClick={() => {
            if (!player.item) return;
            if (compact) openPure();
            else player.setExpanded(true);
          }}
          title={compact ? '进入纯享模式' : undefined}
          disabled={!player.item}
        >
          {player.item ? (
            <CoverImage source={player.item.source} trackId={player.item.sourceTrackId} title={player.item.title} artist={player.item.artist} alt="" />
          ) : (
            <span className="play-cover-empty" aria-hidden="true" />
          )}
          <i className="play-vinyl-hole" aria-hidden="true" />
          <span>
            <strong>{player.item?.title || '未在播放'}</strong>
            <small>{player.item?.artist || '选一首歌开始听'}</small>
          </span>
        </button>
        {!compact && (
          <div className="play-center">
            <Transport
              playing={playing}
              loading={player.status === 'loading'}
              disablePrev={!player.item || (player.playMode !== 'loop' && player.index <= 0)}
              disableNext={!player.item || (player.playMode !== 'loop' && player.index >= player.queueLength - 1)}
              onPrev={player.prev}
              onToggle={player.toggle}
              onNext={player.next}
            />
            {uiConfig.showPlaybarWave && (
              <SeekBar
                current={player.currentTime}
                duration={duration}
                onSeek={player.seek}
                playing={playing}
                markers={markers}
                activeMarkerId={activeEcho?.id ?? null}
                glass
              />
            )}
          </div>
        )}
        {compact && (
          <>
            <div className="play-mini-controls">
            <button type="button" className="play-mini-toggle spring-press" aria-label={playing ? '暂停' : '播放'} onClick={player.toggle} disabled={!player.item}>
              {playing ? (
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                  <rect x="6.5" y="5" width="3.8" height="14" rx="1.6" fill="currentColor" />
                  <rect x="13.7" y="5" width="3.8" height="14" rx="1.6" fill="currentColor" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                  <path fill="currentColor" d="M8.2 5.4c0-1 .9-1.6 1.8-1.1l9.4 5.9c.8.5.8 1.7 0 2.2l-9.4 5.9c-.9.5-1.8-.1-1.8-1.1V5.4z" />
                </svg>
              )}
            </button>
            <button
              type="button"
              className="play-mini-next spring-press"
              aria-label="下一首"
              title="下一首"
              onClick={player.next}
              disabled={!player.item || (player.playMode !== 'loop' && player.index >= player.queueLength - 1)}
            >
              <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path fill="currentColor" d="M15.8 5H18v14h-2.2V5zM5.2 5v14l9.6-7L5.2 5z" /></svg>
            </button>
            </div>
            {uiConfig.showPlaybarWave && (
              <div className="play-mini-wave" aria-hidden="true">
                <SeekBar
                  current={player.currentTime}
                  duration={duration}
                  onSeek={player.seek}
                  playing={playing}
                  compact
                  glass
                  markers={markers}
                  activeMarkerId={activeEcho?.id ?? null}
                />
              </div>
            )}
          </>
        )}
        {!compact && (
          <div className="play-side">
            <button
              type="button"
              data-eq-trigger="true"
              className={eqOpen ? 'play-icon play-eq-btn spring-press on' : 'play-icon play-eq-btn spring-press'}
              onClick={() => { setQueueOpen(false); setEqOpen((value) => !value); }}
              title={audioFeatureTooltip}
              aria-label="听感调音台"
              aria-pressed={eqOpen}
            >
              <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
                <path d="M5 20v-7M5 9V4M12 20v-11M12 5V4M19 20v-5M19 11V4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                <circle cx="5" cy="11" r="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
                <circle cx="12" cy="7" r="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
                <circle cx="19" cy="13" r="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
              </svg>
              {audioFeatureActive && <i className="play-eq-dot" aria-hidden="true" />}
            </button>
            <button
              type="button"
              className="play-icon spring-press"
              title="纯享模式"
              aria-label="纯享模式"
              onClick={openPure}
            >
              <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
                <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
            <button
              type="button"
              className={queueOpen ? 'play-icon spring-press on' : 'play-icon spring-press'}
              title={`播放队列 (${player.queue.length})`}
              aria-label="播放队列"
              aria-pressed={queueOpen}
              disabled={compact && player.queue.length === 0}
              onClick={() => { setEqOpen(false); setQueueOpen((value) => !value); }}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path d="M4 7h12M4 12h12M4 17h8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                <circle cx="18" cy="16" r="2" fill="currentColor" />
              </svg>
            </button>
            {window.feimaoDesktop?.setIsland && (
              <button
                type="button"
                className={islandOn ? 'play-icon spring-press on' : 'play-icon spring-press'}
                title={islandOn ? '关闭灵动岛' : '灵动岛'}
                aria-label={islandOn ? '关闭灵动岛' : '灵动岛'}
                aria-pressed={islandOn}
                onClick={() => {
                  const next = !islandOn;
                  void window.feimaoDesktop?.setIsland?.(next).then((value) => setIslandOn(Boolean(value)));
                }}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="3" y="8" width="18" height="8" rx="4" fill="none" stroke="currentColor" strokeWidth="1.6"/><circle cx="7.5" cy="12" r="1.6" fill="currentColor"/><path d="M12 12h5.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>
              </button>
            )}
            <VolumePop volume={player.volume} onVolume={player.setVolume} />
          </div>
        )}
      </div>
    </div>
  );
  if (compact) return dock;
  return (
    <>
      <FreeDraggable id="playbar">{dock}</FreeDraggable>
      {createPortal(
        <DesktopQueueEdge
          open={queueOpen}
          onOpen={() => { setEqOpen(false); setQueueOpen(true); }}
          onClose={() => setQueueOpen(false)}
        />,
        document.body,
      )}
    </>
  );
}


/** BIB-39 · 桌面右侧播放列表：默认隐藏，仅右侧边缘保留「<」拉手；点拉手或底栏队列键滑出浮层抽屉。 */
function DesktopQueueEdge({ open, onOpen, onClose }: { open: boolean; onOpen: () => void; onClose: () => void }) {
  const player = usePlayer();
  const drawerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const onDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (drawerRef.current?.contains(target)) return;
      if (target.closest('.ag-queue-tab') || target.closest('[aria-label="播放队列"]')) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [open, onClose]);

  const totalSec = player.queue.reduce((acc, q) => acc + (q.durationMs ? q.durationMs / 1000 : 0), 0);

  return (
    <div className={open ? 'ag-queue-edge is-open' : 'ag-queue-edge'}>
      <button
        type="button"
        className="ag-queue-tab"
        title={open ? '收起播放列表' : '展开播放列表'}
        aria-label={open ? '收起播放列表' : '展开播放列表'}
        aria-expanded={open}
        onClick={() => (open ? onClose() : onOpen())}
      >
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <path d="M14.5 5.5L8 12l6.5 6.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <aside
        ref={drawerRef}
        className="queue-drawer ag-queue-side"
        role="dialog"
        aria-label="播放列表"
        aria-hidden={!open}
      >
        <header className="ag-queue-side-head">
          <div className="play-queue-title">
            <strong>播放列表</strong>
            <small className="ag-tabular">
              {player.queue.length > 0
                ? `${player.queue.length} 首${totalSec > 0 ? ` · ${formatClock(totalSec)}` : ''}`
                : '队列为空'}
            </small>
          </div>
          <div className="play-queue-actions">
            {player.queue.length > 0 && (
              <button
                type="button"
                className="ghost-button spring-press"
                onClick={() => {
                  player.clearQueue();
                }}
              >
                清空
              </button>
            )}
            <button type="button" className="ghost-button spring-press" onClick={onClose} aria-label="关闭播放列表">
              关闭
            </button>
          </div>
        </header>
        {player.queue.length === 0 ? (
          <div className="ag-queue-side-empty">
            <p>播放列表还是空的</p>
            <button type="button" className="ag-queue-side-try spring-press" onClick={() => player.playShowcase()}>
              试听示例曲
            </button>
          </div>
        ) : (
          <ol>
            {player.queue.map((item, index) => (
              <li key={`${item.key}-${index}`} className={index === player.index ? 'play-queue-row on' : 'play-queue-row'}>
                <button type="button" className={index === player.index ? 'on' : ''} onClick={() => player.playQueue(player.queue, index)}>
                  <span className="ag-queue-side-cover" aria-hidden="true">
                    <CoverImage source={item.source} trackId={item.sourceTrackId} title={item.title} artist={item.artist} alt="" />
                  </span>
                  <span className="ag-queue-side-text">
                    <span>{item.title}</span>
                    <small>{item.artist}</small>
                  </span>
                </button>
                <button
                  type="button"
                  className="play-queue-remove"
                  title="从队列移除"
                  aria-label={`移除 ${item.title}`}
                  onClick={() => player.removeFromQueue(index)}
                >
                  ×
                </button>
              </li>
            ))}
          </ol>
        )}
      </aside>
    </div>
  );
}
