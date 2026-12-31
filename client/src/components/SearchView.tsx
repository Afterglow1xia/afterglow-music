import { useEffect, useRef, useState } from 'react';
import type { AggregatedTrack } from '../../../shared/types';
import { searchTracks } from '../api';
import { CoverImage } from './CoverImage';
import { formatDuration, preferredVariant } from '../format';
import { usePlayer } from '../player';


interface Props {
  initialQuery?: string;
  onPlay: (track: AggregatedTrack, list: AggregatedTrack[]) => void;
  onAdd: (track: AggregatedTrack) => void;
  onAddSource?: () => void;
  onImportLocal?: () => void;
}

export function SearchView({ initialQuery = '', onPlay, onAdd, onAddSource, onImportLocal }: Props) {
  const player = usePlayer();
  const [query, setQuery] = useState('');
  const [tracks, setTracks] = useState<AggregatedTrack[]>([]);
  const [errors, setErrors] = useState<{ source: string; name: string; message: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('先在「自定义音源」里添加音源，或播放本地音乐和歌单。');
  const [searched, setSearched] = useState(false);
  const [noResultQuery, setNoResultQuery] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (initialQuery.trim()) void run(initialQuery);
    // 只在带入的关键词变化时自动搜一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  async function run(text: string) {
    const q = text.trim();
    if (!q) return;
    setQuery(q);
    const id = ++seq.current;
    setLoading(true);
    setMessage('');
    setNoResultQuery(null);
    try {
      const result = await searchTracks(q);
      if (id !== seq.current) return;
      setTracks(result.tracks);
      setErrors(result.sourceErrors);
      setSearched(true);
      if (!result.tracks.length) {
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
    <section className="panel">
      <form
        className="search-row"
        onSubmit={(event) => {
          event.preventDefault();
          (event.currentTarget.querySelector('input') as HTMLInputElement | null)?.blur();
          void run(query);
        }}
      >
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索歌名、歌手或专辑"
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
              setQuery('');
              (event.currentTarget.parentElement?.querySelector('input') as HTMLInputElement | null)?.focus();
            }}
          >
            ×
          </button>
        )}
        <button className="primary-button" type="submit" disabled={loading}>
          {loading ? '搜索中' : '搜索'}
        </button>
      </form>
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
      {searched && tracks.length > 0 && (
        <p className="result-count">
          {tracks.length} 首结果。同一首歌的不同音源已经合并，播放时会选能播的那个。
        </p>
      )}
      <div className="track-list">
        {tracks.map((track) => {
          const variant = preferredVariant(track);
          const blocked = !variant;
          const current = Boolean(
            variant && player.item && player.item.source === variant.source && player.item.sourceTrackId === variant.sourceTrackId,
          );
          return (
            <article className={current ? 'track is-playing' : 'track'} key={track.key} onClick={() => !blocked && onPlay(track, tracks)}>
              <CoverImage source={track.coverSource} trackId={track.coverTrackId} title={track.title} artist={track.artist} alt="" width={56} height={56} />
              <div className="track-text">
                <h3>{track.title}</h3>
                <p>
                  {track.artist}
                  {track.album ? ` · ${track.album}` : ''}
                </p>
                <div className="badges">
                  {track.sources.map((source) => (
                    <span
                      key={`${source.source}-${source.sourceTrackId}`}
                      className={source.playable === false ? 'badge bad' : source.source === 'demo' ? 'badge demo' : 'badge'}
                      title={source.unavailableReason || source.sourceName}
                    >
                      {source.sourceName}
                      {source.playable === false ? ' 不可播' : ''}
                    </span>
                  ))}
                  <span className="duration">{formatDuration(track.durationMs)}</span>
                </div>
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
                  +
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
