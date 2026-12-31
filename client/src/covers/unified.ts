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

/** 所有位置共用的插画封面：月亮与远近山丘，色相按曲目 id 变化。 */
export function generatedCover(seed: string): string {
  const h = coverHue(seed.trim());
  const c = (dh: number, sat: number, light: number) => 'hsl(' + ((h + dh + 360) % 360) + ',' + sat + '%,' + light + '%)';
  const moonX = 150 + (h % 110);
  const moonY = 125 + (h % 37);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">' +
    '<defs><linearGradient id="g" x1="0" y1="0" x2="0.35" y2="1">' +
    '<stop offset="0" stop-color="' + c(0, 42, 76) + '"/>' +
    '<stop offset="1" stop-color="' + c(24, 40, 61) + '"/></linearGradient>' +
    '<radialGradient id="m"><stop offset="0" stop-color="#fffaf0" stop-opacity=".5"/>' +
    '<stop offset="1" stop-color="#fffaf0" stop-opacity="0"/></radialGradient></defs>' +
    '<rect width="400" height="400" fill="url(#g)"/>' +
    '<circle cx="' + moonX + '" cy="' + moonY + '" r="112" fill="url(#m)"/>' +
    '<circle cx="' + moonX + '" cy="' + moonY + '" r="49" fill="#fff8eb" fill-opacity=".92"/>' +
    '<path d="M0 260 C70 205 123 190 190 232 S310 280 400 210 L400 400 H0Z" fill="' + c(12, 32, 53) + '"/>' +
    '<path d="M0 315 C90 260 155 265 230 305 S340 335 400 285 L400 400 H0Z" fill="' + c(24, 32, 43) + '"/>' +
    '<path d="M0 365 C110 310 220 325 300 350 S370 350 400 335 L400 400 H0Z" fill="' + c(34, 32, 33) + '"/>' +
    '<circle cx="65" cy="88" r="3" fill="#fff" fill-opacity=".7"/>' +
    '<circle cx="335" cy="75" r="2.5" fill="#fff" fill-opacity=".65"/>' +
    '<circle cx="315" cy="145" r="2" fill="#fff" fill-opacity=".5"/>' +
    '</svg>';
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export function trackCoverSeed(track: CoverTrack): string {
  const id = track.sourceTrackId || track.trackId;
  return id ? track.source + ':' + id : track.title;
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
  if (!r.source || !r.trackId) return Promise.resolve({ url: generatedCover(r.trackId ? keyOf(r) : r.title), fallback: true });
  const key = keyOf(r);
  const existing = pending.get(key);
  if (existing) return existing;
  const p = resolveCover(r)
    .then((art) => (art.fallback ? { url: generatedCover(r.trackId ? keyOf(r) : r.title), fallback: true } : art))
    .catch(() => ({ url: generatedCover(r.trackId ? keyOf(r) : r.title), fallback: true }))
    .then((art) => {
      settled.set(key, art);
      return art;
    });
  pending.set(key, p);
  return p;
}

export function peekCover(track: CoverTrack): Result {
  const r = requestOf(track);
  return settled.get(keyOf(r)) ?? { url: generatedCover(r.trackId ? keyOf(r) : r.title), fallback: true };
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
