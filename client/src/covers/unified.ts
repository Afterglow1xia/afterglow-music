import { useEffect, useState } from 'react';
import { resolveCover, type CoverRequest } from './resolve';

export interface CoverTrack {
  source: string;
  trackId?: string;
  sourceTrackId?: string;
  title: string;
  artist: string;
}

export interface UnifiedCover {
  url: string;
  fallback: boolean;
}

export function coverHue(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 360;
}

/** 没有真实封面时，按歌名生成低饱和渐变封面。不随主题变化。 */
export function generatedCover(title: string): string {
  const h = coverHue(title.trim());
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">' +
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="hsl(' + h + ',35%,62%)"/>' +
    '<stop offset="1" stop-color="hsl(' + ((h + 30) % 360) + ',30%,42%)"/>' +
    '</linearGradient></defs>' +
    '<rect width="400" height="400" fill="url(#g)"/>' +
    '<g transform="translate(110 110) scale(7.5)" fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M9 17.5V6.4l9-1.9v10.6"/>' +
    '<circle cx="6.9" cy="17.6" r="2.2" fill="#fff" fill-opacity=".85" stroke="none"/>' +
    '<circle cx="15.9" cy="15.2" r="2.2" fill="#fff" fill-opacity=".85" stroke="none"/>' +
    '</g></svg>';
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

type Result = UnifiedCover;

// 同一首歌（来源 + id）只解析一次，所有组件共用同一个结果。
const pending = new Map<string, Promise<Result>>();
const settled = new Map<string, Result>();

function requestOf(track: CoverTrack): CoverRequest {
  return {
    source: track.source,
    trackId: track.sourceTrackId || track.trackId || '',
    title: track.title,
    artist: track.artist,
  };
}

function keyOf(r: CoverRequest): string {
  return r.source + ':' + r.trackId;
}

/** 统一封面：内嵌 / 同目录封面（服务端 /api/cover）→ 在线专辑图 → 按歌名生成的渐变。 */
export function getCover(track: CoverTrack): Promise<Result> {
  const r = requestOf(track);
  if (!r.source || !r.trackId) return Promise.resolve({ url: generatedCover(r.title), fallback: true });
  const key = keyOf(r);
  const existing = pending.get(key);
  if (existing) return existing;
  const p = resolveCover(r)
    .then((art) => (art.fallback ? { url: generatedCover(r.title), fallback: true } : art))
    .catch(() => ({ url: generatedCover(r.title), fallback: true }))
    .then((art) => {
      settled.set(key, art);
      return art;
    });
  pending.set(key, p);
  return p;
}

export function peekCover(track: CoverTrack): Result {
  const r = requestOf(track);
  return settled.get(keyOf(r)) ?? { url: generatedCover(r.title), fallback: true };
}

const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('feimao-cover-setting', () => {
    pending.clear();
    settled.clear();
    listeners.forEach((fn) => fn());
  });
}

export function useUnifiedCover(track: CoverTrack): Result {
  const { source, title, artist } = track;
  const trackId = track.sourceTrackId || track.trackId || '';
  const key = source + ':' + trackId;
  const [state, setState] = useState(() => ({ key, art: peekCover({ source, trackId, title, artist }) }));
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const fn = () => setVersion((v) => v + 1);
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }, []);
  useEffect(() => {
    let stop = false;
    void getCover({ source, trackId, title, artist }).then((art) => {
      if (!stop) setState({ key: source + ':' + trackId, art });
    });
    return () => { stop = true; };
  }, [source, trackId, title, artist, version]);
  return state.key === key ? state.art : peekCover({ source, trackId, title, artist });
}
