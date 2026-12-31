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
  onImportLocal,
  onAddSource,
  empty = '这里还没有歌曲。',
  home = false,
}: {
  tracks: QueueItem[];
  onPlay: (index: number) => void;
  onAdd?: (track: QueueItem) => void;
  onRemove?: (track: QueueItem) => void;
  onImportLocal?: () => void;
  onAddSource?: () => void;
  empty?: string;
  /** BIB-45 r2 · 首页行：不显示分类筛选和分类列，副标题为「歌手 · 专辑」。 */
  home?: boolean;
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
  const isGrid = uiConfig.libraryView === 'grid';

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
          <button
            type="button"
            key={`${track.key}-${index}`}
            className={(active ? 'song-row has-cat-pill is-playing' : 'song-row has-cat-pill') + (home ? ' is-home' : '')}
            onClick={() => playAt(index)}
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
              <small>{home ? [track.artist, track.album].filter(Boolean).join(' · ') : track.artist}</small>
            </span>
            {!home && <span className="song-album">{track.album || track.sourceName}</span>}
            {!home && <CategoryTag track={track} />}
            <span className="song-time">{formatDuration(track.durationMs)}</span>
            <span
              className="song-add song-next"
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
            </span>
            {onAdd && (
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
            {onRemove && (
              <span
                className="song-add"
                title="移除"
                onClick={(event) => {
                  event.stopPropagation();
                  onRemove(track);
                }}
              >
                –
              </span>
            )}
          </button>
        );
      })}
    </div>
    )}
    </>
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
