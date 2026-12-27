import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type TouchEvent } from 'react';
import { LyricStack } from '../components/LyricStack';
import { SeekBar } from '../components/Transport';
import { FluidMeshBg } from './FluidMeshBg';
import { KineticAudioCanvas } from './KineticAudioCanvas';
import { ChoreographyStage } from './ChoreographyStage';
import { StageAtmosphere } from './StageAtmosphere';
import { STAGE_MODE_META, StageVisual } from './StageVisual';
import { useUiConfig } from '../personal/uiConfigStore';
import { RhythmVisualizer } from '../components/RhythmVisualizer';
import { useCoverArt } from '../covers/useCoverArt';
import { activeLyricIndex } from '../format';
import { useLyricOrder, useLyricVisibility } from '../lyric-order';
import { useShowRoma } from './romaPref';
import { transliterationFor } from './transliterate';
import { usePlayer } from '../player';
import type { LyricLine } from '../../../shared/types';
import { LYRIC_ROLE_LABEL, moveLyricRole, type LyricRole } from '../../../shared/lyric-order';
import { setSystemImmersive, watchSystemExit } from './immersive';
import { isLiked, toggleLiked } from './likes';
import { rememberLiked } from '../shell/history';
import { AmbientFlow } from '../shell/PlayBar';
import { FilmPostcard } from './FilmPostcard';
import { updateDspSettings } from '../audio/dspEngine';
import { getAmbienceLevels, setAmbienceLevel } from '../audio/ambienceEngine';
import { LyricQuoteModal } from './LyricQuoteModal';
import { LyricLayoutPicker } from './LyricLayoutPicker';
import { readAudioEnergy } from '../audio/energy';
import { SHOWCASE_CAPSULE } from '../audio/showcaseSynth';
import type { WaveMarker } from '../components/WaveSeek';
import {
  LYRIC_FONT_OPTIONS,
  LYRIC_PATH_OPTIONS,
  VISUALIZER_OPTIONS,
  usePersonal,
} from '../personal/themeStore';
import './pure.css';

const VIEW_KEY = 'feimao.pure.view';
const WIDE_QUERY = '(min-width: 980px)';
const ROLES: LyricRole[] = ['original', 'romanization', 'translation'];
const OFFSET_STORAGE_KEY = 'afterglow.lyricOffset.v1';

function readLyricOffset(trackKey: string | undefined): number {
  if (!trackKey) return 0;
  try {
    const raw = localStorage.getItem(OFFSET_STORAGE_KEY);
    if (!raw) return 0;
    const map = JSON.parse(raw) as Record<string, number>;
    const v = map[trackKey];
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  } catch {
    return 0;
  }
}

function saveLyricOffset(trackKey: string | undefined, value: number): void {
  if (!trackKey) return;
  try {
    const raw = localStorage.getItem(OFFSET_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    if (Math.abs(value) < 0.01) delete map[trackKey];
    else map[trackKey] = Math.round(value * 10) / 10;
    localStorage.setItem(OFFSET_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

const DEMO_LYRICS: LyricLine[] = [
  { time: 0, text: '暮色缓缓落向海平线', romanization: 'mu se huan huan luo xiang hai ping xian', translation: 'Dusk settles softly along the horizon' },
  { time: 5, text: '黑胶在暗房里转出微温的光', romanization: 'hei jiao zai an fang li zhuan chu wei wen de guang', translation: 'Vinyl spins a warm quiet glow in the darkroom' },
  { time: 10, text: '琥珀与绯红随旋律轻轻荡漾', romanization: 'hu po yu fei hong sui xuan lü qing qing dang yang', translation: 'Amber and rose ripple with every passing beat' },
  { time: 15, text: '每一句歌词都沿着自己的星轨停泊', romanization: 'mei yi ju ge ci dou yan zhe zi ji de xing gui ting bo', translation: 'Every lyric drifts along its own chosen orbit' },
  { time: 20, text: '此刻无需喧哗，只留声音与余晖', romanization: 'ci ke wu xu xuan hua, zhi liu sheng yin yu yu hui', translation: 'No noise tonight — only sound and afterglow' },
  { time: 25, text: '晚风穿过耳机，把心跳调成慢板', romanization: 'wan feng chuan guo er ji, ba xin tiao tiao cheng man ban', translation: 'Evening breeze drifts through the headphones, slowing every heartbeat' },
];

function lineText(line: LyricLine | undefined, order: LyricRole[], shown: Record<LyricRole, boolean>): string {
  if (!line) return '';
  for (const role of order) {
    if (!shown[role]) continue;
    const value = role === 'original' ? line.text : role === 'romanization' ? transliterationFor(line) ?? undefined : line.translation;
    if (value?.trim()) return value.trim();
  }
  return line.text.trim();
}

export function PureEntry({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="pure-entry" title="纯享" aria-label="纯享" onClick={onOpen}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    </button>
  );
}

export function PureStage({ open, onClose }: { open: boolean; onClose: () => void }) {
  const player = usePlayer();
  const { purePrefs, updatePurePrefs, capsules } = usePersonal();
  const { config: uiConfig, updateConfig: updateUiConfig } = useUiConfig();
  const stageMode = uiConfig.stageMode;
  const item = player.item;
  const isDemo = !item;
  const art = useCoverArt(item ? { source: item.source, trackId: item.sourceTrackId, title: item.title, artist: item.artist } : null);
  const [view, setView] = useState<'cover' | 'lyrics'>(() => (localStorage.getItem(VIEW_KEY) === 'lyrics' ? 'lyrics' : 'cover'));
  const [wide, setWide] = useState(() => window.matchMedia(WIDE_QUERY).matches);
  // BIB-31: 纯享默认零 UI（只有歌词）；双击屏幕唤出或收起控制层
  const [hudVisible, setHudVisible] = useState(false);
  const hudVisibleRef = useRef(false);
  hudVisibleRef.current = hudVisible;
  const hudTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const hudDown = useRef<{ x: number; y: number; id: number } | null>(null);
  const overlayOpenRef = useRef(false);
  const [liked, setLiked] = useState(false);
  const [heartBurst, setHeartBurst] = useState(0);
  const stageRef = useRef<HTMLElement>(null);
  const lastTapRef = useRef<number>(0);
  const [more, setMore] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [postcardOpen, setPostcardOpen] = useState(false);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [lyricOffset, setLyricOffset] = useState<number>(() => readLyricOffset(item?.key));
  const [activeEcho, setActiveEcho] = useState<WaveMarker | null>(null);
  const firedCapsules = useRef<Set<string>>(new Set());
  const echoTimer = useRef<number>(0);
  const [bg, setBg] = useState(art.url);
  const [demoPlaying, setDemoPlaying] = useState(true);
  const [demoTime, setDemoTime] = useState(6.2);
  const idle = useRef(0);
  const skipClick = useRef(false);
  const moreOpen = useRef(false);
  const studioOpenRef = useRef(false);
  const suppressExit = useRef(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const pull = useRef<{ id: number; x: number; y: number; t: number; lastY: number; lastT: number; vy: number; active: boolean } | null>(null);
  const [pullY, setPullY] = useState(0);
  const [pulling, setPulling] = useState(false);
  const [pullLeaving, setPullLeaving] = useState(false);
  const [anchor, setAnchor] = useState({ right: 24, bottom: 96 });
  const [order] = useLyricOrder();
  const [visibility, setVisibility] = useLyricVisibility();
  const [showRoma, setShowRoma] = useShowRoma();
  const shown = { ...visibility, romanization: showRoma };
  moreOpen.current = more;
  overlayOpenRef.current = quoteOpen || postcardOpen;
  studioOpenRef.current = studioOpen;

  useEffect(() => {
    if (!open) return;
    const root = stageRef.current;
    const controls = controlsRef.current;
    if (!root || !controls) return;
    const write = () => {
      root.style.setProperty('--pure-controls-h', `${Math.ceil(controls.getBoundingClientRect().height)}px`);
    };
    write();
    const ro = new ResizeObserver(write);
    ro.observe(controls);
    return () => ro.disconnect();
  }, [open, wide, isDemo, stageMode]);

  useEffect(() => {
    if (open) {
      setPullY(0);
      setPulling(false);
      setPullLeaving(false);
    }
  }, [open]);

  useEffect(() => {
    const media = window.matchMedia(WIDE_QUERY);
    const onChange = () => setWide(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!open || !isDemo || !demoPlaying) return;
    const timer = window.setInterval(() => {
      setDemoTime((prev) => (prev >= 30 ? 0 : Number((prev + 0.2).toFixed(2))));
    }, 200);
    return () => window.clearInterval(timer);
  }, [open, isDemo, demoPlaying]);

  useEffect(() => {
    if (!open) return;
    void setSystemImmersive(true);
    const stop = watchSystemExit(() => {
      if (suppressExit.current || moreOpen.current || studioOpenRef.current) {
        moreOpen.current = false;
        studioOpenRef.current = false;
        setMore(false);
        setStudioOpen(false);
        void setSystemImmersive(true);
        return;
      }
      onClose();
    });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (overlayOpenRef.current) {
        event.preventDefault();
        setQuoteOpen(false);
        setPostcardOpen(false);
        return;
      }
      if (moreOpen.current || studioOpenRef.current) {
        event.preventDefault();
        moreOpen.current = false;
        studioOpenRef.current = false;
        suppressExit.current = true;
        setMore(false);
        setStudioOpen(false);
        window.setTimeout(() => {
          suppressExit.current = false;
        }, 400);
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      stop();
      window.removeEventListener('keydown', onKey);
      void setSystemImmersive(false);
    };
  }, [open, onClose]);

  useEffect(() => {
    setBg(art.url);
  }, [art.url]);

  useEffect(() => {
    if (!item) {
      setLiked(false);
      return;
    }
    setLiked(isLiked(`${item.source}:${item.sourceTrackId}`));
    // BIB-38 · 灵动岛点喜欢时，主窗口纯享页红心实时同步
    const sync = () => setLiked(isLiked(`${item.source}:${item.sourceTrackId}`));
    window.addEventListener('afterglow:favorites-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('afterglow:favorites-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, [item]);

  function scheduleHudHide() {
    window.clearTimeout(idle.current);
    idle.current = window.setTimeout(() => {
      if (moreOpen.current || studioOpenRef.current || overlayOpenRef.current) {
        scheduleHudHide();
        return;
      }
      hudVisibleRef.current = false;
      setHudVisible(false);
    }, 6000);
  }

  function wake(fromPress = false) {
    void fromPress;
    // 旧的「4 秒无操作淡到 22%」已停用：控制层要么完全隐藏，要么完整显示。
    if (hudVisibleRef.current) scheduleHudHide();
  }

  function toggleHud() {
    const next = !hudVisibleRef.current;
    hudVisibleRef.current = next;
    setHudVisible(next);
    window.clearTimeout(idle.current);
    if (next) scheduleHudHide();
    else {
      setStudioOpen(false);
      setMore(false);
    }
  }

  const HUD_IGNORE =
    'button, input, textarea, select, a, [role="dialog"], [role="toolbar"], .pure-controls, .pure-studio-bar, .pure-studio-drawer, .ag-stage-switcher, .pure-more, .pure-more-backdrop, .lq-backdrop, .ag-lyrics-cinema-pill, .capsule-composer, .lyric-quote-btn';

  function onHudPointerDown(event: ReactPointerEvent<HTMLElement>) {
    hudDown.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
  }

  function onHudPointerUp(event: ReactPointerEvent<HTMLElement>) {
    const down = hudDown.current;
    hudDown.current = null;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (down && down.id === event.pointerId && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 12) {
      hudTap.current = null;
      return;
    }
    if (pull.current?.active) return;
    const target = event.target as HTMLElement;
    if (target.closest(HUD_IGNORE)) {
      hudTap.current = null;
      return;
    }
    if (overlayOpenRef.current) return;
    const now = performance.now();
    const prev = hudTap.current;
    if (prev && now - prev.t <= 320 && Math.hypot(event.clientX - prev.x, event.clientY - prev.y) < 28) {
      hudTap.current = null;
      window.getSelection()?.removeAllRanges();
      toggleHud();
      return;
    }
    hudTap.current = { t: now, x: event.clientX, y: event.clientY };
  }

  useEffect(() => {
    if (!open) return;
    hudVisibleRef.current = false;
    setHudVisible(false);
    hudTap.current = null;
    return () => window.clearTimeout(idle.current);
  }, [open]);

  const effectivePlaying = isDemo ? demoPlaying : player.status === 'playing';
  const effectivePlayingRef = useRef(effectivePlaying);
  effectivePlayingRef.current = effectivePlaying;
  useEffect(() => {
    setLyricOffset(readLyricOffset(item?.key));
    firedCapsules.current.clear();
    setActiveEcho(null);
  }, [item?.key]);

  // BIB-33: 60fps beat vars on pure root
  useEffect(() => {
    const root = stageRef.current;
    if (!root || !open) return;
    const reset = () => {
      root.style.setProperty('--ag-beat-energy', '0');
      root.style.setProperty('--ag-beat-bass', '0');
      root.style.setProperty('--ag-beat-scale', '1');
      root.style.setProperty('--ag-beat-glow', '0');
    };
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (!effectivePlaying || reduced) {
      reset();
      return;
    }
    let frame = 0;
    let last = performance.now();
    let lastWrite = 0;
    let bass = 0.25;
    let energy = 0.25;
    let bassAvg = 0.3;
    let pulse = 0;
    const tick = (now: number) => {
      const dt = Math.min(50, now - last) / 1000;
      last = now;
      const e = readAudioEnergy(true);
      const t = now / 1000;
      const organicBeat = Math.pow(Math.max(0, Math.sin(t * Math.PI * 1.9)), 3);
      const organic = 0.22 + organicBeat * 0.34 + 0.06 * Math.sin(t * 0.7);
      bassAvg += (e.bass - bassAvg) * Math.min(1, dt * 1.8);
      const onset = Math.max(0, e.bass - bassAvg - 0.02) * 3.4;
      const livePulse = Math.min(1, onset + Math.max(0, e.bass - 0.4) * 0.8);
      const targetPulse = e.live ? livePulse : Math.max(livePulse, organicBeat * 0.7);
      pulse += (targetPulse - pulse) * (targetPulse > pulse ? 1 - Math.exp(-dt * 24) : 1 - Math.exp(-dt * 5));
      const bassTarget = Math.min(1, Math.max(e.bass, e.live ? e.bass * 0.6 : organic) + pulse * 0.18);
      const energyTarget = Math.min(1, Math.max(e.level, e.live ? e.level * 0.6 : organic * 0.85));
      bass += (bassTarget - bass) * Math.min(1, dt * 9);
      energy += (energyTarget - energy) * Math.min(1, dt * 7);
      if (now - lastWrite >= 16) {
        lastWrite = now;
        root.style.setProperty('--ag-beat-energy', energy.toFixed(3));
        root.style.setProperty('--ag-beat-bass', bass.toFixed(3));
        root.style.setProperty('--ag-beat-scale', (1 + Math.min(1, bass) * 0.045).toFixed(4));
        root.style.setProperty('--ag-beat-glow', Math.min(1, energy * 0.6 + pulse * 0.6).toFixed(3));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      reset();
    };
  }, [open, effectivePlaying]);

  const effectiveTime = isDemo ? demoTime : player.currentTime;
  const shiftedLyricTime = Math.max(0, effectiveTime + lyricOffset);

  const markers: WaveMarker[] = [];
  if (item) {
    if (item.source === 'showcase') {
      markers.push({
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
          markers.push({ id: c.id, time: markerTime, note: c.note || c.text, lyric: c.text });
        }
      }
    }
  }

  useEffect(() => {
    if (!open || isDemo || player.status !== 'playing' || markers.length === 0) return;
    const t = player.currentTime;
    for (const m of markers) {
      if (t < m.time - 2.0) firedCapsules.current.delete(m.id);
    }
    for (const m of markers) {
      if (firedCapsules.current.has(m.id)) continue;
      if (t >= m.time - 0.12 && t <= m.time + 1.2) {
        firedCapsules.current.add(m.id);
        setActiveEcho(m);
        if (echoTimer.current) window.clearTimeout(echoTimer.current);
        echoTimer.current = window.setTimeout(() => {
          echoTimer.current = 0;
          setActiveEcho(null);
        }, 3600);
        break;
      }
    }
  }, [open, isDemo, player.status, player.currentTime, item?.key, capsules]);
  const effectiveDuration = isDemo ? 30 : player.duration || (item ? item.durationMs / 1000 : 0);
  const effectiveLyrics = isDemo ? DEMO_LYRICS : player.lyrics;
  const effectiveTitle = item ? item.title : 'Afterglow · 示例曲';
  const effectiveArtist = item ? item.artist : 'Afterglow 试音厅 · 暗房余晖';
  const effectiveSeek = (t: number) => {
    if (isDemo) setDemoTime(Math.max(0, Math.min(30, t)));
    else player.seek(t);
  };
  const effectiveToggle = () => {
    if (isDemo) setDemoPlaying((v) => !v);
    else player.toggle();
  };

  const active = activeLyricIndex(effectiveLyrics, shiftedLyricTime);
  const current = lineText(effectiveLyrics[active], order, shown);

  function switchView() {
    if (wide || moreOpen.current || studioOpenRef.current || skipClick.current) {
      skipClick.current = false;
      return;
    }
    const next = view === 'cover' ? 'lyrics' : 'cover';
    setView(next);
    localStorage.setItem(VIEW_KEY, next);
  }

  function onTouchStart(event: TouchEvent) {
    const target = event.target as HTMLElement;
    if (target.closest('.lyric-scroll, .pure-controls, .pure-exit, .pure-more, .pure-more-backdrop, .pure-studio-bar, .pure-studio-drawer, .ag-stage-switcher')) return;
    const point = event.changedTouches[0];
    touch.current = { x: point.clientX, y: point.clientY };
  }

  function triggerHeartFavorite() {
    if (!item || isDemo) {
      setLiked((v) => !v);
      setHeartBurst((n) => n + 1);
      return;
    }
    const next = toggleLiked(`${item.source}:${item.sourceTrackId}`);
    rememberLiked(
      {
        key: item.key,
        title: item.title,
        artist: item.artist,
        album: item.album,
        durationMs: item.durationMs,
        source: item.source,
        sourceName: item.sourceName,
        sourceTrackId: item.sourceTrackId,
      },
      next,
    );
    setLiked(next);
    setHeartBurst((n) => n + 1);
  }

  function onTouchEnd(event: TouchEvent) {
    if (!touch.current) return;
    const point = event.changedTouches[0];
    const dy = point.clientY - touch.current.y;
    const dx = point.clientX - touch.current.x;
    touch.current = null;
    // Horizontal swipe on mobile stage cover area with strict axis lock
    if (!wide && view === 'cover' && !isDemo && Math.abs(dx) > 55 && Math.abs(dy) < 35) {
      if (dx < 0) player.next();
      else player.prev();
    }
  }


  function onPullDown(event: ReactPointerEvent<HTMLElement>) {
    if (wide || event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('.lyric-scroll, .pure-controls, .pure-exit, .pure-more, .pure-more-backdrop, .pure-studio-bar, .pure-studio-drawer, .ag-stage-switcher, input, .pure-playability-row')) return;
    if (moreOpen.current || studioOpenRef.current) return;
    const now = performance.now();
    pull.current = { id: event.pointerId, x: event.clientX, y: event.clientY, t: now, lastY: event.clientY, lastT: now, vy: 0, active: false };
  }

  function onPullMove(event: ReactPointerEvent<HTMLElement>) {
    const g = pull.current;
    if (!g || g.id !== event.pointerId) return;
    const dy = event.clientY - g.y;
    const dx = event.clientX - g.x;
    if (!g.active) {
      if (dy > 10 && dy > Math.abs(dx) * 1.2) {
        g.active = true;
        setPulling(true);
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* ignore */ }
      } else if (Math.abs(dx) > 12 || dy < -10) {
        pull.current = null;
        return;
      } else {
        return;
      }
    }
    const now = performance.now();
    const dt = Math.max(1, now - g.lastT);
    g.vy = (event.clientY - g.lastY) / dt;
    g.lastY = event.clientY;
    g.lastT = now;
    setPullY(Math.max(0, dy));
  }

  function onPullUp(event: ReactPointerEvent<HTMLElement>) {
    const g = pull.current;
    if (!g || g.id !== event.pointerId) return;
    pull.current = null;
    if (!g.active) return;
    const dy = event.clientY - g.y;
    setPulling(false);
    skipClick.current = true;
    window.setTimeout(() => { skipClick.current = false; }, 60);
    const flick = g.vy > 0.55 && dy > 36;
    if (dy > 110 || flick) {
      setPullLeaving(true);
      setPullY(window.innerHeight);
      window.setTimeout(() => onClose(), 240);
    } else {
      setPullY(0);
    }
  }

  function onPullCancel() {
    if (pull.current?.active) {
      setPulling(false);
      setPullY(0);
    }
    pull.current = null;
  }

  function openMore() {
    const box = moreButton.current?.getBoundingClientRect();
    if (box) {
      setAnchor({
        right: window.innerWidth - box.right,
        bottom: window.innerHeight - box.top + 12,
      });
    }
    setMore(true);
    window.clearTimeout(idle.current);
    scheduleHudHide();
  }

  function closeMore() {
    moreOpen.current = false;
    setMore(false);
    wake();
  }

  const isChoreography = uiConfig.lyricLayout === 'kinetic';
  const lyricsPane = effectiveLyrics.length === 0 ? (
    <p className="pure-lyric-empty">{player.lyricWarning || '这首歌还没有歌词'}</p>
  ) : isChoreography ? (
    <ChoreographyStage
      lines={effectiveLyrics}
      active={active}
      now={shiftedLyricTime}
      playing={effectivePlaying}
      showTranslation={shown.translation}
      showRomanization={shown.romanization}
      fontStyle={purePrefs.lyricFont}
      onSeek={effectiveSeek}
    />
  ) : (
    <LyricStack
      pure
      lines={effectiveLyrics}
      active={active}
      onSeek={effectiveSeek}
      path={purePrefs.lyricPath}
      fontStyle={purePrefs.lyricFont}
      trackMeta={{ title: effectiveTitle, artist: effectiveArtist }}
      layout={uiConfig.lyricLayout}
      now={shiftedLyricTime}
      onOpenQuote={(i) => {
        setQuoteIndex(i);
        setStudioOpen(false);
        setQuoteOpen(true);
      }}
    />
  );

  const stageVisual = (
    <div
      className="pure-vinyl-wrap"
      data-stage-cover="true"
      onDoubleClick={(e) => {
        e.stopPropagation();
        triggerHeartFavorite();
      }}
      onTouchEnd={(e) => {
        const now = Date.now();
        if (now - lastTapRef.current < 280) {
          e.stopPropagation();
          lastTapRef.current = 0;
          triggerHeartFavorite();
        } else {
          lastTapRef.current = now;
        }
      }}
    >
      {stageMode === 'vinyl' && (
        <RhythmVisualizer mode={purePrefs.visualizer} playing={effectivePlaying} variant="orbit" />
      )}
      <StageVisual
        mode={stageMode}
        coverUrl={art.url}
        fallback={art.fallback}
        title={effectiveTitle}
        artist={effectiveArtist}
        playing={effectivePlaying}
        compact={wide}
        onActivate={switchView}
      />
      {heartBurst > 0 && (
        <span
          key={heartBurst}
          className={liked ? 'ag-heart-burst is-liked' : 'ag-heart-burst is-unliked'}
          data-heart-burst="true"
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" width="54" height="54">
            <path
              d="M12 19.5s-6.8-4.2-6.8-9.1A3.8 3.8 0 0 1 12 7.6a3.8 3.8 0 0 1 6.8 2.8c0 4.9-6.8 9.1-6.8 9.1z"
              fill={liked ? 'currentColor' : 'none'}
              stroke="currentColor"
              strokeWidth="1.7"
            />
          </svg>
        </span>
      )}
    </div>
  );

  const cover = (
    <div className="pure-cover-block">
      {stageVisual}
      <h2>{effectiveTitle}</h2>
      <p className="pure-artist">{effectiveArtist}</p>
      {current && <p className={`pure-now-line lyric-font-${purePrefs.lyricFont}`}>{current}</p>}
      {isDemo && (
        <button
          type="button"
          className="pure-showcase-cta primary-button spring-press"
          onClick={() => player.playShowcase()}
        >
          试听示例曲
        </button>
      )}
    </div>
  );

  return (
    <section
      ref={stageRef}
      className={`pure pure-mode-${stageMode} ${wide ? 'pure-wide' : 'pure-stack'} ${hudVisible ? 'hud-visible' : 'hud-hidden'} ${more ? 'more-open' : ''} ${studioOpen ? 'studio-open' : ''} ${open ? 'is-open' : 'is-leaving'}`}
      data-stage-mode={stageMode}
      data-lyric-layout={uiConfig.lyricLayout}
      aria-label="纯享"
      onMouseMove={() => wake(false)}
      onPointerDown={() => wake(true)}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onPointerDownCapture={(event) => {
        onHudPointerDown(event);
        onPullDown(event);
      }}
      onPointerMove={onPullMove}
      onPointerUp={(event) => {
        const wasPull = Boolean(pull.current?.active);
        onPullUp(event);
        if (!wasPull) onHudPointerUp(event);
      }}
      onPointerCancel={onPullCancel}
      style={
        pullY > 0 || pulling
          ? {
              transform: `translate3d(0, ${pullY}px, 0) scale(${1 - Math.min(pullY / 1800, 0.04)})`,
              transition: pulling ? 'none' : pullLeaving ? 'transform 0.24s cubic-bezier(0.4, 0, 1, 1)' : 'transform 0.42s cubic-bezier(0.22, 1.2, 0.36, 1)',
              borderRadius: pullY > 0 ? '22px 22px 0 0' : undefined,
            }
          : undefined
      }
    >
      <div className="pure-grab pure-chrome" aria-hidden="true" />
      <FluidMeshBg playing={effectivePlaying} coverUrl={art.fallback ? undefined : bg} backdropMode={uiConfig.pureBackdrop} />
      <KineticAudioCanvas playing={effectivePlaying} activeIndex={active} hudVisible={hudVisible} />
      <AmbientFlow active={effectivePlaying} />
      <RhythmVisualizer mode={purePrefs.visualizer} playing={effectivePlaying} variant="backdrop" />
      <StageAtmosphere
        containerRef={stageRef}
        active={open}
        filmGrain={uiConfig.atmoFilmGrain}
        rainGlass={uiConfig.atmoRainGlass}
        vignette={uiConfig.atmoVignette}
        pointerRipple={uiConfig.atmoPointerRipple}
      />

      {/* Top Left Exit */}
      <button type="button" className="pure-exit pure-chrome" aria-label="退出纯享" onClick={onClose}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      </button>

      {/* Centered Frosted 5-Mode Stage Switcher Pill Bar */}
      <div className="ag-stage-switcher pure-chrome" role="group" aria-label="播放舞台切换">
        {STAGE_MODE_META.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={stageMode === opt.id ? 'ag-stage-pill on' : 'ag-stage-pill'}
            aria-pressed={stageMode === opt.id}
            data-stage-option={opt.id}
            title={opt.desc}
            onClick={(e) => {
              e.stopPropagation();
              updateUiConfig({ stageMode: opt.id });
            }}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* Top Right Pure Aesthetic Studio Bar */}
      <div className="pure-studio-bar pure-chrome" role="toolbar" aria-label="纯享视觉定制">
        <button
          type="button"
          className={studioOpen ? 'pure-studio-toggle on' : 'pure-studio-toggle'}
          aria-expanded={studioOpen}
          aria-label="歌词路径 · 艺术字 · 旋律"
          title="歌词路径 · 艺术字 · 旋律"
          onClick={() => {
            const next = !studioOpen;
            setStudioOpen(next);
            if (next) {
              window.clearTimeout(idle.current);
            } else {
              wake();
            }
          }}
        >
          <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
            <path d="M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
        </button>
        <button
          type="button"
          className="pure-postcard-icon"
          title="生成暗房胶片明信片"
          aria-label="生成暗房胶片明信片"
          onClick={() => {
            setStudioOpen(false);
            setPostcardOpen(true);
          }}
        >
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
            <rect x="3" y="5" width="18" height="14" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <circle cx="9" cy="10.5" r="1.6" fill="currentColor" />
            <path d="M4.5 16.5l4.2-4.2 3.3 3.1 2.5-2.3 5 3.9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>

      {/* Smoked-Glass Studio Popover */}
      {studioOpen && (
        <div className="pure-studio-drawer" role="dialog" aria-label="歌词路径与艺术字体设置" onClick={(e) => e.stopPropagation()}>
          <div className="pure-studio-section">
            <div className="pure-studio-label">
              <span>纯享模式</span>
              <small>{uiConfig.lyricLayout === 'kinetic' ? 'MV 4 镜头动感分镜' : '经典流体滚动'}</small>
            </div>
            <div className="pure-studio-chips">
              <button
                type="button"
                className={uiConfig.lyricLayout === 'kinetic' ? 'pure-chip on' : 'pure-chip'}
                data-pure-mode-toggle="kinetic"
                onClick={() => updateUiConfig({ lyricLayout: 'kinetic' })}
              >
                动感分镜
              </button>
              <button
                type="button"
                className={uiConfig.lyricLayout !== 'kinetic' ? 'pure-chip on' : 'pure-chip'}
                data-pure-mode-toggle="classic"
                onClick={() => updateUiConfig({ lyricLayout: 'cinema' })}
              >
                经典流体
              </button>
            </div>
          </div>
          <div className="pure-studio-section">
            <div className="pure-studio-label">
              <span>纯享背景</span>
              <small>{uiConfig.pureBackdrop === 'blurred-cover' ? '唱片柔焦 · 透出封面原图' : '极光流体 · 封面取色暗房'}</small>
            </div>
            <div className="pure-studio-chips">
              <button
                type="button"
                className={uiConfig.pureBackdrop !== 'blurred-cover' ? 'pure-chip on' : 'pure-chip'}
                data-pure-backdrop-toggle="aurora"
                onClick={() => updateUiConfig({ pureBackdrop: 'aurora' })}
              >
                极光流体
              </button>
              <button
                type="button"
                className={uiConfig.pureBackdrop === 'blurred-cover' ? 'pure-chip on' : 'pure-chip'}
                data-pure-backdrop-toggle="blurred-cover"
                onClick={() => updateUiConfig({ pureBackdrop: 'blurred-cover' })}
              >
                唱片柔焦
              </button>
            </div>
            <div className="pure-studio-label pure-roma-label" style={{ marginTop: 10 }}>
              <span>
                随专辑封面变色
                <small>切歌自动随唱片切换极光、声波与整机强调色</small>
              </span>
              <button
                type="button"
                className={uiConfig.coverAutoColor ? 'gold-switch on' : 'gold-switch'}
                role="switch"
                aria-checked={uiConfig.coverAutoColor}
                aria-label="随专辑封面变色"
                data-album-sync-toggle="pure-studio"
                onClick={() => updateUiConfig({ coverAutoColor: !uiConfig.coverAutoColor })}
              />
            </div>
          </div>
          <div className="pure-studio-section">
            <div className="pure-studio-label">
              <span>歌词样式</span>
            </div>
            <LyricLayoutPicker bare />
          </div>
          <div className="pure-studio-section">
            <div className="pure-studio-label">
              <span>歌词显示路径</span>
              <small>{LYRIC_PATH_OPTIONS.find((p) => p.id === purePrefs.lyricPath)?.desc}</small>
            </div>
            <div className="pure-studio-chips">
              {LYRIC_PATH_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={purePrefs.lyricPath === opt.id ? 'pure-chip on' : 'pure-chip'}
                  onClick={() => updatePurePrefs({ lyricPath: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pure-studio-section">
            <div className="pure-studio-label">
              <span>艺术字体风格</span>
              <small>6 套精选排版</small>
            </div>
            <div className="pure-studio-fonts">
              {LYRIC_FONT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={purePrefs.lyricFont === opt.id ? 'pure-font-card on' : 'pure-font-card'}
                  onClick={() => updatePurePrefs({ lyricFont: opt.id })}
                >
                  <span className={`pure-font-sample lyric-font-${opt.id}`}>{opt.preview}</span>
                  <small>{opt.label}</small>
                </button>
              ))}
            </div>
          </div>

          <div className="pure-studio-section">
            <div className="pure-studio-label">
              <span>歌词时间偏移</span>
              <small className="ag-tabular">{lyricOffset === 0 ? '原同步 0.0s' : `${lyricOffset > 0 ? '+' : ''}${lyricOffset.toFixed(1)}s`}</small>
            </div>
            <div className="pure-offset-row">
              {[-0.2, -0.1, 0, 0.1, 0.2].map((delta) => (
                <button
                  key={delta}
                  type="button"
                  className={delta === 0 && lyricOffset === 0 ? 'pure-chip on' : 'pure-chip'}
                  onClick={() => {
                    const next = delta === 0 ? 0 : Math.max(-5, Math.min(5, Math.round((lyricOffset + delta) * 10) / 10));
                    setLyricOffset(next);
                    saveLyricOffset(item?.key, next);
                  }}
                >
                  {delta === 0 ? '归零' : `${delta > 0 ? '+' : ''}${delta.toFixed(1)}s`}
                </button>
              ))}
            </div>
          </div>

          <div className="pure-studio-section">
            <div className="pure-studio-label pure-roma-label">
              <span>
                歌词音译
                <small>开启后在歌词下方显示罗马音 / 音译注音，支持自带音译轨与日韩离线自动音译</small>
              </span>
              <button
                type="button"
                className={showRoma ? 'gold-switch on' : 'gold-switch'}
                role="switch"
                aria-checked={showRoma}
                aria-label="歌词音译"
                data-roma-toggle="pure-studio"
                onClick={() => setShowRoma(!showRoma)}
              />
            </div>
            <div className="pure-studio-label pure-roma-label" style={{ marginTop: 10 }}>
              <span>
                歌词翻译
                <small>默认关闭；开启后在原文下方显示翻译轨，可随时关闭</small>
              </span>
              <button
                type="button"
                className={visibility.translation ? 'gold-switch on' : 'gold-switch'}
                role="switch"
                aria-checked={visibility.translation}
                aria-label="歌词翻译"
                data-translation-toggle="pure-studio"
                onClick={() => setVisibility('translation', !visibility.translation)}
              />
            </div>
          </div>

          <div className="pure-studio-section">
            <div className="pure-studio-label">
              <span>动感旋律可视化</span>
              <small>随音频低频实时脉动</small>
            </div>
            <div className="pure-studio-chips">
              {VISUALIZER_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={purePrefs.visualizer === opt.id ? 'pure-chip on' : 'pure-chip'}
                  onClick={() => updatePurePrefs({ visualizer: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pure-studio-section">
            <div className="pure-studio-label">
              <span>舞台氛围图层</span>
              <small>自由叠加暗房光影与触感</small>
            </div>
            <div className="pure-studio-chips">
              {([
                { key: 'atmoFilmGrain', label: '胶片颗粒' },
                { key: 'atmoRainGlass', label: '雨滴玻璃' },
                { key: 'atmoVignette', label: '暗房暗角' },
                { key: 'atmoPointerRipple', label: '指尖涟漪' },
              ] as const).map((layer) => {
                const on = uiConfig[layer.key];
                return (
                  <button
                    key={layer.key}
                    type="button"
                    className={on ? 'pure-chip on' : 'pure-chip'}
                    aria-pressed={on}
                    data-pure-atmo={layer.key}
                    onClick={() => updateUiConfig({ [layer.key]: !on })}
                  >
                    {layer.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div className="pure-body">
        {stageMode === 'lyrics' ? (
          <>
            <StageVisual
              mode="lyrics"
              coverUrl={art.url}
              fallback={art.fallback}
              title={effectiveTitle}
              artist={effectiveArtist}
              playing={effectivePlaying}
              compact={wide}
            />
            <div className="pure-lyrics">{lyricsPane}</div>
          </>
        ) : wide ? (
          <>
            <div className="pure-side">{cover}</div>
            <div className="pure-lyrics">{lyricsPane}</div>
          </>
        ) : view === 'cover' ? (
          cover
        ) : (
          <div
            className="pure-lyrics"
            onClick={(event) => {
              const target = event.target as HTMLElement;
              if (target.closest('.verse, button, .capsule-composer')) return;
              switchView();
            }}
          >
            {lyricsPane}
          </div>
        )}
      </div>

      <div ref={controlsRef} className="pure-controls pure-chrome">
        <div className="pure-controls-inner">
          {!wide && stageMode !== 'lyrics' && (
            <div className="pure-dots" aria-hidden="true">
              <i className={view === 'cover' ? 'on' : ''} />
              <i className={view === 'lyrics' ? 'on' : ''} />
            </div>
          )}
          {activeEcho && (
            <div className="ag-capsule-whisper pure-whisper" role="status" aria-live="polite">
              <span className="ag-capsule-whisper-tag">歌词胶囊</span>
              <span className="ag-capsule-whisper-sep">·</span>
              <span className="ag-capsule-whisper-text">“{activeEcho.note}”</span>
            </div>
          )}
          <SeekBar
            current={effectiveTime}
            duration={effectiveDuration}
            onSeek={effectiveSeek}
            playing={effectivePlaying}
            markers={markers}
            activeMarkerId={activeEcho?.id ?? null}
            loopA={isDemo ? null : player.loopA}
            loopB={isDemo ? null : player.loopB}
          />
          {!isDemo && (
            <div className="pure-playability-row" role="group" aria-label="倍速与 A-B 循环">
              <button
                type="button"
                className={player.playbackRate !== 1 ? 'pure-play-pill on ag-tabular' : 'pure-play-pill ag-tabular'}
                aria-label="切换播放倍速"
                data-playback-rate={player.playbackRate}
                onClick={() => player.cyclePlaybackRate()}
                title="点击切换变速不变调 (0.5x–1.5x)"
              >
                {player.playbackRate.toFixed(player.playbackRate % 1 === 0 ? 1 : 2).replace(/0$/, '')}x
              </button>
              <button
                type="button"
                className={player.varispeed && Math.abs(player.playbackRate - 0.85) < 0.02 ? 'pure-play-pill on' : 'pure-play-pill'}
                data-night-vinyl="pure"
                aria-pressed={player.varispeed && Math.abs(player.playbackRate - 0.85) < 0.02}
                title="深夜黑胶 Slowed+Reverb：0.85x 变速变调 + 暖色混响 + 轻黑胶底噪"
                onClick={() => {
                  const on = player.varispeed && Math.abs(player.playbackRate - 0.85) < 0.02;
                  if (on) {
                    player.setVarispeed(false);
                    player.setPlaybackRate(1);
                    updateDspSettings({ reverbMode: 'off' });
                  } else {
                    player.setVarispeed(true);
                    player.setPlaybackRate(0.85);
                    updateDspSettings({ reverbMode: 'vinyl_room', reverbWet: 0.3, tubeDrive: 35 });
                    if ((getAmbienceLevels().vinyl ?? 0) < 0.05) void setAmbienceLevel('vinyl', 0.06);
                  }
                }}
              >
                🌙 黑胶
              </button>
              <button
                type="button"
                className={player.loopA !== null ? 'pure-play-pill on' : 'pure-play-pill'}
                aria-label="A-B 段落循环"
                data-ab-state={player.loopA === null ? 'off' : player.loopB === null ? 'a' : 'ab'}
                onClick={() => player.cycleLoopAB()}
                title="点 1 下设 A 点，点 2 下设 B 点循环，点 3 下取消"
              >
                {player.loopA === null
                  ? 'A-B'
                  : player.loopB === null
                    ? 'A 已定 · 设 B'
                    : 'A–B 循环'}
              </button>
              {player.loopA !== null && (
                <button
                  type="button"
                  className="pure-play-pill-clear"
                  aria-label="清除 A-B 循环"
                  onClick={() => player.clearLoopAB()}
                >
                  ×
                </button>
              )}
            </div>
          )}
          <div className="pure-transport">
            <button
              type="button"
              aria-label={liked ? '取消喜欢' : '喜欢'}
              disabled={isDemo}
              onClick={() => {
                if (!item) return;
                const next = toggleLiked(`${item.source}:${item.sourceTrackId}`);
                rememberLiked(
                  {
                    key: item.key,
                    title: item.title,
                    artist: item.artist,
                    album: item.album,
                    durationMs: item.durationMs,
                    source: item.source,
                    sourceName: item.sourceName,
                    sourceTrackId: item.sourceTrackId,
                  },
                  next,
                );
                setLiked(next);
              }}
            >
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <path d="M12 19s-6.2-3.8-6.2-8.2A3.4 3.4 0 0 1 12 8a3.4 3.4 0 0 1 6.2 2.8C18.2 15.2 12 19 12 19z" fill={liked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" />
              </svg>
            </button>
            <button type="button" aria-label="上一首" onClick={player.prev} disabled={isDemo || (player.playMode !== 'loop' && player.index <= 0)}>
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M6 5h2.2v14H6V5zm12.8 0v14L9.2 12l9.6-7z" /></svg>
            </button>
            <button type="button" className="pure-play" aria-label={effectivePlaying ? '暂停' : '播放'} onClick={effectiveToggle}>
              {effectivePlaying ? (
                <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="currentColor" d="M6 4h4.2v16H6V4zm7.8 0H18v16h-4.2V4z" /></svg>
              ) : (
                <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="currentColor" d="M8 5.2v13.6l11-6.8L8 5.2z" /></svg>
              )}
            </button>
            <button type="button" aria-label="下一首" onClick={player.next} disabled={isDemo || (player.playMode === 'order' && player.index >= player.queueLength - 1)}>
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M15.8 5H18v14h-2.2V5zM5.2 5l9.6 7-9.6 7V5z" /></svg>
            </button>
            <button type="button" ref={moreButton} aria-label="歌词设置" aria-expanded={more} onClick={() => (more ? closeMore() : openMore())}>
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <circle cx="6" cy="12" r="1.7" fill="currentColor" />
                <circle cx="12" cy="12" r="1.7" fill="currentColor" />
                <circle cx="18" cy="12" r="1.7" fill="currentColor" />
              </svg>
            </button>
          </div>
        </div>
      </div>
      {more && <PureMore wide={wide} anchor={anchor} onClose={closeMore} />}
          <FilmPostcard
        open={postcardOpen}
        onClose={() => setPostcardOpen(false)}
        title={effectiveTitle}
        artist={effectiveArtist}
        coverUrl={art.url}
        coverFallback={art.fallback}
        lyrics={effectiveLyrics}
        activeIndex={active}
        fontStyle={purePrefs.lyricFont}
      />
      <LyricQuoteModal
        open={quoteOpen}
        onClose={() => setQuoteOpen(false)}
        title={effectiveTitle}
        artist={effectiveArtist}
        coverUrl={art.url}
        coverFallback={art.fallback}
        lyrics={effectiveLyrics}
        initialIndex={quoteIndex}
        trackKey={item?.key}
        fontStyle={purePrefs.lyricFont}
      />
    </section>
  );
}

function PureMore({ wide, anchor, onClose }: { wide: boolean; anchor: { right: number; bottom: number }; onClose: () => void }) {
  const [order, setOrder] = useLyricOrder();
  const [visibility, setShown] = useLyricVisibility();
  const [showRoma, setShowRoma] = useShowRoma();
  const shown = { ...visibility, romanization: showRoma };
  const [sorting, setSorting] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const hintTimer = useRef(0);
  const visibleCount = ROLES.filter((role) => shown[role]).length;
  const leading = LYRIC_ROLE_LABEL[order[0]];

  useEffect(() => () => window.clearTimeout(hintTimer.current), []);

  function toggle(role: LyricRole) {
    if (shown[role] && visibleCount <= 1) {
      setHint('至少保留一行歌词');
      window.clearTimeout(hintTimer.current);
      hintTimer.current = window.setTimeout(() => setHint(null), 1800);
      return;
    }
    if (role === 'romanization') setShowRoma(!showRoma);
    else setShown(role, !shown[role]);
  }

  return (
    <>
      <div className="pure-more-backdrop" onClick={onClose} />
      <div
        className={wide ? 'pure-more pure-more-pop' : 'pure-more pure-more-sheet'}
        style={wide ? { right: anchor.right, bottom: anchor.bottom } : undefined}
        role="dialog"
        aria-label="歌词设置"
      >
        {sorting ? (
          <>
            <div className="pure-more-head">
              <button type="button" className="pure-more-back" aria-label="返回" onClick={() => setSorting(false)}>
                ‹
              </button>
              <strong>排序</strong>
            </div>
            {order.map((role, index) => (
              <div className="pure-more-row" key={role}>
                <span>{LYRIC_ROLE_LABEL[role]}</span>
                <span className="pure-more-arrows">
                  <button type="button" aria-label={`上移${LYRIC_ROLE_LABEL[role]}`} disabled={index === 0} onClick={() => setOrder(moveLyricRole(order, role, index - 1))}>
                    ↑
                  </button>
                  <button type="button" aria-label={`下移${LYRIC_ROLE_LABEL[role]}`} disabled={index === order.length - 1} onClick={() => setOrder(moveLyricRole(order, role, index + 1))}>
                    ↓
                  </button>
                </span>
              </div>
            ))}
          </>
        ) : (
          <>
            {ROLES.map((role) => {
              const locked = shown[role] && visibleCount <= 1;
              return (
                <div className="pure-more-row" key={role}>
                  <span>{LYRIC_ROLE_LABEL[role]}</span>
                  <button
                    type="button"
                    className={shown[role] ? `gold-switch on${locked ? ' is-locked' : ''}` : 'gold-switch'}
                    aria-pressed={shown[role]}
                    aria-disabled={locked}
                    aria-label={LYRIC_ROLE_LABEL[role]}
                    onClick={() => toggle(role)}
                  />
                </div>
              );
            })}
            <button type="button" className="pure-more-row pure-more-sort" onClick={() => setSorting(true)}>
              <span>排序</span>
              <span className="pure-more-sort-side">
                <span className="pure-more-sort-hint">{leading}在前</span>
                <span className="pure-more-chevron" aria-hidden="true">›</span>
              </span>
            </button>
          </>
        )}
      </div>
      {hint && <div className="pure-hint" role="status">{hint}</div>}
    </>
  );
}
