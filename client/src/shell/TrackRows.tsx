import { useEffect, useState } from 'react';
import { CoverImage } from '../components/CoverImage';
import { ArtCover } from './HomePriority';
import { FreeDraggable } from '../components/FreeDraggable';
import { formatDuration } from '../format';
import { usePlayer, type QueueItem } from '../player';
import { CategoryBar, CategoryTag, useCategoryFilter } from '../components/CategoryBar';
import { useUiConfig } from '../personal/uiConfigStore';
import { cardTilt } from '../components/tilt';

export function TrackRows({
  tracks,
  onPlay,
  onAdd,
  onRemove,
  onUndoRemove,
  onImportLocal,
  onAddSource,
  empty = '这里还没有歌曲。',
  home = false,
  search = false,
}: {
  tracks: QueueItem[];
  onPlay: (index: number) => void;
  onAdd?: (track: QueueItem) => void;
  onRemove?: (track: QueueItem) => void;
  /** BIB-50 · 撤销移除：把这首歌放回歌单 */
  onUndoRemove?: (track: QueueItem) => void;
  onImportLocal?: () => void;
  onAddSource?: () => void;
  empty?: string;
  /** BIB-45 r2 · 首页行：不显示分类筛选和分类列，副标题为「歌手 · 专辑」。 */
  home?: boolean;
  search?: boolean;
}) {
  const player = usePlayer();
  const { config: uiConfig } = useUiConfig();
  const filter = useCategoryFilter(tracks);
  if (tracks.length === 0) {
    return (
      <div className="empty-rows-card ag-empty-clean">
        <span className="ag-empty-icon" aria-hidden="true">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 18V5l12-2v13" />
            <circle cx="6" cy="18" r="3" />
            <circle cx="18" cy="16" r="3" />
          </svg>
        </span>
        <p className="empty-rows">{empty}</p>
        <div className="empty-rows-actions">
          <button type="button" className="primary-button spring-press" onClick={() => player.playShowcase()}>
            试听示例曲
          </button>
          {onImportLocal && (
            <button type="button" className="ag-empty-link spring-press" onClick={onImportLocal}>
              导入本地音乐
            </button>
          )}
          {onAddSource && (
            <button type="button" className="ag-empty-link spring-press" onClick={onAddSource}>
              添加音源
            </button>
          )}
        </div>
      </div>
    );
  }
  const visible = filter.entries;
  const isCurrent = (track: QueueItem) =>
    Boolean(player.item && player.item.source === track.source && player.item.sourceTrackId === track.sourceTrackId);
  const playAt = (index: number) => {
    if (search) {
      onPlay(index);
      return;
    }
    // BIB-44 · 点当前正在播放的那一行：暂停 / 从原处继续，而不是从头重播。
    const clicked = tracks[index];
    if (clicked && isCurrent(clicked)) {
      player.toggle();
      return;
    }
    if (!filter.filtered) {
      onPlay(index);
      return;
    }
    const list = visible.map((entry) => entry.track);
    const at = visible.findIndex((entry) => entry.index === index);
    player.playQueue(list, Math.max(0, at));
  };
  const isGrid = uiConfig.libraryView === 'grid' && !onRemove && !search;
  const [menuKey, setMenuKey] = useState<string | null>(null);
  const [undoItem, setUndoItem] = useState<QueueItem | null>(null);
  useEffect(() => {
    if (!menuKey) return;
    const close = (event: Event) => {
      const t = event.target as HTMLElement | null;
      if (t && t.closest('.song-more-wrap')) return;
      setMenuKey(null);
    };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuKey(null); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', key);
    };
  }, [menuKey]);
  useEffect(() => {
    if (!undoItem) return;
    const t = window.setTimeout(() => setUndoItem(null), 6000);
    return () => window.clearTimeout(t);
  }, [undoItem]);

  return (
    <>
    {!home && <CategoryBar tracks={tracks} value={filter.selected} onChange={filter.setSelected} />}
    {visible.length === 0 ? (
      <p className="cat-empty-filter">「{filter.selected}」分类下还没有歌曲。点歌曲右侧的分类标签，就能把歌归到这里。</p>
    ) : isGrid ? (
      <div className="song-grid">
        {visible.map(({ track, index }) => {
          const active =
            player.item &&
            player.item.source === track.source &&
            player.item.sourceTrackId === track.sourceTrackId;
          return (
            <div
              key={`${track.key}-${index}`}
              className={active ? 'song-grid-card ag-tilt-card is-playing' : 'song-grid-card ag-tilt-card'}
              role="button"
              tabIndex={0}
              {...cardTilt}
              onClick={() => playAt(index)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  playAt(index);
                }
              }}
            >
              <div className="song-grid-art">
                <CoverImage source={track.source} trackId={track.sourceTrackId} title={track.title} artist={track.artist} alt="" />
                <span className="song-grid-play" aria-hidden="true">
                  {active ? (
                    <span className={player.status === 'playing' ? 'eq playing' : 'eq'}>
                      <i /><i /><i />
                    </span>
                  ) : (
                    <svg viewBox="0 0 24 24" width="18" height="18">
                      <path fill="currentColor" d="M8.5 5.8v12.4l10.2-6.2L8.5 5.8z" />
                    </svg>
                  )}
                </span>
                <button
                  type="button"
                  className="song-grid-next"
                  title="下一首播放"
                  aria-label={`下一首播放 ${track.title}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    player.playNext(track);
                  }}
                >
                  <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
                    <path d="M5 7h10M5 12h10M5 17h6M16 14v6M13 17h6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                </button>
              </div>
              <div className="song-grid-meta">
                <strong>{track.title}</strong>
                <small>{track.artist}</small>
              </div>
              <div className="song-grid-foot">
                <CategoryTag track={track} />
                <span className="song-grid-dur">{formatDuration(track.durationMs)}</span>
              </div>
            </div>
          );
        })}
      </div>
    ) : (
    <div className={home ? 'song-table is-home' : 'song-table'}>
      {visible.map(({ track, index }, order) => {
        const active =
          player.item &&
          player.item.source === track.source &&
          player.item.sourceTrackId === track.sourceTrackId;
        return (
          <div className={onRemove ? 'song-line has-more' : 'song-line'} key={`${track.key}-${index}`}>
          <RowShell
            split={Boolean(onRemove)}
            className={(active ? 'song-row has-cat-pill is-playing' : 'song-row has-cat-pill') + (home ? ' is-home' : '') + (onRemove ? ' has-more' : '')}
            onPlay={() => playAt(index)}
          >
            <span className="song-index">
              {active ? (
                <span className={player.status === 'playing' ? 'eq playing' : 'eq'} aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
              ) : (
                order + 1
              )}
            </span>
            {home ? (
              <ArtCover className="song-cover" source={track.source} trackId={track.sourceTrackId} title={track.title} artist={track.artist} />
            ) : (
              <CoverImage source={track.source} trackId={track.sourceTrackId} title={track.title} artist={track.artist} alt="" />
            )}
            <span className="song-title">
              <strong>{track.title}</strong>
              {home ? (
                <small>{track.artist}{track.album ? <span className="ag-home-album-inline"> · {track.album}</span> : null}</small>
              ) : (
                <small>{[track.artist, track.album].filter(Boolean).join(' · ')}</small>
              )}
            </span>
            <span className="song-time">{formatDuration(track.durationMs)}</span>
            {!home && <CategoryTag track={track} />}
            <span
              className={home ? 'song-add song-next song-more-dots' : 'song-add song-next'}
              title={search ? '加入歌单' : '下一首播放'}
              aria-label={home ? `更多操作 ${track.title}` : search ? `加入歌单 ${track.title}` : `下一首播放 ${track.title}`}
              onClick={(event) => {
                event.stopPropagation();
                if (search) onAdd?.(track);
                else player.playNext(track);
              }}
            >
              {search ? <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg> : home ? <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="5.5" cy="12" r="1.7" fill="currentColor" /><circle cx="12" cy="12" r="1.7" fill="currentColor" /><circle cx="18.5" cy="12" r="1.7" fill="currentColor" /></svg> : <><svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
                <path d="M5 7h10M5 12h10M5 17h6M16 14v6M13 17h6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg></>}
            </span>
            {onAdd && !search && (
              <span
                className="song-add"
                title="加入歌单"
                onClick={(event) => {
                  event.stopPropagation();
                  onAdd(track);
                }}
              >
                +
              </span>
            )}
          </RowShell>
          {onRemove && (
            <span className="song-more-wrap">
              <button
                type="button"
                className="song-more"
                aria-label={`更多操作 ${track.title}`}
                aria-haspopup="menu"
                aria-expanded={menuKey === `${track.key}-${index}`}
                onClick={() => setMenuKey((k) => (k === `${track.key}-${index}` ? null : `${track.key}-${index}`))}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="5.5" cy="12" r="1.7" fill="currentColor" /><circle cx="12" cy="12" r="1.7" fill="currentColor" /><circle cx="18.5" cy="12" r="1.7" fill="currentColor" /></svg>
              </button>
              {menuKey === `${track.key}-${index}` && (
                <span className="song-more-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className="song-more-neutral"
                    onClick={() => {
                      setMenuKey(null);
                      player.playNext(track);
                    }}
                  >
                    下一首播放
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuKey(null);
                      onRemove(track);
                      if (onUndoRemove) setUndoItem(track);
                    }}
                  >
                    从歌单移除
                  </button>
                </span>
              )}
            </span>
          )}
          </div>
        );
      })}
    </div>
    )}
    {undoItem && onUndoRemove && (
      <div className="song-undo" role="status">
        <span>已从歌单移除「{undoItem.title}」</span>
        <button
          type="button"
          onClick={() => {
            onUndoRemove(undoItem);
            setUndoItem(null);
          }}
        >
          撤销
        </button>
      </div>
    )}
    </>
  );
}

/** 普通列表行是整行按钮；歌单详情里播放区与「更多」是同级元素，播放区用 role=button 承载。 */
function RowShell({
  split,
  className,
  onPlay,
  children,
}: {
  split: boolean;
  className: string;
  onPlay: () => void;
  children: React.ReactNode;
}) {
  void split;
  return (
    <button type="button" className={className} onClick={onPlay}>
      {children}
    </button>
  );
}

export function PlaylistGrid({
  playlists,
  covers,
  onOpen,
}: {
  playlists: { id: string; name: string; trackCount: number }[];
  covers: Record<string, { source: string; trackId: string; title: string; artist: string } | undefined>;
  onOpen: (id: string) => void;
}) {
  return (
    <div className="album-grid">
      {playlists.map((playlist) => {
        const cover = covers[playlist.id];
        return (
          <FreeDraggable key={playlist.id} id={`playlist-card-${playlist.id}`} dragFromControls>
          <button type="button" className="album-card" onClick={() => onOpen(playlist.id)}>
            <span className="album-art">
              {cover ? (
                <CoverImage source={cover.source} trackId={cover.trackId} title={cover.title} artist={cover.artist} alt="" />
              ) : (
                <span className="album-fallback" aria-hidden="true">
                  <svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="16" fill="none" stroke="currentColor" strokeWidth="1.4"/><circle cx="24" cy="24" r="4" fill="currentColor"/></svg>
                </span>
              )}
            </span>
            <strong>{playlist.name}</strong>
            <small>{playlist.trackCount} 首</small>
          </button>
          </FreeDraggable>
        );
      })}
    </div>
  );
}
