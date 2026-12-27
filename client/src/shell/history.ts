import type { QueueItem } from '../player';

const RECENT_KEY = 'feimao.recent.v1';
const LIKED_KEY = 'feimao.liked.tracks.v1';

export interface SavedTrack {
  key: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  source: string;
  sourceName: string;
  sourceTrackId: string;
}

function read(key: string): SavedTrack[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]') as SavedTrack[];
    return Array.isArray(parsed) ? parsed.filter((item) => item && item.sourceTrackId) : [];
  } catch {
    return [];
  }
}

function write(key: string, items: SavedTrack[]) {
  localStorage.setItem(key, JSON.stringify(items.slice(0, 80)));
  window.dispatchEvent(new Event('feimao-history'));
}

export function trackId(item: { source: string; sourceTrackId: string }): string {
  return `${item.source}:${item.sourceTrackId}`;
}

export function readRecent(): SavedTrack[] {
  return read(RECENT_KEY);
}

export function readLikedTracks(): SavedTrack[] {
  return read(LIKED_KEY);
}

export function rememberRecent(item: QueueItem | SavedTrack) {
  const next = [toSaved(item), ...readRecent().filter((row) => trackId(row) !== trackId(item))];
  write(RECENT_KEY, next);
}

export function rememberLiked(item: QueueItem | SavedTrack, liked: boolean) {
  const current = readLikedTracks().filter((row) => trackId(row) !== trackId(item));
  write(LIKED_KEY, liked ? [toSaved(item), ...current] : current);
}

export function toQueue(item: SavedTrack): QueueItem {
  return { ...item };
}

function toSaved(item: QueueItem | SavedTrack): SavedTrack {
  return {
    key: item.key,
    title: item.title,
    artist: item.artist,
    album: item.album,
    durationMs: item.durationMs,
    source: item.source,
    sourceName: item.sourceName,
    sourceTrackId: item.sourceTrackId,
  };
}
