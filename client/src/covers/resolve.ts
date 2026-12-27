import { pictureFromAudio } from './embedded';
import { blobUrl, readCoverCache, writeCoverCache } from './cache';
import { itunesCoverEnabled, lookupItunesCover } from './itunes';

export const FALLBACK_COVER = '/icons/cover-fallback.png';

export interface CoverRequest {
  source: string;
  trackId: string;
  title: string;
  artist: string;
}

export async function saveParsedCover(source: string, trackId: string, bytes: Uint8Array): Promise<void> {
  const blob = pictureFromAudio(bytes);
  if (!blob) return;
  await writeCoverCache(`track:${source}:${trackId}`, blob);
}

async function fromApi(source: string, trackId: string): Promise<string | null> {
  const key = `track:${source}:${trackId}`;
  const cached = await readCoverCache(key);
  if (cached && cached.size >= 32) return blobUrl(key, cached);
  try {
    const response = await fetch(`/api/cover?source=${encodeURIComponent(source)}&trackId=${encodeURIComponent(trackId)}`);
    if (!response.ok || response.headers.get('x-feimao-cover') === 'fallback') return null;
    const blob = await response.blob();
    if (!blob.type.startsWith('image/') || blob.size < 32) return null;
    await writeCoverCache(key, blob);
    return blobUrl(key, blob);
  } catch {
    return null;
  }
}


export function makeShowcaseSvgCover(trackId: string): string {
  // Rich, artistic vinyl album covers whose pixels extract into genuine Warm Sunset / Cool Glacier / Emerald Twilight palettes
  let svg = '';
  if (trackId.includes('glacier') || trackId.includes('darkroom')) {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#0ea5e9"/>
          <stop offset="50%" stop-color="#2563eb"/>
          <stop offset="100%" stop-color="#1e1b4b"/>
        </linearGradient>
        <radialGradient id="glow" cx="35%" cy="30%" r="60%">
          <stop offset="0%" stop-color="#7dd3fc" stop-opacity="0.92"/>
          <stop offset="55%" stop-color="#0284c7" stop-opacity="0.5"/>
          <stop offset="100%" stop-color="#0c1a3a" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="400" height="400" fill="url(#bg)"/>
      <rect width="400" height="400" fill="url(#glow)"/>
      <circle cx="200" cy="200" r="138" fill="none" stroke="#bae6fd" stroke-opacity="0.32" stroke-width="2"/>
      <circle cx="200" cy="200" r="96" fill="none" stroke="#e0f2fe" stroke-opacity="0.22" stroke-width="1.5"/>
      <path d="M0 285 Q120 235 230 278 T400 260 L400 400 L0 400 Z" fill="#0c4a6e" fill-opacity="0.55"/>
      <circle cx="155" cy="145" r="46" fill="#e0f2fe" fill-opacity="0.88"/>
    </svg>`;
  } else if (trackId.includes('emerald') || trackId.includes('stardust')) {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#14b8a6"/>
          <stop offset="52%" stop-color="#0f766e"/>
          <stop offset="100%" stop-color="#06282a"/>
        </linearGradient>
        <radialGradient id="glow" cx="65%" cy="32%" r="58%">
          <stop offset="0%" stop-color="#5eead4" stop-opacity="0.9"/>
          <stop offset="60%" stop-color="#0d9488" stop-opacity="0.45"/>
          <stop offset="100%" stop-color="#042f2e" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="400" height="400" fill="url(#bg)"/>
      <rect width="400" height="400" fill="url(#glow)"/>
      <circle cx="200" cy="200" r="134" fill="none" stroke="#99f6e4" stroke-opacity="0.3" stroke-width="2"/>
      <path d="M0 295 Q150 240 270 280 T400 250 L400 400 L0 400 Z" fill="#064e3b" fill-opacity="0.55"/>
      <circle cx="255" cy="138" r="44" fill="#ccfbf1" fill-opacity="0.85"/>
    </svg>`;
  } else {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#f97316"/>
          <stop offset="48%" stop-color="#e15241"/>
          <stop offset="100%" stop-color="#3b162e"/>
        </linearGradient>
        <radialGradient id="glow" cx="38%" cy="34%" r="58%">
          <stop offset="0%" stop-color="#fed7aa" stop-opacity="0.95"/>
          <stop offset="55%" stop-color="#ea580c" stop-opacity="0.55"/>
          <stop offset="100%" stop-color="#2a0f1f" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="400" height="400" fill="url(#bg)"/>
      <rect width="400" height="400" fill="url(#glow)"/>
      <circle cx="200" cy="200" r="138" fill="none" stroke="#ffedd5" stroke-opacity="0.32" stroke-width="2"/>
      <circle cx="200" cy="200" r="92" fill="none" stroke="#fed7aa" stroke-opacity="0.22" stroke-width="1.5"/>
      <path d="M0 282 Q130 242 250 278 T400 264 L400 400 L0 400 Z" fill="#4c1d24" fill-opacity="0.58"/>
      <circle cx="164" cy="150" r="48" fill="#ffedd5" fill-opacity="0.9"/>
    </svg>`;
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export async function resolveCover(request: CoverRequest): Promise<{ url: string; fallback: boolean }> {
  if (request.source === 'showcase') {
    return { url: makeShowcaseSvgCover(request.trackId), fallback: false };
  }
  const local = await fromApi(request.source, request.trackId);
  if (local) return { url: local, fallback: false };
  if (itunesCoverEnabled()) {
    const remote = await lookupItunesCover(request.title, request.artist);
    if (remote) return { url: remote, fallback: false };
  }
  return { url: FALLBACK_COVER, fallback: true };
}
