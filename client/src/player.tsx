/** 播放器状态。音频始终走本机 /api/stream，歌词按当前时间高亮。 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { LyricLine } from '../../shared/types';
import { getLyrics, getPlayback } from './api';
import { Capacitor } from '@capacitor/core';
import { nativePlayback, usesNativePlayback } from './playback-native';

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

type Status = 'idle' | 'loading' | 'playing' | 'paused' | 'error';
export type PlayMode = 'order' | 'loop' | 'one' | 'shuffle';

interface PlayerState {
  item: QueueItem | null;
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
}

const initial: PlayerState = {
  item: null,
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
};

interface PlayerApi extends PlayerState {
  playQueue: (items: QueueItem[], index: number) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (time: number) => void;
  setVolume: (volume: number) => void;
  setExpanded: (expanded: boolean) => void;
  playMode: PlayMode;
  cyclePlayMode: () => void;
}

const PlayerContext = createContext<PlayerApi | null>(null);

export function PlayerProvider({ children }: { children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const queueRef = useRef<QueueItem[]>([]);
  const indexRef = useRef(0);
  const generation = useRef(0);
  const playingGen = useRef(0);
  const [state, setState] = useState<PlayerState>(initial);
  const [playMode, setPlayMode] = useState<PlayMode>('order');
  const modeRef = useRef<PlayMode>('order');
  const stepRef = useRef<(dir: 1 | -1) => void>(() => undefined);
  const nativeOn = useRef(false);
  const playingRef = useRef(false);

  const playIndex = useCallback(async (index: number) => {
    const item = queueRef.current[index];
    if (!item) return;
    const gen = ++generation.current;
    indexRef.current = index;
    setState((current) => ({
      ...current,
      item,
      index,
      queueLength: queueRef.current.length,
      status: 'loading',
      error: null,
      lyrics: [],
      lyricWarning: null,
      currentTime: 0,
    }));
    const audio = audioRef.current;
    if (!audio) {
      setState((current) => ({ ...current, status: 'error', error: '播放器还没准备好' }));
      return;
    }
    try {
      const playback = await getPlayback(item.source, item.sourceTrackId);
      if (generation.current !== gen) return;
      const absolute = new URL(playback.streamUrl, location.origin).href;
      if (usesNativePlayback(playback.streamUrl) || usesNativePlayback(absolute)) {
        nativeOn.current = true;
        playingRef.current = true;
        await nativePlayback.play({
          url: usesNativePlayback(playback.streamUrl) ? playback.streamUrl : absolute,
          title: item.title,
          artist: item.artist,
          album: item.album,
          durationMs: item.durationMs,
        });
      } else {
        nativeOn.current = false;
        audio.src = playback.streamUrl;
        await audio.play();
      }
    } catch (error) {
      if (generation.current !== gen) return;
      setState((current) => ({
        ...current,
        status: 'error',
        error: error instanceof Error ? error.message : '无法播放这首歌',
      }));
      return;
    }
    if (generation.current !== gen) return;
    playingGen.current = gen;
    setState((current) => ({ ...current, status: 'playing' }));
    try {
      const lyric = await getLyrics(item.source, item.sourceTrackId);
      if (generation.current !== gen) return;
      setState((current) => ({ ...current, lyrics: lyric.lines, lyricWarning: lyric.warning ?? null }));
    } catch (error) {
      if (generation.current !== gen) return;
      setState((current) => ({
        ...current,
        lyricWarning: error instanceof Error ? error.message : '歌词获取失败',
      }));
    }
  }, []);

  const playQueue = useCallback(
    (items: QueueItem[], index: number) => {
      queueRef.current = items;
      void playIndex(index);
    },
    [playIndex],
  );
  const step = useCallback((dir: 1 | -1) => {
    const len = queueRef.current.length;
    if (!len) return;
    const mode = modeRef.current;
    if (dir === 1 && mode === 'one') {
      const audio = audioRef.current;
      if (!audio) return;
      audio.currentTime = 0;
      void audio.play().catch(() => undefined);
      return;
    }
    if (dir === 1 && mode === 'shuffle' && len > 1) {
      let pick = indexRef.current;
      while (pick === indexRef.current) pick = Math.floor(Math.random() * len);
      void playIndex(pick);
      return;
    }
    let nextIndex = indexRef.current + dir;
    if (nextIndex >= len) nextIndex = mode === 'loop' ? 0 : -1;
    if (nextIndex < 0) nextIndex = mode === 'loop' ? len - 1 : -1;
    if (nextIndex >= 0) void playIndex(nextIndex);
  }, [playIndex]);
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
    if (nativeOn.current) {
      if (playingRef.current) void nativePlayback.pause();
      else void nativePlayback.resume();
      return;
    }
    const audio = audioRef.current;
    if (!audio?.src) return;
    if (audio.paused) void audio.play().catch(() => undefined);
    else audio.pause();
  }, []);
  const seek = useCallback((time: number) => {
    if (nativeOn.current) {
      void nativePlayback.seek({ seconds: Math.max(0, time) });
      setState((current) => ({ ...current, currentTime: time }));
      return;
    }
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration)) return;
    audio.currentTime = Math.min(Math.max(0, time), audio.duration);
  }, []);
  const setVolume = useCallback((volume: number) => {
    const nextVolume = Math.min(1, Math.max(0, volume));
    if (nativeOn.current) void nativePlayback.setVolume({ volume: nextVolume });
    if (audioRef.current) audioRef.current.volume = nextVolume;
    setState((current) => ({ ...current, volume: nextVolume }));
  }, []);
  const setExpanded = useCallback((expanded: boolean) => {
    setState((current) => ({ ...current, expanded }));
  }, []);

  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return;
    const time = nativePlayback.addListener('time', (event) => {
      setState((current) => ({ ...current, currentTime: event.seconds, duration: event.duration || current.duration, status: 'playing' }));
      playingRef.current = true;
    });
    const ended = nativePlayback.addListener('ended', () => stepRef.current(1));
    const paused = nativePlayback.addListener('paused', () => {
      playingRef.current = false;
      setState((current) => ({ ...current, status: 'paused' }));
    });
    return () => {
      void time.then((handle) => handle.remove());
      void ended.then((handle) => handle.remove());
      void paused.then((handle) => handle.remove());
    };
  }, []);

  useEffect(() => {
    const item = state.item;
    if ('mediaSession' in navigator) {
      if (item) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: item.title,
          artist: item.artist,
          album: item.album,
          artwork: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
        });
        navigator.mediaSession.playbackState = state.status === 'playing' ? 'playing' : 'paused';
        try {
          navigator.mediaSession.setPositionState({
            duration: Number.isFinite(state.duration) ? state.duration : 0,
            playbackRate: 1,
            position: Math.min(state.currentTime, state.duration || state.currentTime),
          });
        } catch {
          // 进度还没就绪时系统会拒绝。
        }
      }
      navigator.mediaSession.setActionHandler('play', () => toggle());
      navigator.mediaSession.setActionHandler('pause', () => toggle());
      navigator.mediaSession.setActionHandler('previoustrack', () => prev());
      navigator.mediaSession.setActionHandler('nexttrack', () => next());
    }
    window.feimaoDesktop?.setNowPlaying?.(
      item ? { title: item.title, artist: item.artist, playing: state.status === 'playing' } : null,
    );
    if (item) {
      localStorage.setItem('feimao.progress', JSON.stringify({ title: item.title, artist: item.artist, seconds: state.currentTime }));
    }
  }, [state.item, state.status, state.currentTime, state.duration, toggle, prev, next]);

  useEffect(() => {
    return window.feimaoDesktop?.onPlaybackCommand?.((command) => {
      if (command === 'toggle') toggle();
      if (command === 'next') next();
      if (command === 'prev') prev();
    });
  }, [toggle, next, prev]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (event.key === ' ') {
        event.preventDefault();
        toggle();
      } else if (event.key === 'ArrowRight') {
        seek((audioRef.current?.currentTime ?? 0) + 5);
      } else if (event.key === 'ArrowLeft') {
        seek((audioRef.current?.currentTime ?? 0) - 5);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [seek, toggle]);

  const api = useMemo<PlayerApi>(
    () => ({ ...state, playQueue, toggle, next, prev, seek, setVolume, setExpanded, playMode, cyclePlayMode }),
    [state, playQueue, toggle, next, prev, seek, setVolume, setExpanded, playMode, cyclePlayMode],
  );

  return (
    <PlayerContext.Provider value={api}>
      <audio
        ref={audioRef}
        className="audio-sink"
        preload="none"
        onTimeUpdate={(event) => {
          const time = event.currentTarget.currentTime;
          setState((current) => (Math.abs(current.currentTime - time) < 0.2 ? current : { ...current, currentTime: time }));
        }}
        onDurationChange={(event) => {
          const duration = event.currentTarget.duration;
          if (Number.isFinite(duration)) setState((current) => ({ ...current, duration }));
        }}
        onPlay={() => {
          if (playingGen.current !== generation.current) return;
          playingRef.current = true;
          setState((current) => ({ ...current, status: 'playing' }));
        }}
        onPause={() => {
          if (playingGen.current !== generation.current) return;
          playingRef.current = false;
          setState((current) => (current.status === 'loading' ? current : { ...current, status: 'paused' }));
        }}
        onEnded={() => {
          const atEnd = indexRef.current + 1 >= queueRef.current.length;
          stepRef.current(1);
          if (modeRef.current === 'order' && atEnd) setState((current) => ({ ...current, status: 'paused' }));
        }}
        onError={() => {
          setState((current) =>
            current.status === 'idle'
              ? current
              : { ...current, status: 'error', error: current.error || '音频读取失败，可以换一首或稍后再试' },
          );
        }}
      />
      {children}
    </PlayerContext.Provider>
  );
}

export function usePlayer(): PlayerApi {
  const value = useContext(PlayerContext);
  if (!value) throw new Error('播放器尚未就绪');
  return value;
}
