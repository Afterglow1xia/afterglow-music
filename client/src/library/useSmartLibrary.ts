import { useCallback, useEffect, useMemo, useState } from 'react';
import { getPlaylist, localTracks } from '../api';
import { useLibrary } from '../shell/library';
import { readLikedTracks, readRecent, type SavedTrack } from '../shell/history';
import { useCategories } from './categories';
import { useTrackStats } from './trackStats';
import {
  evaluateSmartPlaylist,
  useSmartPlaylists,
  type EvalContext,
  type SmartPlaylist,
  type SmartTrack,
} from './smartPlaylists';

function fromSaved(item: SavedTrack): SmartTrack {
  return { ...item };
}

/**
 * 动态歌单的候选曲库：本地音乐 ∪ 所有手动歌单 ∪ 最近播放 ∪ 我喜欢 ∪ 播放统计里的歌曲快照。
 * 任何一处变化（播放、喜欢、歌单增删）都会自动刷新。
 */
export function useSmartLibrary() {
  const library = useLibrary();
  const stats = useTrackStats();
  const categories = useCategories();
  const smart = useSmartPlaylists();
  const [locals, setLocals] = useState<SmartTrack[]>([]);
  const [playlistTracks, setPlaylistTracks] = useState<SmartTrack[]>([]);
  const [historyTick, setHistoryTick] = useState(0);
  const [likedTick, setLikedTick] = useState(0);

  useEffect(() => {
    let stop = false;
    void localTracks()
      .then((body) => {
        if (stop) return;
        setLocals(
          (body.tracks ?? []).map((t) => ({
            key: 'local:' + t.id,
            title: t.title,
            artist: t.artist,
            album: t.album,
            durationMs: t.durationMs,
            source: 'local',
            sourceName: '本地音乐',
            sourceTrackId: t.id,
          })),
        );
      })
      .catch(() => undefined);
    return () => {
      stop = true;
    };
  }, [library.panel, historyTick]);

  const playlistKey = library.playlists.map((p) => p.id + ':' + p.trackCount).join('|');
  useEffect(() => {
    let stop = false;
    const ids = playlistKey ? playlistKey.split('|').map((s) => s.split(':')[0]) : [];
    void Promise.all(ids.map((id) => getPlaylist(id).then((d) => d.playlist.tracks).catch(() => []))).then((lists) => {
      if (stop) return;
      const next: SmartTrack[] = [];
      for (const list of lists) {
        for (const t of list) {
          next.push({
            key: t.source + ':' + t.sourceTrackId,
            title: t.title,
            artist: t.artist,
            album: t.album,
            durationMs: t.durationMs,
            source: t.source,
            sourceName: t.source,
            sourceTrackId: t.sourceTrackId,
          });
        }
      }
      setPlaylistTracks(next);
    });
    return () => {
      stop = true;
    };
  }, [playlistKey]);

  useEffect(() => {
    const sync = () => setHistoryTick((v) => v + 1);
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key.startsWith('feimao.liked') || e.key.startsWith('feimao.recent')) sync();
    };
    window.addEventListener('feimao-history', sync);
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', sync);
    return () => {
      window.removeEventListener('feimao-history', sync);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', sync);
    };
  }, []);
  void likedTick;

  const tracks = useMemo(() => {
    const out: SmartTrack[] = [...locals, ...playlistTracks, ...readRecent().map(fromSaved), ...readLikedTracks().map(fromSaved)];
    for (const stat of Object.values(stats)) if (stat.track) out.push({ ...stat.track });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locals, playlistTracks, stats, historyTick]);

  const context = useMemo<EvalContext>(() => ({ stats, categories: categories.state }), [stats, categories.state, historyTick]);

  const evaluate = useCallback((playlist: SmartPlaylist) => evaluateSmartPlaylist(playlist, tracks, context), [tracks, context]);

  return { tracks, context, evaluate, stats, refreshLikes: () => setLikedTick((v) => v + 1), ...smart };
}
