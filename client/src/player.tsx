/** 播放器状态。支持双轨 <audio> 真叠化交叉淡入淡出（deckA / deckB）、余晖试音厅实时合成器、DSP 调音台、队列插播/移除、声音日记、断点续播与日落定时。 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import type { LyricLine } from '../../shared/types';
import { getLyrics, getPlayback } from './api';
import { rememberRecent } from './shell/history';
import { recordTrackPlay } from './library/trackStats';
import { Capacitor } from '@capacitor/core';
import { isNativePlaybackPlatform, nativePlayback, usesNativePlayback } from './playback-native';
import { computeResumeSnapshot, shouldAcceptNativeEvent } from './playback-logic';
import { hasPhoneLocalTrack, resolvePhoneLocalPlayback } from './standalone/dispatch';
import { makeShowcaseSvgCover, resolveCover } from './covers/resolve';
import { applyPalette, DEFAULT_PALETTE, extractCoverPalette } from './covers/palette';
import { FAVORITES_CHANGED_EVENT, isLiked, toggleLiked } from './pure/likes';
import { rememberLiked } from './shell/history';
import { setDspOutputVolume } from './audio/dspEngine';
import {
  bindAudioElement,
  clearExternalBypassNotice,
  isDspHooked,
  microFadeIn,
  microFadeOut,
  restoreMicroGain,
  unlockAudioGraph,
} from './audio/energy';
import {
  getDspSettings,
  registerSleepComplete,
  triggerTrackEndSleepIfArmed,
} from './audio/dspEngine';
import { stopAllAmbience } from './audio/ambienceEngine';
import {
  SHOWCASE_DURATION_SEC,
  SHOWCASE_LYRICS,
  SHOWCASE_TRACK,
  SHOWCASE_TRACKS,
  showcaseEngine,
  type ShowcaseMoodId,
} from './audio/showcaseSynth';
import { recordJournalSession, updateJournalSessionDuration } from './personal/SoundJournal';

function makeShowcaseSvgCoverSafe(trackId: string): string {
  // 与封面解析保持一致的示例唱片封面，灵动岛直接使用。
  return makeShowcaseSvgCover(trackId);
}

function paletteToIsland(accent: string, glow: string) {
  const rgb = (hex: string) => {
    const n = parseInt(hex.replace('#', ''), 16);
    return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
  };
  return { accentHex: accent, accentRgb: rgb(accent), secondaryHex: glow, secondaryRgb: rgb(glow) };
}

export interface QueueItem {
  key: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  source: string;
  sourceName: string;
  sourceTrackId: string;
}

export interface LoopLineRange {
  index: number;
  start: number;
  end: number;
}

type Status = 'idle' | 'loading' | 'playing' | 'paused' | 'error';
export type PlayMode = 'order' | 'loop' | 'one' | 'shuffle';
export const PLAYBACK_RATES = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5] as const;
export type PlaybackRate = (typeof PLAYBACK_RATES)[number];

const FEEL_KEY = 'afterglow.playback.feel.v1';
interface PlaybackFeel {
  varispeed: boolean;
  /** null = 跟随黑胶/变速变调自动开启 */
  tapeStopInertia: boolean | null;
}
function loadFeel(): PlaybackFeel {
  try {
    const raw = localStorage.getItem(FEEL_KEY);
    if (!raw) return { varispeed: false, tapeStopInertia: null };
    const p = JSON.parse(raw) as Partial<PlaybackFeel>;
    return {
      varispeed: p.varispeed === true,
      tapeStopInertia: typeof p.tapeStopInertia === 'boolean' ? p.tapeStopInertia : null,
    };
  } catch {
    return { varispeed: false, tapeStopInertia: null };
  }
}
function saveFeel(f: PlaybackFeel): void {
  try {
    localStorage.setItem(FEEL_KEY, JSON.stringify(f));
  } catch {
    /* ignore */
  }
}
let preservesPitchPref = !loadFeel().varispeed;

function applyAudioPlaybackRate(el: HTMLAudioElement | null, rate: number): void {
  if (!el) return;
  const extended = el as HTMLAudioElement & {
    preservesPitch?: boolean;
    webkitPreservesPitch?: boolean;
    mozPreservesPitch?: boolean;
  };
  try {
    extended.preservesPitch = preservesPitchPref;
    extended.webkitPreservesPitch = preservesPitchPref;
    extended.mozPreservesPitch = preservesPitchPref;
    el.playbackRate = rate;
  } catch {
    // ignore
  }
}
type DeckId = 'A' | 'B';

interface PlayerState {
  item: QueueItem | null;
  queue: QueueItem[];
  queueLength: number;
  index: number;
  status: Status;
  currentTime: number;
  duration: number;
  volume: number;
  lyrics: LyricLine[];
  lyricWarning: string | null;
  error: string | null;
  expanded: boolean;
  loopLine: LoopLineRange | null;
  playbackRate: number;
  loopA: number | null;
  loopB: number | null;
  /** 变速变调（黑胶式）：true 时倍速同时改变音高 */
  varispeed: boolean;
  /** 唱盘启停惯性（解析后的实际开关） */
  tapeStopInertia: boolean;
}

const RESUME_KEY = 'afterglow.resume.v1';

interface SavedResume {
  queue: QueueItem[];
  index: number;
  time: number;
}

function loadSavedResume(): SavedResume | null {
  try {
    const raw = localStorage.getItem(RESUME_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedResume>;
    if (!Array.isArray(parsed.queue) || parsed.queue.length === 0) return null;
    const queue = parsed.queue.filter((q) => q && q.source !== 'showcase' && q.sourceTrackId);
    if (queue.length === 0) return null;
    const index = Math.max(0, Math.min(queue.length - 1, Number(parsed.index) || 0));
    const time = Math.max(0, Number(parsed.time) || 0);
    return { queue, index, time };
  } catch {
    return null;
  }
}

function makeInitialState(): { state: PlayerState; restoredTime: number } {
  const saved = loadSavedResume();
  if (!saved) {
    return {
      state: {
        item: null,
        queue: [],
        queueLength: 0,
        index: 0,
        status: 'idle',
        currentTime: 0,
        duration: 0,
        volume: 0.9,
        lyrics: [],
        lyricWarning: null,
        error: null,
        expanded: false,
        loopLine: null,
        playbackRate: 1,
        varispeed: loadFeel().varispeed,
        tapeStopInertia: (() => { const f = loadFeel(); return f.tapeStopInertia ?? f.varispeed; })(),
        loopA: null,
        loopB: null,
      },
      restoredTime: 0,
    };
  }
  const item = saved.queue[saved.index];
  return {
    state: {
      item,
      queue: saved.queue,
      queueLength: saved.queue.length,
      index: saved.index,
      status: 'paused',
      currentTime: saved.time,
      duration: item.durationMs ? item.durationMs / 1000 : 0,
      volume: 0.9,
      lyrics: [],
      lyricWarning: null,
      error: null,
      expanded: false,
      loopLine: null,
      playbackRate: 1,
      varispeed: loadFeel().varispeed,
      tapeStopInertia: (() => { const f = loadFeel(); return f.tapeStopInertia ?? f.varispeed; })(),
      loopA: null,
      loopB: null,
    },
    restoredTime: saved.time,
  };
}

interface PlayerApi extends PlayerState {
  playQueue: (items: QueueItem[], index: number) => void;
  playShowcase: (moodId?: ShowcaseMoodId, startAtSec?: number) => void;
  playNext: (item: QueueItem) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (time: number) => void;
  setVolume: (volume: number) => void;
  setExpanded: (expanded: boolean) => void;
  setLoopLine: (range: LoopLineRange | null) => void;
  setPlaybackRate: (rate: number) => void;
  cyclePlaybackRate: () => void;
  setVarispeed: (on: boolean) => void;
  setTapeStopInertia: (on: boolean) => void;
  setLoopA: (time?: number) => void;
  setLoopB: (time?: number) => void;
  clearLoopAB: () => void;
  cycleLoopAB: () => void;
  playMode: PlayMode;
  cyclePlayMode: () => void;
}

const PlayerContext = createContext<PlayerApi | null>(null);

export function PlayerProvider({ children }: { children: ReactNode }) {
  const init = useRef(makeInitialState());
  const deckARef = useRef<HTMLAudioElement>(null);
  const deckBRef = useRef<HTMLAudioElement>(null);
  const activeDeckRef = useRef<DeckId>('A');
  const outgoingDeckRef = useRef<HTMLAudioElement | null>(null);
  const crossfadeRafRef = useRef<number>(0);
  const volumeRef = useRef<number>(init.current.state.volume);
  const playbackRateRef = useRef<number>(1);
  const feelRef = useRef<PlaybackFeel>(loadFeel());
  const tapeRafRef = useRef<number>(0);
  const tapeActiveRef = useRef<boolean>(false);
  const loopARef = useRef<number | null>(null);
  const loopBRef = useRef<number | null>(null);

  const queueRef = useRef<QueueItem[]>(init.current.state.queue);
  const indexRef = useRef(init.current.state.index);
  const pendingResumeTimeRef = useRef<number>(init.current.restoredTime);
  type WebResumeSeek = { id: string; gen: number; time: number; audio: HTMLAudioElement; cleanup: () => void };
  const webResumeSeekRef = useRef<WebResumeSeek | null>(null);
  const webResumeBlobsRef = useRef(new Map<HTMLAudioElement, string>());
  const releaseWebResumeBlobs = useCallback((force = false) => {
    for (const [audio, blob] of webResumeBlobsRef.current) {
      if (!force && audio.getAttribute('src') === blob) continue;
      URL.revokeObjectURL(blob);
      webResumeBlobsRef.current.delete(audio);
    }
  }, []);
  const needsInitialLoadRef = useRef<boolean>(Boolean(init.current.state.item));
  const generation = useRef(0);
  const playingGen = useRef(0);
  const [state, setState] = useState<PlayerState>(init.current.state);
  const [playMode, setPlayMode] = useState<PlayMode>('order');
  const modeRef = useRef<PlayMode>('order');
  const stepRef = useRef<(dir: 1 | -1) => void>(() => undefined);
  const nativeOn = useRef(false);
  const activeNativeTokenRef = useRef<string | null>(null);
  const nativeConfirmedRef = useRef<boolean>(false);
  const pendingNativeMetaRef = useRef<{ gen: number; item: QueueItem; index: number; startAtSec: number; playToken: string } | null>(null);
  const showcaseOn = useRef(false);
  const playingRef = useRef(false);
  const coverRef = useRef('');
  const islandStateRef = useRef<typeof state>(state);
  islandStateRef.current = state;
  const loopLineRef = useRef<LoopLineRange | null>(null);
  const pauseTimerRef = useRef<number>(0);
  const preloadRef = useRef<{ key: string; streamUrl: string } | null>(null);
  const preloadingKeyRef = useRef<string>('');
  const transitionFiredGenRef = useRef<number>(-1);
  const lastResumeSavedAt = useRef<number>(0);
  const journalSessionRef = useRef<{ id: string; startedAt: number } | null>(null);

  const getDeck = useCallback((id: DeckId): HTMLAudioElement | null => {
    return id === 'A' ? deckARef.current : deckBRef.current;
  }, []);

  const getActiveAudio = useCallback((): HTMLAudioElement | null => {
    return getDeck(activeDeckRef.current);
  }, [getDeck]);

  const flushJournalDuration = useCallback(() => {
    const sess = journalSessionRef.current;
    if (!sess) return;
    const elapsed = (Date.now() - sess.startedAt) / 1000;
    updateJournalSessionDuration(sess.id, elapsed);
  }, []);

  const startJournal = useCallback(
    (item: QueueItem, fallbackDurationSec = 30) => {
      flushJournalDuration();
      const id = recordJournalSession({
        title: item.title,
        artist: item.artist,
        source: item.source,
        durationSec: fallbackDurationSec,
      });
      journalSessionRef.current = { id, startedAt: Date.now() };
    },
    [flushJournalDuration],
  );

  const cancelCrossfade = useCallback((resetOutgoing = true) => {
    if (crossfadeRafRef.current) {
      window.cancelAnimationFrame(crossfadeRafRef.current);
      crossfadeRafRef.current = 0;
    }
    if (resetOutgoing && outgoingDeckRef.current) {
      const out = outgoingDeckRef.current;
      outgoingDeckRef.current = null;
      out.pause();
      out.removeAttribute('src');
      out.volume = volumeRef.current;
    }
  }, []);

  const stopAllDecks = useCallback(() => {
    cancelCrossfade(true);
    for (const el of [deckARef.current, deckBRef.current]) {
      if (!el) continue;
      el.pause();
      el.removeAttribute('src');
      el.volume = volumeRef.current;
    }
  }, [cancelCrossfade]);

  const persistResume = useCallback((queue: QueueItem[], index: number, time: number, force = false) => {
    const now = Date.now();
    if (!force && now - lastResumeSavedAt.current < 2800) return;
    const snapshot = computeResumeSnapshot(queue, index, time);
    if (!snapshot) return;
    lastResumeSavedAt.current = now;
    try {
      localStorage.setItem(RESUME_KEY, JSON.stringify(snapshot));
    } catch {
      // ignore quota errors
    }
  }, []);

  const computeNextIndex = useCallback((dir: 1 | -1): number => {
    const len = queueRef.current.length;
    if (!len) return -1;
    const mode = modeRef.current;
    if (dir === 1 && mode === 'one') return indexRef.current;
    if (dir === 1 && mode === 'shuffle' && len > 1) {
      let pick = indexRef.current;
      while (pick === indexRef.current) pick = Math.floor(Math.random() * len);
      return pick;
    }
    let nextIndex = indexRef.current + dir;
    if (nextIndex >= len) nextIndex = mode === 'loop' ? 0 : -1;
    if (nextIndex < 0) nextIndex = mode === 'loop' ? len - 1 : -1;
    return nextIndex;
  }, []);

  const playIndex = useCallback(async (index: number, fadeInSec = 0.03, startAtSec = 0, overlapSec = 0, restoreWebPosition = false) => {
    const item = queueRef.current[index];
    if (!item) return;
    webResumeSeekRef.current?.cleanup();
    releaseWebResumeBlobs();
    if (pauseTimerRef.current) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = 0;
    }
    needsInitialLoadRef.current = false;
    pendingResumeTimeRef.current = 0;
    const gen = ++generation.current;
    indexRef.current = index;
    loopLineRef.current = null;
    transitionFiredGenRef.current = -1;

    // Built-in Afterglow Showcase Synth track
    if (item.source === 'showcase') {
      if (nativeOn.current || activeNativeTokenRef.current) {
        nativeOn.current = false;
        activeNativeTokenRef.current = null;
        pendingNativeMetaRef.current = null;
        nativeConfirmedRef.current = false;
        void nativePlayback.pause().catch(() => undefined);
      }
      stopAllDecks();
      showcaseOn.current = true;
      clearExternalBypassNotice();
      setState((current) => ({
        ...current,
        item,
        index,
        queue: [...queueRef.current],
        queueLength: queueRef.current.length,
        status: 'loading',
        error: null,
        lyrics: SHOWCASE_LYRICS,
        lyricWarning: null,
        currentTime: startAtSec,
        duration: SHOWCASE_DURATION_SEC,
        loopLine: null,
        loopA: null,
        loopB: null,
      }));
      showcaseEngine.setVolume(volumeRef.current);
      showcaseEngine.setCallbacks(
        (sec) => {
          if (generation.current !== gen) return;
          const loop = loopLineRef.current;
          if (loop && showcaseEngine.isPlaying() && sec >= loop.end - 0.08) {
            showcaseEngine.seek(loop.start);
            return;
          }
          setState((current) => (Math.abs(current.currentTime - sec) < 0.07 ? current : { ...current, currentTime: sec }));
        },
        () => {
          if (generation.current !== gen) return;
          flushJournalDuration();
          if (triggerTrackEndSleepIfArmed()) return;
          if (modeRef.current === 'one' || modeRef.current === 'loop') {
            void showcaseEngine.start(0);
          } else {
            playingRef.current = false;
            setState((current) => ({ ...current, status: 'paused', currentTime: 0 }));
          }
        },
      );
      const ok = await showcaseEngine.start(startAtSec);
      if (generation.current !== gen) return;
      playingGen.current = gen;
      playingRef.current = ok;
      if (ok) {
        startJournal(item, SHOWCASE_DURATION_SEC);
      }
      setState((current) => ({
        ...current,
        status: ok ? 'playing' : 'error',
        error: ok ? null : '音频上下文启动失败，请再点一次播放',
      }));
      return;
    }

    // Standard audio track: stop showcase if it was active
    if (showcaseOn.current) {
      showcaseEngine.stop();
      showcaseOn.current = false;
    }

    const prevDeckId = activeDeckRef.current;
    const prevAudio = getDeck(prevDeckId);
    const canOverlap =
      overlapSec > 0 &&
      !nativeOn.current &&
      Boolean(prevAudio && !prevAudio.paused && (prevAudio.currentSrc || prevAudio.src));

    // Clean up any stale earlier outgoing deck before starting a fresh transition
    cancelCrossfade(true);

    setState((current) => ({
      ...current,
      item,
      index,
      queue: [...queueRef.current],
      queueLength: queueRef.current.length,
      status: 'loading',
      error: null,
      lyrics: [],
      lyricWarning: null,
      currentTime: startAtSec,
      loopLine: null,
    }));

    if (!deckARef.current || !deckBRef.current) {
      setState((current) => ({ ...current, status: 'error', error: '播放器还没准备好' }));
      return;
    }

    try {
      const cacheKey = `${item.source}:${item.sourceTrackId}`;
      const cached = preloadRef.current?.key === cacheKey ? preloadRef.current : null;
      const playback = cached
        ? { playable: true as const, streamUrl: cached.streamUrl }
        : item.source === 'local' && hasPhoneLocalTrack(item.sourceTrackId)
          ? await resolvePhoneLocalPlayback(item.sourceTrackId)
          : await getPlayback(item.source, item.sourceTrackId);
      if (cached) preloadRef.current = null;
      if (generation.current !== gen) return;
      const absolute = new URL(playback.streamUrl, location.origin).href;

      if (usesNativePlayback(absolute)) {
        stopAllDecks();
        const playToken = `np_${gen}_${Date.now()}`;
        nativeOn.current = true;
        playingRef.current = false;
        activeNativeTokenRef.current = playToken;
        nativeConfirmedRef.current = false;
        pendingNativeMetaRef.current = { gen, item, index, startAtSec, playToken };
        const cover = new URL(`/api/cover?source=${encodeURIComponent(item.source)}&trackId=${encodeURIComponent(item.sourceTrackId)}`, location.origin).href;
        try {
          await nativePlayback.play({
            url: absolute,
            title: item.title,
            artist: item.artist,
            album: item.album,
            cover,
            durationMs: item.durationMs,
            playToken,
          });
        } catch (nativeErr) {
          if (activeNativeTokenRef.current === playToken) {
            nativeOn.current = false;
            activeNativeTokenRef.current = null;
            pendingNativeMetaRef.current = null;
            nativeConfirmedRef.current = false;
            playingRef.current = false;
          }
          throw nativeErr;
        }
        if (generation.current !== gen) return;
        if (startAtSec > 0.5) {
          void nativePlayback.seek({ seconds: startAtSec });
        }
        // 原生端实际开始播放后，再由 playing/time 回调记录最近播放、计数、日志和续播状态。
        void getLyrics(item.source, item.sourceTrackId)
          .then((lyric) => {
            if (generation.current !== gen) return;
            setState((current) => ({ ...current, lyrics: lyric.lines, lyricWarning: lyric.warning ?? null }));
          })
          .catch((lyricErr) => {
            if (generation.current !== gen) return;
            setState((current) => ({
              ...current,
              lyricWarning: lyricErr instanceof Error ? lyricErr.message : '歌词获取失败',
            }));
          });
        return;
      }

      // 若之前在原生播放，退回 WebView 前先暂停原生服务，避免双声。
      if (nativeOn.current || activeNativeTokenRef.current) {
        nativeOn.current = false;
        activeNativeTokenRef.current = null;
        pendingNativeMetaRef.current = null;
        nativeConfirmedRef.current = false;
        void nativePlayback.pause().catch(() => undefined);
      }

      if (canOverlap && prevAudio) {
        // True Dual-Deck Overlapping Equal-Power Crossfade
        nativeOn.current = false;
        const nextDeckId: DeckId = prevDeckId === 'A' ? 'B' : 'A';
        const incoming = getDeck(nextDeckId);
        if (!incoming) throw new Error('播放器双轨尚未就绪');

        activeDeckRef.current = nextDeckId;
        outgoingDeckRef.current = prevAudio;
        bindAudioElement(incoming);

        incoming.pause();
        incoming.src = playback.streamUrl;
        incoming.volume = 0;
        if (startAtSec > 0.5) {
          incoming.currentTime = startAtSec;
          applyAudioPlaybackRate(incoming, playbackRateRef.current);
        }
        unlockAudioGraph(incoming);
        restoreMicroGain(0.02);
        await incoming.play();
        if (generation.current !== gen) {
          incoming.pause();
          return;
        }

        const durationMs = Math.max(120, Math.round(overlapSec * 1000));
        const startedAt = performance.now();
        const tick = (now: number) => {
          const progress = Math.min(1, Math.max(0, (now - startedAt) / durationMs));
          const targetVol = volumeRef.current;
          // Equal-power sinusoidal crossfade: maintains constant perceived loudness through overlap
          const outGain = Math.cos(progress * Math.PI * 0.5);
          const inGain = Math.sin(progress * Math.PI * 0.5);
          if (outgoingDeckRef.current) {
            outgoingDeckRef.current.volume = Math.max(0, Math.min(1, targetVol * outGain));
          }
          incoming.volume = Math.max(0, Math.min(1, targetVol * inGain));

          if (progress < 1 && generation.current === gen && !incoming.paused) {
            crossfadeRafRef.current = window.requestAnimationFrame(tick);
          } else {
            crossfadeRafRef.current = 0;
            if (outgoingDeckRef.current) {
              const out = outgoingDeckRef.current;
              outgoingDeckRef.current = null;
              out.pause();
              out.removeAttribute('src');
              out.volume = volumeRef.current;
            }
            incoming.volume = volumeRef.current;
          }
        };
        crossfadeRafRef.current = window.requestAnimationFrame(tick);
      } else {
        // Standard single-deck start (or gapless instant swap)
        nativeOn.current = false;
        const audio = getActiveAudio();
        if (!audio) throw new Error('播放器还没准备好');
        bindAudioElement(audio);
        audio.src = playback.streamUrl;
        audio.volume = volumeRef.current;
        let resumeFallback: Promise<void> | null = null;
        if (restoreWebPosition && Capacitor.getPlatform() === 'web' && startAtSec > 0) {
          // 刷新后恢复的曲目：等音频元数据就绪再定位，只执行一次。
          applyAudioPlaybackRate(audio, playbackRateRef.current);
          const id = item.source + ':' + item.sourceTrackId;
          const source = audio.src;
          const abort = new AbortController();
          let expectedSource = source;
          const valid = () => {
            const current = queueRef.current[indexRef.current];
            return webResumeSeekRef.current === pending &&
              generation.current === gen &&
              Boolean(current && current.source + ':' + current.sourceTrackId === id) &&
              getActiveAudio() === audio &&
              audio.getAttribute('src') !== null &&
              audio.src === expectedSource;
          };
          const pending: WebResumeSeek = {
            id,
            gen,
            time: startAtSec,
            audio,
            cleanup: () => {
              audio.removeEventListener('loadedmetadata', apply);
              audio.removeEventListener('canplay', apply);
              audio.removeEventListener('error', onFail);
              abort.abort();
              if (webResumeSeekRef.current === pending) webResumeSeekRef.current = null;
            },
          };
          const onFail = () => {
            pending.cleanup();
          };
          const commit = (allowClamp = true) => {
            if (!valid()) {
              if (webResumeSeekRef.current === pending) pending.cleanup();
              return;
            }
            const time = pending.time;
            pending.cleanup();
            const target = allowClamp && Number.isFinite(audio.duration) && audio.duration > 0
              ? Math.min(time, Math.max(0, audio.duration - 0.1))
              : time;
            audio.currentTime = target;
            setState((current) => ({ ...current, currentTime: target }));
          };
          const isSeekable = (time: number) => {
            for (let i = 0; i < audio.seekable.length; i += 1) {
              if (time >= audio.seekable.start(i) - 0.1 && time <= audio.seekable.end(i) + 0.1) return true;
            }
            return false;
          };
          const apply = (event?: Event) => {
            if (!valid()) {
              if (webResumeSeekRef.current === pending) pending.cleanup();
              return;
            }
            if (audio.readyState < HTMLMediaElement.HAVE_METADATA) return;
            if (resumeFallback && expectedSource === source) return;
            const time = Number.isFinite(audio.duration) && audio.duration > 0
              ? Math.min(pending.time, Math.max(0, audio.duration - 0.1))
              : pending.time;
            if (isSeekable(time) || expectedSource !== source) {
              commit();
              return;
            }
            // 某些音频流不支持 HTTP Range；先等 canplay，仍不可跳转时转成本地 Blob 再定位。
            if (event?.type !== 'canplay' && audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return;
            audio.pause();
            resumeFallback = (async () => {
              try {
                const response = await fetch(source, { signal: abort.signal });
                if (!response.ok) throw new Error('音频读取失败');
                const blob = await response.blob();
                if (!valid()) return;
                const previous = webResumeBlobsRef.current.get(audio);
                if (previous) URL.revokeObjectURL(previous);
                const url = URL.createObjectURL(blob);
                webResumeBlobsRef.current.set(audio, url);
                expectedSource = url;
                audio.src = url;
                audio.load();
                await new Promise<void>((resolve) => {
                  const done = () => {
                    audio.removeEventListener('loadedmetadata', done);
                    audio.removeEventListener('canplay', done);
                    audio.removeEventListener('error', done);
                    abort.signal.removeEventListener('abort', done);
                    resolve();
                  };
                  audio.addEventListener('loadedmetadata', done, { once: true });
                  audio.addEventListener('canplay', done, { once: true });
                  audio.addEventListener('error', done, { once: true });
                  abort.signal.addEventListener('abort', done, { once: true });
                });
                const current = queueRef.current[indexRef.current];
                if (generation.current !== gen || !current ||
                    current.source + ':' + current.sourceTrackId !== id ||
                    getActiveAudio() !== audio || audio.src !== expectedSource) return;
                if (webResumeSeekRef.current === pending) commit();
                bindAudioElement(audio);
                unlockAudioGraph(audio);
                await audio.play();
              } catch (error) {
                if (generation.current !== gen) return;
                if (webResumeSeekRef.current === pending) {
                  // Blob 不可用时保留原来的媒体流。
                  pending.cleanup();
                  try {
                    audio.currentTime = startAtSec;
                  } catch {
                    /* ignore */
                  }
                  await audio.play().catch(() => undefined);
                  return;
                }
                if (error instanceof DOMException && error.name === 'AbortError') return;
                throw error;
              }
            })();
            // 由下面统一等待并接收错误；先挂上处理，避免未处理的 rejection。
            void resumeFallback.catch(() => undefined);
          };
          webResumeSeekRef.current = pending;
          audio.addEventListener('loadedmetadata', apply);
          audio.addEventListener('canplay', apply);
          audio.addEventListener('error', onFail, { once: true });
        } else if (startAtSec > 0.5) {
          audio.currentTime = startAtSec;
          applyAudioPlaybackRate(audio, playbackRateRef.current);
        }
        releaseWebResumeBlobs();
        unlockAudioGraph(audio);
        if (isDspHooked()) {
          microFadeIn(fadeInSec);
        }
        if (restoreWebPosition && Capacitor.getPlatform() === 'web' && startAtSec > 0) {
          try {
            await audio.play();
          } catch (error) {
            if (generation.current !== gen) return;
            if (!resumeFallback) throw error;
          }
          if (resumeFallback) await resumeFallback;
        } else {
          await audio.play();
        }
        restoreMicroGain(fadeInSec);
      }
    } catch (error) {
      if (generation.current !== gen) return;
      cancelCrossfade(true);
      restoreMicroGain(0.03);
      setState((current) => ({
        ...current,
        status: 'error',
        error: error instanceof Error ? error.message : '无法播放这首歌',
      }));
      return;
    }

    if (generation.current !== gen) return;
    playingGen.current = gen;
    rememberRecent(item);
    recordTrackPlay(item, gen);
    startJournal(item, item.durationMs ? Math.max(15, Math.round(item.durationMs / 1000)) : 30);
    persistResume(queueRef.current, index, startAtSec, true);
    setState((current) => ({ ...current, status: 'playing' }));
    try {
      const webFallbackNotice = isNativePlaybackPlatform()
        ? '当前以网页内核播放，切到后台或锁屏后可能暂停；可在本地音乐中「重新关联」以启用原生后台播放。'
        : null;
      const lyric = await getLyrics(item.source, item.sourceTrackId);
      if (generation.current !== gen) return;
      setState((current) => ({
        ...current,
        lyrics: lyric.lines,
        lyricWarning: webFallbackNotice ?? lyric.warning ?? null,
      }));
    } catch (error) {
      if (generation.current !== gen) return;
      setState((current) => ({
        ...current,
        lyricWarning: error instanceof Error ? error.message : '歌词获取失败',
      }));
    }
  }, [cancelCrossfade, flushJournalDuration, getActiveAudio, getDeck, persistResume, releaseWebResumeBlobs, startJournal, stopAllDecks]);

  const playQueue = useCallback(
    (items: QueueItem[], index: number) => {
      queueRef.current = [...items];
      void playIndex(index, 0.03, 0, 0);
    },
    [playIndex],
  );

  const playShowcase = useCallback((moodId: ShowcaseMoodId = 'horizon', startAtSec = 0) => {
    const list = [SHOWCASE_TRACKS.horizon, SHOWCASE_TRACKS.darkroom, SHOWCASE_TRACKS.stardust];
    const target = SHOWCASE_TRACKS[moodId] ?? SHOWCASE_TRACK;
    const idx = Math.max(0, list.findIndex((t) => t.key === target.key));
    queueRef.current = list;
    // BIB-44 · 起点直接交给本次播放，不再用延迟 seek，快速切歌时不会被上一次的定时器跳错位置。
    void playIndex(idx, 0.06, Math.max(0, startAtSec), 0);
  }, [playIndex]);

  const playNext = useCallback(
    (item: QueueItem) => {
      if (queueRef.current.length === 0) {
        queueRef.current = [item];
        void playIndex(0, 0.03, 0, 0);
        return;
      }
      const nextQueue = [...queueRef.current];
      const insertAt = Math.min(nextQueue.length, indexRef.current + 1);
      nextQueue.splice(insertAt, 0, item);
      queueRef.current = nextQueue;
      setState((current) => ({
        ...current,
        queue: nextQueue,
        queueLength: nextQueue.length,
      }));
      persistResume(nextQueue, indexRef.current, state.currentTime, true);
    },
    [persistResume, playIndex, state.currentTime],
  );

  /** 统一停止与清空逻辑：移除最后一首与清空队列共用，避免旧回调复活状态。 */
  const stopAndClearQueue = useCallback(() => {
    generation.current += 1;
    webResumeSeekRef.current?.cleanup();
    releaseWebResumeBlobs(true);
    pendingResumeTimeRef.current = 0;
    needsInitialLoadRef.current = false;
    if (pauseTimerRef.current) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = 0;
    }
    if (tapeRafRef.current) {
      cancelAnimationFrame(tapeRafRef.current);
      tapeRafRef.current = 0;
    }
    tapeActiveRef.current = false;
    flushJournalDuration();
    if (showcaseOn.current) {
      showcaseEngine.stop();
      showcaseOn.current = false;
    }
    if (nativeOn.current || activeNativeTokenRef.current) {
      nativeOn.current = false;
      activeNativeTokenRef.current = null;
      pendingNativeMetaRef.current = null;
      nativeConfirmedRef.current = false;
      void nativePlayback.stop().catch(() => nativePlayback.pause().catch(() => undefined));
    }
    stopAllDecks();
    queueRef.current = [];
    indexRef.current = 0;
    playingRef.current = false;
    try { localStorage.removeItem(RESUME_KEY); } catch { /* ignore */ }
    setState((current) => ({
      ...current,
      item: null,
      queue: [],
      queueLength: 0,
      index: 0,
      status: 'idle',
      currentTime: 0,
      duration: 0,
      lyrics: [],
      lyricWarning: null,
      error: null,
      loopLine: null,
    }));
  }, [flushJournalDuration, releaseWebResumeBlobs, stopAllDecks]);

  const removeFromQueue = useCallback(
    (removeIdx: number) => {
      const currentQueue = queueRef.current;
      if (removeIdx < 0 || removeIdx >= currentQueue.length) return;
      const nextQueue = currentQueue.filter((_, i) => i !== removeIdx);
      if (nextQueue.length === 0) {
        stopAndClearQueue();
        return;
      }
      queueRef.current = nextQueue;
      if (removeIdx === indexRef.current) {
        const nextIdx = Math.min(removeIdx, nextQueue.length - 1);
        void playIndex(nextIdx, 0.03, 0, 0);
      } else {
        const nextIdx = removeIdx < indexRef.current ? indexRef.current - 1 : indexRef.current;
        indexRef.current = nextIdx;
        setState((current) => ({
          ...current,
          queue: nextQueue,
          queueLength: nextQueue.length,
          index: nextIdx,
        }));
        persistResume(nextQueue, nextIdx, state.currentTime, true);
      }
    },
    [persistResume, playIndex, state.currentTime, stopAndClearQueue],
  );

  const clearQueue = useCallback(() => {
    stopAndClearQueue();
  }, [stopAndClearQueue]);

  const step = useCallback((dir: 1 | -1) => {
    const len = queueRef.current.length;
    if (!len) return;
    const mode = modeRef.current;
    if (dir === 1 && mode === 'one') {
      if (showcaseOn.current) {
        void showcaseEngine.start(0);
        return;
      }
      const audio = getActiveAudio();
      if (!audio) return;
      microFadeIn(0.03);
      audio.currentTime = 0;
      void audio.play().catch(() => undefined);
      return;
    }
    const nextIndex = computeNextIndex(dir);
    if (nextIndex >= 0) {
      const cf = getDspSettings().crossfade;
      const overlap = cf === '4s' ? 4.0 : cf === '2s' ? 2.0 : 0;
      void playIndex(nextIndex, overlap > 0 ? 0.03 : 0.03, 0, overlap);
    }
  }, [computeNextIndex, getActiveAudio, playIndex]);

  stepRef.current = step;
  const next = useCallback(() => step(1), [step]);
  const prev = useCallback(() => step(-1), [step]);

  const cyclePlayMode = useCallback(() => {
    const order: PlayMode[] = ['order', 'loop', 'one', 'shuffle'];
    setPlayMode((current) => {
      const nextMode = order[(order.indexOf(current) + 1) % order.length];
      modeRef.current = nextMode;
      return nextMode;
    });
  }, []);

  const toggle = useCallback(() => {
    if (needsInitialLoadRef.current && queueRef.current[indexRef.current]) {
      const resumeAt = pendingResumeTimeRef.current;
      if (Capacitor.getPlatform() === 'web') {
        pendingResumeTimeRef.current = 0;
        needsInitialLoadRef.current = false;
        void playIndex(indexRef.current, 0.04, resumeAt, 0, true);
      } else {
        void playIndex(indexRef.current, 0.04, resumeAt, 0);
      }
      return;
    }
    if (showcaseOn.current) {
      if (showcaseEngine.isPlaying()) {
        showcaseEngine.pause();
        flushJournalDuration();
        playingRef.current = false;
        setState((current) => ({ ...current, status: 'paused' }));
      } else {
        void showcaseEngine.start(showcaseEngine.getCurrentTime()).then((ok) => {
          playingRef.current = ok;
          if (ok) setState((current) => ({ ...current, status: 'playing' }));
        });
      }
      return;
    }
    if (nativeOn.current) {
      if (playingRef.current) {
        void nativePlayback.pause().catch(() => undefined);
      } else {
        void nativePlayback.resume().catch((err) => {
          playingRef.current = false;
          setState((current) => ({
            ...current,
            status: 'error',
            error: err instanceof Error ? err.message : '无法恢复播放，请重试',
          }));
        });
      }
      return;
    }
    const audio = getActiveAudio();
    if (!audio?.src) return;
    if (pauseTimerRef.current) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = 0;
    }
    const feel = feelRef.current;
    const inertia = feel.tapeStopInertia ?? feel.varispeed;
    const cancelTape = () => {
      if (tapeRafRef.current) cancelAnimationFrame(tapeRafRef.current);
      tapeRafRef.current = 0;
      tapeActiveRef.current = false;
    };
    if (audio.paused || tapeActiveRef.current) {
      const wasTape = tapeActiveRef.current;
      cancelTape();
      // 恢复目标倍速与音高设置
      applyAudioPlaybackRate(deckARef.current, playbackRateRef.current);
      applyAudioPlaybackRate(deckBRef.current, playbackRateRef.current);
      unlockAudioGraph(audio);
      audio.volume = volumeRef.current;
      if (wasTape && inertia && !audio.paused) {
        // 刹停途中再次播放：从当前转速平滑回升
        microFadeIn(0.06);
        const from = Math.max(0.1, audio.playbackRate);
        const target = playbackRateRef.current;
        const t0 = performance.now();
        const spin = (now: number) => {
          const p = Math.min(1, (now - t0) / 240);
          const e = 1 - Math.pow(1 - p, 3);
          const r = from + (target - from) * e;
          if (deckARef.current) deckARef.current.playbackRate = r;
          if (deckBRef.current) deckBRef.current.playbackRate = r;
          if (p < 1) tapeRafRef.current = requestAnimationFrame(spin);
          else {
            tapeRafRef.current = 0;
            applyAudioPlaybackRate(deckARef.current, target);
            applyAudioPlaybackRate(deckBRef.current, target);
          }
        };
        tapeRafRef.current = requestAnimationFrame(spin);
      } else {
        microFadeIn(0.032);
      }
      if (audio.paused) void audio.play().catch(() => undefined);
      playingRef.current = true;
      setState((current) => ({ ...current, status: 'playing' }));
    } else {
      cancelCrossfade(true);
      flushJournalDuration();
      if (inertia) {
        // 唱盘惯性刹停：~260ms 内转速指数衰减 + 微淡出，停稳后恢复倍速，零爆音
        tapeActiveRef.current = true;
        playingRef.current = false;
        setState((current) => ({ ...current, status: 'paused' }));
        const startRate = audio.playbackRate || playbackRateRef.current;
        const t0 = performance.now();
        if (isDspHooked()) microFadeOut(0.25);
        const brake = (now: number) => {
          if (!tapeActiveRef.current) return;
          const p = Math.min(1, (now - t0) / 260);
          const r = Math.max(0.0625, startRate * Math.pow(0.08 / Math.max(startRate, 0.08), p));
          audio.playbackRate = r;
          if (p < 1) {
            tapeRafRef.current = requestAnimationFrame(brake);
            return;
          }
          tapeRafRef.current = 0;
          tapeActiveRef.current = false;
          audio.pause();
          applyAudioPlaybackRate(deckARef.current, playbackRateRef.current);
          applyAudioPlaybackRate(deckBRef.current, playbackRateRef.current);
          if (isDspHooked()) restoreMicroGain(0.01);
        };
        tapeRafRef.current = requestAnimationFrame(brake);
      } else if (isDspHooked()) {
        microFadeOut(0.028);
        pauseTimerRef.current = window.setTimeout(() => {
          pauseTimerRef.current = 0;
          audio.pause();
          restoreMicroGain(0.01);
        }, 30);
      } else {
        audio.pause();
      }
    }
  }, [cancelCrossfade, flushJournalDuration, getActiveAudio, playIndex]);

  const seek = useCallback((time: number) => {
    if (showcaseOn.current) {
      showcaseEngine.seek(time);
      setState((current) => ({ ...current, currentTime: Math.max(0, Math.min(SHOWCASE_DURATION_SEC, time)) }));
      return;
    }
    if (needsInitialLoadRef.current) {
      pendingResumeTimeRef.current = Math.max(0, time);
      setState((current) => ({ ...current, currentTime: Math.max(0, time) }));
      return;
    }
    if (nativeOn.current) {
      void nativePlayback.seek({ seconds: Math.max(0, time) });
      setState((current) => ({ ...current, currentTime: time }));
      return;
    }
    const audio = getActiveAudio();
    if (!audio || !Number.isFinite(audio.duration)) return;
    const restoring = webResumeSeekRef.current;
    if (restoring && restoring.audio === audio) {
      // 用户在恢复完成前主动拖动进度，以用户选择为准。
      restoring.time = Math.min(Math.max(0, time), audio.duration);
      setState((current) => ({ ...current, currentTime: restoring.time }));
      return;
    }
    const clamped = Math.min(Math.max(0, time), audio.duration);
    if (isDspHooked() && !audio.paused) {
      microFadeOut(0.018);
      window.setTimeout(() => {
        audio.currentTime = clamped;
        microFadeIn(0.026);
      }, 18);
    } else {
      audio.currentTime = clamped;
    }
  }, [getActiveAudio]);

  useEffect(() => {
    setDspOutputVolume(volumeRef.current);
  }, []);

  const setVolume = useCallback((volume: number) => {
    setDspOutputVolume(Math.min(1, Math.max(0, volume)));
    const nextVolume = Math.min(1, Math.max(0, volume));
    volumeRef.current = nextVolume;
    if (showcaseOn.current) showcaseEngine.setVolume(nextVolume);
    if (nativeOn.current) void nativePlayback.setVolume({ volume: nextVolume });
    if (!crossfadeRafRef.current) {
      const audio = getActiveAudio();
      if (audio) audio.volume = nextVolume;
    }
    setState((current) => ({ ...current, volume: nextVolume }));
  }, [getActiveAudio]);

  const setExpanded = useCallback((expanded: boolean) => {
    setState((current) => ({ ...current, expanded }));
  }, []);

  const setLoopLine = useCallback((range: LoopLineRange | null) => {
    loopLineRef.current = range;
    setState((current) => ({ ...current, loopLine: range }));
  }, []);

  useEffect(() => {
    bindAudioElement(deckARef.current);
    return () => {
      webResumeSeekRef.current?.cleanup();
      releaseWebResumeBlobs(true);
      cancelCrossfade(true);
      bindAudioElement(null);
    };
  }, [cancelCrossfade, releaseWebResumeBlobs]);

  // Sunset Sleep Timer auto-pause hook
  useEffect(() => {
    return registerSleepComplete(() => {
      flushJournalDuration();
      if (showcaseOn.current && showcaseEngine.isPlaying()) {
        showcaseEngine.pause();
      }
      if (nativeOn.current) {
        void nativePlayback.pause();
      }
      cancelCrossfade(true);
      for (const el of [deckARef.current, deckBRef.current]) {
        if (el && !el.paused) el.pause();
      }
      stopAllAmbience();
      playingRef.current = false;
      setState((current) => (current.status === 'playing' ? { ...current, status: 'paused' } : current));
    });
  }, [cancelCrossfade, flushJournalDuration]);

  useEffect(() => {
    const platform = Capacitor.getPlatform();
    if (platform !== 'android' && platform !== 'ios') return;

    const confirmNativePlaying = (eventToken: string | undefined, seconds: number, duration: number) => {
      const pending = pendingNativeMetaRef.current;
      if (pending && !nativeConfirmedRef.current && (!eventToken || eventToken === pending.playToken)) {
        nativeConfirmedRef.current = true;
        playingGen.current = pending.gen;
        rememberRecent(pending.item);
        recordTrackPlay(pending.item, pending.gen);
        startJournal(pending.item, pending.item.durationMs ? Math.max(15, Math.round(pending.item.durationMs / 1000)) : 30);
        persistResume(queueRef.current, pending.index, seconds > 0 ? seconds : pending.startAtSec, true);
      }
      playingRef.current = true;
      setState((current) => ({
        ...current,
        currentTime: seconds,
        duration: duration || current.duration,
        status: 'playing',
        error: null,
      }));
    };

    const playing = nativePlayback.addListener('playing', (event) => {
      if (!shouldAcceptNativeEvent({
        nativeOn: nativeOn.current,
        activeToken: activeNativeTokenRef.current,
        eventToken: event.playToken,
        queueLength: queueRef.current.length,
      })) return;
      confirmNativePlaying(event.playToken, event.seconds, event.duration);
    });

    const time = nativePlayback.addListener('time', (event) => {
      if (!shouldAcceptNativeEvent({
        nativeOn: nativeOn.current,
        activeToken: activeNativeTokenRef.current,
        eventToken: event.playToken,
        queueLength: queueRef.current.length,
      })) return;
      confirmNativePlaying(event.playToken, event.seconds, event.duration);
      persistResume(queueRef.current, indexRef.current, event.seconds, false);
    });

    const ended = nativePlayback.addListener('ended', (event) => {
      if (!shouldAcceptNativeEvent({
        nativeOn: nativeOn.current,
        activeToken: activeNativeTokenRef.current,
        eventToken: event?.playToken,
        queueLength: queueRef.current.length,
      })) return;
      flushJournalDuration();
      if (triggerTrackEndSleepIfArmed()) return;
      stepRef.current(1);
    });

    const paused = nativePlayback.addListener('paused', (event) => {
      if (!shouldAcceptNativeEvent({
        nativeOn: nativeOn.current,
        activeToken: activeNativeTokenRef.current,
        eventToken: event?.playToken,
        queueLength: queueRef.current.length,
      })) return;
      playingRef.current = false;
      setState((current) => (current.status === 'idle' ? current : { ...current, status: 'paused' }));
    });

    const error = nativePlayback.addListener('error', (event) => {
      if (!shouldAcceptNativeEvent({
        nativeOn: nativeOn.current,
        activeToken: activeNativeTokenRef.current,
        eventToken: event?.playToken,
        queueLength: queueRef.current.length,
      })) return;
      nativeOn.current = false;
      activeNativeTokenRef.current = null;
      pendingNativeMetaRef.current = null;
      nativeConfirmedRef.current = false;
      playingRef.current = false;
      setState((current) => ({
        ...current,
        status: 'error',
        error: event?.message || '原生播放失败，请重试或重新关联文件',
      }));
    });

    const skip = nativePlayback.addListener('skip', (event) => {
      if (queueRef.current.length === 0) return;
      stepRef.current(event.direction === 'prev' ? -1 : 1);
    });

    return () => {
      void playing.then((handle) => handle.remove());
      void time.then((handle) => handle.remove());
      void ended.then((handle) => handle.remove());
      void paused.then((handle) => handle.remove());
      void error.then((handle) => handle.remove());
      void skip.then((handle) => handle.remove());
    };
  }, [flushJournalDuration, persistResume, startJournal]);


  const islandPaletteRef = useRef<{ accentHex: string; accentRgb: string; secondaryHex: string; secondaryRgb: string } | null>(null);
  const publishIslandRef = useRef<() => void>(() => {});

  const publishIsland = useCallback(() => {
    const desktop = window.feimaoDesktop;
    if (!desktop?.setNowPlaying) return;
    const item = islandStateRef.current.item;
    if (!item) {
      desktop.setNowPlaying(null);
      return;
    }
    const snapshot = islandStateRef.current;
    const palette = islandPaletteRef.current;
    const lines = snapshot.lyrics || [];
    let lyric = '';
    for (const line of lines) {
      if (line.time <= snapshot.currentTime + 0.05) lyric = line.text;
      else break;
    }
    const showcase = item.source === 'showcase';
    const showcaseAccent = item.sourceTrackId.includes('glacier') || item.sourceTrackId.includes('darkroom')
      ? ['#4ea1f3', '124, 108, 240']
      : item.sourceTrackId.includes('emerald') || item.sourceTrackId.includes('stardust')
        ? ['#34c78a', '43, 179, 192']
        : ['#e8844c', '217, 85, 107'];
    const accentHex = showcase ? showcaseAccent[0] : (palette?.accentHex ?? '#e8844c');
    const secondaryHex = showcase ? undefined : palette?.secondaryHex;
    const toRgb = (hex: string) => {
      const n = parseInt(hex.replace('#', ''), 16);
      return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
    };
    desktop.setNowPlaying({
      title: item.title,
      artist: item.artist,
      playing: snapshot.status === 'playing',
      cover: coverRef.current || new URL('/icons/icon-192.png', location.origin).href,
      duration: snapshot.duration,
      currentTime: snapshot.currentTime,
      lyric,
      liked: isLiked(`${item.source}:${item.sourceTrackId}`),
      volume: snapshot.volume,
      accentHex,
      accentRgb: showcase ? toRgb(showcaseAccent[0]) : (palette?.accentRgb ?? toRgb(accentHex)),
      secondaryHex: showcase ? undefined : (secondaryHex ?? '#c2557a'),
      secondaryRgb: showcase ? showcaseAccent[1] : (palette?.secondaryRgb ?? '194, 85, 122'),
    });
  }, []);
  publishIslandRef.current = publishIsland;

  useEffect(() => {
    const item = state.item;
    if (!item) {
      coverRef.current = '';
      islandPaletteRef.current = null;
      window.feimaoDesktop?.setNowPlaying?.(null);
      return;
    }
    if (item.source === 'showcase') {
      coverRef.current = makeShowcaseSvgCoverSafe(item.sourceTrackId);
      islandPaletteRef.current = null;
      publishIslandRef.current();
      return;
    }
    let stop = false;
    void resolveCover({ source: item.source, trackId: item.sourceTrackId, title: item.title, artist: item.artist }).then((art) => {
      if (stop) return;
      const cover = art.fallback ? new URL('/icons/icon-192.png', location.origin).href : new URL(art.url, location.origin).href;
      coverRef.current = cover;
      void extractCoverPalette(art.url, art.fallback).then((palette) => {
        if (stop) return;
        islandPaletteRef.current = paletteToIsland(palette.accent, palette.glow);
        publishIslandRef.current();
      });
      if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: item.title,
          artist: item.artist,
          album: item.album,
          artwork: [{ src: cover, sizes: '512x512' }],
        });
      }
      window.feimaoDesktop?.setNowPlaying?.({
        title: item.title,
        artist: item.artist,
        playing: state.status === 'playing',
        cover,
        duration: state.duration,
        currentTime: state.currentTime,
      });
    });
    return () => { stop = true; };
  }, [state.item]);

  useEffect(() => {
    const item = state.item;
    if ('mediaSession' in navigator) {
      if (item) {
        navigator.mediaSession.playbackState = state.status === 'playing' ? 'playing' : 'paused';
        try {
          navigator.mediaSession.setPositionState({
            duration: Number.isFinite(state.duration) && state.duration > 0 ? state.duration : Math.max(state.currentTime, 0),
            playbackRate: playbackRateRef.current,
            position: Math.min(state.currentTime, state.duration || state.currentTime),
          });
        } catch {
          // ignore
        }
      }
      navigator.mediaSession.setActionHandler('play', () => toggle());
      navigator.mediaSession.setActionHandler('pause', () => toggle());
      navigator.mediaSession.setActionHandler('previoustrack', () => prev());
      navigator.mediaSession.setActionHandler('nexttrack', () => next());
      try {
        navigator.mediaSession.setActionHandler('seekto', (details) => {
          if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
            seek(details.seekTime);
          }
        });
      } catch {
        // ignore
      }
    }
    if (item) {
      publishIslandRef.current();
      localStorage.setItem('feimao.progress', JSON.stringify({ title: item.title, artist: item.artist, seconds: state.currentTime }));
      persistResume(queueRef.current, indexRef.current, state.currentTime, false);
    }
  }, [state.item, state.status, state.currentTime, state.duration, toggle, prev, next, seek, persistResume]);

  useEffect(() => {
    const sync = () => publishIslandRef.current();
    window.addEventListener(FAVORITES_CHANGED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(FAVORITES_CHANGED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    return window.feimaoDesktop?.onPlaybackCommand?.((command) => {
      const type = typeof command === 'string' ? command : command?.type;
      if (type === 'toggle') toggle();
      if (type === 'next') next();
      if (type === 'prev') prev();
      if (type === 'seek' && typeof command !== 'string' && typeof command.time === 'number') seek(command.time);
      if (type === 'volume' && typeof command !== 'string' && typeof command.volume === 'number') setVolume(command.volume);
      if (type === 'like') {
        const item = islandStateRef.current.item;
        if (item) {
          const likeId = `${item.source}:${item.sourceTrackId}`;
          const nowLiked = toggleLiked(likeId);
          // 同步「我喜欢」列表（会广播 feimao-history），并通知所有已打开的红心 UI
          rememberLiked(item, nowLiked);
          window.dispatchEvent(new CustomEvent('afterglow:favorites-changed', { detail: { id: likeId, liked: nowLiked, source: 'island' } }));
          publishIslandRef.current();
        }
      }
    });
  }, [toggle, next, prev, seek, setVolume]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (event.key === ' ') {
        event.preventDefault();
        toggle();
      } else if (event.key === 'ArrowRight') {
        const cur = showcaseOn.current ? showcaseEngine.getCurrentTime() : (getActiveAudio()?.currentTime ?? 0);
        seek(cur + 5);
      } else if (event.key === 'ArrowLeft') {
        const cur = showcaseOn.current ? showcaseEngine.getCurrentTime() : (getActiveAudio()?.currentTime ?? 0);
        seek(cur - 5);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [getActiveAudio, seek, toggle]);

  const makeDeckHandlers = (deckId: DeckId) => ({
    onTimeUpdate: (event: SyntheticEvent<HTMLAudioElement>) => {
      if (activeDeckRef.current !== deckId) return;
      const el = event.currentTarget;
      if (webResumeSeekRef.current?.audio === el) return;
      const time = el.currentTime;
      const dur = el.duration;

      const loop = loopLineRef.current;
      if (loop && !el.paused && time >= loop.end - 0.08) {
        el.currentTime = loop.start;
        return;
      }
      const a = loopARef.current;
      const b = loopBRef.current;
      if (a !== null && b !== null && b > a + 0.5 && !el.paused && time >= b) {
        el.currentTime = a;
        return;
      }

      if (!nativeOn.current && Number.isFinite(dur) && dur > 6 && !el.paused) {
        const cf = getDspSettings().crossfade;
        const remaining = dur - time;
        if (cf !== 'off' && remaining <= 9 && modeRef.current !== 'one') {
          const nextIdx = computeNextIndex(1);
          if (nextIdx >= 0) {
            const nextItem = queueRef.current[nextIdx];
            const cacheKey = `${nextItem.source}:${nextItem.sourceTrackId}`;
            if (preloadRef.current?.key !== cacheKey && preloadingKeyRef.current !== cacheKey) {
              preloadingKeyRef.current = cacheKey;
              void getPlayback(nextItem.source, nextItem.sourceTrackId)
                .then((pb) => {
                  preloadRef.current = { key: cacheKey, streamUrl: pb.streamUrl };
                })
                .catch(() => undefined)
                .finally(() => {
                  if (preloadingKeyRef.current === cacheKey) preloadingKeyRef.current = '';
                });
            }
          }
        }

        const triggerWindow = cf === '4s' ? 4.15 : cf === '2s' ? 2.15 : cf === 'gapless' ? 0.14 : 0;
        if (
          triggerWindow > 0 &&
          remaining <= triggerWindow &&
          remaining > 0.02 &&
          transitionFiredGenRef.current !== generation.current &&
          modeRef.current !== 'one'
        ) {
          const nextIdx = computeNextIndex(1);
          if (nextIdx >= 0) {
            transitionFiredGenRef.current = generation.current;
            if (cf === '2s' || cf === '4s') {
              const overlap = cf === '4s' ? 4.0 : 2.0;
              void playIndex(nextIdx, 0.03, 0, Math.min(overlap, Math.max(0.5, remaining)));
            } else {
              // Gapless: overlap 0.08s on inactive deck for seamless sample-accurate handoff
              void playIndex(nextIdx, 0.02, 0, 0.08);
            }
          }
        }
      }

      setState((current) => (Math.abs(current.currentTime - time) < 0.08 ? current : { ...current, currentTime: time }));
    },
    onDurationChange: (event: SyntheticEvent<HTMLAudioElement>) => {
      if (activeDeckRef.current !== deckId) return;
      const duration = event.currentTarget.duration;
      if (Number.isFinite(duration)) setState((current) => ({ ...current, duration }));
    },
    onPlay: (event: SyntheticEvent<HTMLAudioElement>) => {
      if (activeDeckRef.current !== deckId) return;
      if (playingGen.current !== generation.current) return;
      playingRef.current = true;
      unlockAudioGraph(event.currentTarget);
      setState((current) => ({ ...current, status: 'playing' }));
    },
    onPause: () => {
      if (activeDeckRef.current !== deckId) return;
      if (playingGen.current !== generation.current) return;
      playingRef.current = false;
      setState((current) => (current.status === 'loading' ? current : { ...current, status: 'paused' }));
    },
    onEnded: () => {
      if (activeDeckRef.current !== deckId) return;
      if (transitionFiredGenRef.current === generation.current) return;
      flushJournalDuration();
      if (triggerTrackEndSleepIfArmed()) return;
      const atEnd = indexRef.current + 1 >= queueRef.current.length;
      stepRef.current(1);
      if (modeRef.current === 'order' && atEnd) setState((current) => ({ ...current, status: 'paused' }));
    },
    onError: () => {
      if (activeDeckRef.current !== deckId) return;
      setState((current) =>
        current.status === 'idle'
          ? current
          : { ...current, status: 'error', error: current.error || '音频读取失败，可以换一首或稍后再试' },
      );
    },
  });

  const setPlaybackRate = useCallback((rate: number) => {
    const clamped = Math.max(0.5, Math.min(1.5, Number.isFinite(rate) ? Math.round(rate * 100) / 100 : 1));
    playbackRateRef.current = clamped;
    applyAudioPlaybackRate(deckARef.current, clamped);
    applyAudioPlaybackRate(deckBRef.current, clamped);
    showcaseEngine.setPlaybackRate(clamped);
    setState((current) => ({ ...current, playbackRate: clamped }));
  }, []);

  const setVarispeed = useCallback((on: boolean) => {
    feelRef.current = { ...feelRef.current, varispeed: on };
    saveFeel(feelRef.current);
    preservesPitchPref = !on;
    applyAudioPlaybackRate(deckARef.current, playbackRateRef.current);
    applyAudioPlaybackRate(deckBRef.current, playbackRateRef.current);
    const f = feelRef.current;
    setState((current) => ({ ...current, varispeed: on, tapeStopInertia: f.tapeStopInertia ?? f.varispeed }));
  }, []);

  const setTapeStopInertia = useCallback((on: boolean) => {
    feelRef.current = { ...feelRef.current, tapeStopInertia: on };
    saveFeel(feelRef.current);
    setState((current) => ({ ...current, tapeStopInertia: on }));
  }, []);

  const cyclePlaybackRate = useCallback(() => {
    const cur = playbackRateRef.current;
    const idx = PLAYBACK_RATES.findIndex((r) => Math.abs(r - cur) < 0.02);
    const next = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    setPlaybackRate(next);
  }, [setPlaybackRate]);

  const setLoopA = useCallback((time?: number) => {
    const t = typeof time === 'number' && Number.isFinite(time)
      ? Math.max(0, time)
      : showcaseOn.current
        ? showcaseEngine.getCurrentTime()
        : (getActiveAudio()?.currentTime ?? state.currentTime);
    loopARef.current = t;
    if (loopBRef.current !== null && loopBRef.current <= t + 0.5) {
      loopBRef.current = null;
    }
    setState((current) => ({ ...current, loopA: t, loopB: loopBRef.current }));
  }, [getActiveAudio, state.currentTime]);

  const setLoopB = useCallback((time?: number) => {
    const raw = typeof time === 'number' && Number.isFinite(time)
      ? Math.max(0, time)
      : showcaseOn.current
        ? showcaseEngine.getCurrentTime()
        : (getActiveAudio()?.currentTime ?? state.currentTime);
    const a = loopARef.current;
    if (a === null) {
      loopARef.current = Math.max(0, raw - 4);
      loopBRef.current = Math.max(loopARef.current + 1, raw);
    } else if (raw > a + 0.5) {
      loopBRef.current = raw;
    } else {
      const dur = state.duration || 45;
      loopBRef.current = Math.min(dur, a + 6);
    }
    setState((current) => ({ ...current, loopA: loopARef.current, loopB: loopBRef.current }));
  }, [getActiveAudio, state.currentTime, state.duration]);

  const clearLoopAB = useCallback(() => {
    loopARef.current = null;
    loopBRef.current = null;
    setState((current) => ({ ...current, loopA: null, loopB: null }));
  }, []);

  const cycleLoopAB = useCallback(() => {
    if (loopARef.current === null) {
      setLoopA();
    } else if (loopBRef.current === null) {
      setLoopB();
    } else {
      clearLoopAB();
    }
  }, [setLoopA, setLoopB, clearLoopAB]);

  const api = useMemo<PlayerApi>(
    () => ({
      ...state,
      playQueue,
      playShowcase,
      playNext,
      removeFromQueue,
      clearQueue,
      toggle,
      next,
      prev,
      seek,
      setVolume,
      setExpanded,
      setLoopLine,
      setPlaybackRate,
      cyclePlaybackRate,
      setVarispeed,
      setTapeStopInertia,
      setLoopA,
      setLoopB,
      clearLoopAB,
      cycleLoopAB,
      playMode,
      cyclePlayMode,
    }),
    [state, playQueue, playShowcase, playNext, removeFromQueue, clearQueue, toggle, next, prev, seek, setVolume, setExpanded, setLoopLine, setPlaybackRate, cyclePlaybackRate, setVarispeed, setTapeStopInertia, setLoopA, setLoopB, clearLoopAB, cycleLoopAB, playMode, cyclePlayMode],
  );

  return (
    <PlayerContext.Provider value={api}>
      <audio ref={deckARef} className="audio-sink" preload="none" {...makeDeckHandlers('A')} />
      <audio ref={deckBRef} className="audio-sink" preload="none" {...makeDeckHandlers('B')} />
      {children}
    </PlayerContext.Provider>
  );
}

export function usePlayer(): PlayerApi {
  const value = useContext(PlayerContext);
  if (!value) throw new Error('播放器尚未就绪');
  return value;
}
