import { useEffect, useRef, useState } from 'react';
import type { AggregatedTrack } from '../../../shared/types';
import { searchTracks } from '../api';
import { CoverImage } from './CoverImage';
import { formatDuration, preferredVariant } from '../format';
import { usePlayer } from '../player';
import { useLibrary } from '../shell/library';
import { TrackRows } from '../shell/TrackRows';
import type { QueueItem } from '../player';


interface Props {
  initialQuery?: string;
  onPlay: (track: AggregatedTrack, list: AggregatedTrack[]) => void;
  onAdd: (track: AggregatedTrack) => void;
  onAddSource?: () => void;
  onImportLocal?: () => void;
  onOpenPlaylist?: (id: string) => void;
}

export function SearchView({ initialQuery = '', onPlay, onAdd, onAddSource, onImportLocal, onOpenPlaylist }: Props) {
  const player = usePlayer();
  const library = useLibrary();
  const [query, setQuery] = useState('');
  const [tracks, setTracks] = useState<AggregatedTrack[]>([]);
  const [errors, setErrors] = useState<{ source: string; name: string; message: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('先在「自定义音源」里添加音源，或播放本地音乐和歌单。');
  const [searched, setSearched] = useState(false);
  const [noResultQuery, setNoResultQuery] = useState<string | null>(null);
  const [playlistHits, setPlaylistHits] = useState<{ id: string; name: string; trackCount: number }[]>([]);
  const seq = useRef(0);

  // BIB-44 · 清空：回到初始状态，并让还在路上的旧请求作废。
  function reset() {
    seq.current += 1;
    setQuery('');
    setTracks([]);
    setErrors([]);
    setPlaylistHits([]);
    setSearched(false);
    setNoResultQuery(null);
    setLoading(false);
    setMessage('先在「自定义音源」里添加音源，或播放本地音乐和歌单。');
  }

  useEffect(() => {
    if (initialQuery.trim()) void run(initialQuery);
    // 只在带入的关键词变化时自动搜一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  async function run(text: string) {
    const q = text.trim();
    if (!q) {
      reset();
      return;
    }
    setQuery(q);
    const id = ++seq.current;
    const needle = q.toLocaleLowerCase();
    const hits = library.playlists.filter((pl) => pl.name.toLocaleLowerCase().includes(needle));
    setPlaylistHits(hits);
    // BIB-49 · 新搜索一开始就清掉上一次的歌曲和提示，加载期间不混用两次结果。
    setTracks([]);
    setErrors([]);
    setLoading(true);
    setMessage('正在搜索“' + q + '”…');
    setNoResultQuery(null);
    try {
      const result = await searchTracks(q);
      if (id !== seq.current) return;
      setTracks(result.tracks);
      setErrors(result.sourceErrors);
      setSearched(true);
      if (!result.tracks.length && !hits.length) {
          setNoResultQuery(q);
          setMessage('在已启用的音源里没有找到“' + q + '”');
        }
      else setMessage('');
    } catch (error) {
      if (id !== seq.current) return;
      setTracks([]);
      setErrors([]);
      setSearched(true);
      setMessage(error instanceof Error ? error.message : '搜索失败');
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }

  return (
    <section className="panel ag-search-view">
      <form
        className="search-row"
        onSubmit={(event) => {
          event.preventDefault();
          (event.currentTarget.querySelector('input') as HTMLInputElement | null)?.blur();
          void run(query);
        }}
      >
        <div className="ag-search-field">
          <input
            value={query}
            onChange={(event) => {
              if (!event.target.value.trim() && (searched || loading || tracks.length || playlistHits.length)) reset();
              else setQuery(event.target.value);
            }}
            placeholder="搜索歌曲、歌手、歌单"
            aria-label="搜索"
            maxLength={80}
            enterKeyHint="search"
          />
          {query && (
            <button
              type="button"
              className="search-clear"
              aria-label="清空搜索"
              onClick={(event) => {
                reset();
                (event.currentTarget.parentElement?.querySelector('input') as HTMLInputElement | null)?.focus();
              }}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 2.5l7 7m0-7l-7 7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
            </button>
          )}
        </div>
        <button className="primary-button" type="submit" disabled={loading}>
          {loading ? '搜索中' : '搜索'}
        </button>
      </form>
      <p className="ag-search-input-hint">
        在已启用的音源和本地音乐里查找。{searched && tracks.length > 0 ? '同一首歌的不同音源已经合并，播放时会选能播的那个。' : ''}
      </p>
      {errors.length > 0 && (
        <ul className="source-errors">
          {errors.map((error) => (
            <li key={error.source}>
              {error.name}：{error.message}
            </li>
          ))}
        </ul>
      )}
      {message && (
        <div className="empty-rows-card ag-empty-clean">
          <span className="ag-empty-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
          </span>
          <p className="empty">{message}</p>
          <div className="empty-rows-actions">
            {noResultQuery !== null ? (
              <>
                <button type="button" className="primary-button spring-press" onClick={onAddSource}>
                  添加音源
                </button>
                <button type="button" className="ag-empty-link spring-press" onClick={onImportLocal}>
                  导入本地音乐
                </button>
              </>
            ) : (
              <button type="button" className="primary-button spring-press" onClick={() => player.playShowcase()}>
                试听示例曲
              </button>
            )}
          </div>
        </div>
      )}
      {playlistHits.length > 0 && (
        <div className="search-playlists" aria-label="歌单结果">
          <p className="result-count ag-search-group-title">歌单 · {playlistHits.length} 个</p>
          <div className="track-list">
            {playlistHits.map((pl) => (
              <article className="track" key={pl.id} role="button" tabIndex={0} aria-label={`打开歌单 ${pl.name}`} onClick={() => onOpenPlaylist?.(pl.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpenPlaylist?.(pl.id); } }}>
                <span className="ag-search-playlist-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="24" height="24"><path d="M4.5 7h15M4.5 12h10M4.5 17h7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /><path d="M17.5 14.2v5.2m-2.6-2.6h5.2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                </span>
                <div className="track-text">
                  <h3>{pl.name}</h3>
                  <p>歌单 · {pl.trackCount} 首</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}
      {searched && tracks.length > 0 && (
        <div className="ag-search-group-head">
          <p className="result-count ag-search-group-title">歌曲 · {tracks.length} 首</p>
        </div>
      )}
      {tracks.some((track) => preferredVariant(track)) && (() => {
        const playable = tracks.filter((track) => preferredVariant(track));
        const rows: QueueItem[] = playable.map((track) => {
          const variant = preferredVariant(track)!;
          return {
            key: track.key,
            title: track.title,
            artist: track.artist,
            album: track.album,
            durationMs: track.durationMs,
            source: variant.source,
            sourceName: variant.sourceName,
            sourceTrackId: variant.sourceTrackId,
          };
        });
        return (
          <div className="ag-search-results">
            <TrackRows
              home
              search
              tracks={rows}
              onPlay={(index) => playable[index] && onPlay(playable[index], tracks)}
              onAdd={(item) => {
                const track = playable.find((t) => t.key === item.key);
                if (track) onAdd(track);
              }}
            />
          </div>
        );
      })()}
      <div className="track-list">
        {tracks.filter((t) => !preferredVariant(t)).map((track) => {
          const variant = preferredVariant(track);
          const blocked = !variant;
          const current = Boolean(
            variant && player.item && player.item.source === variant.source && player.item.sourceTrackId === variant.sourceTrackId,
          );
          return (
            <article className={current ? 'track is-playing' : 'track'} key={track.key} onClick={() => !blocked && onPlay(track, tracks)}>
              <CoverImage source={track.coverSource} trackId={track.coverTrackId} title={track.title} artist={track.artist} alt="" width={44} height={44} />
              <div className="track-text">
                <h3>{track.title}</h3>
                <p className="ag-search-subtitle" title={track.sources.map((source) => source.unavailableReason || source.sourceName).join(' / ')}>
                  {[track.artist, formatDuration(track.durationMs), blocked ? '不可播' : ''].filter(Boolean).join(' · ')}
                </p>
              </div>
              <div className="track-actions">
                <button
                  type="button"
                  className="add-dot"
                  disabled={blocked}
                  aria-label="加入歌单"
                  onClick={(event) => {
                    event.stopPropagation();
                    onAdd(track);
                  }}
                >
                  加入
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
