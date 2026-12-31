import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent as ReactFormEvent } from 'react';
import { formatClock, formatDuration } from '../format';
import { usePlayer, type QueueItem } from '../player';
import { readRecent, toQueue } from './history';
import type { HomeModuleId } from '../personal/uiConfigStore';

const OLD_DEFAULT_HOME_ORDER: HomeModuleId[] = ['categories', 'smartPlaylists', 'recent', 'playlists'];
const NEW_DEFAULT_HOME_ORDER: HomeModuleId[] = ['recent', 'playlists', 'categories', 'smartPlaylists'];

/**
 * BIB-45 · 已有音乐时，默认把「最近播放」「歌单」排在分类和动态歌单前面。
 * 只有仍是旧默认顺序的配置才调整；用户自己排过的顺序原样保留。
 */
export function effectiveHomeOrder(order: HomeModuleId[]): HomeModuleId[] {
  const isOldDefault =
    order.length === OLD_DEFAULT_HOME_ORDER.length && order.every((id, i) => id === OLD_DEFAULT_HOME_ORDER[i]);
  return isOldDefault ? [...NEW_DEFAULT_HOME_ORDER] : order;
}

function sameTrack(a: { source: string; sourceTrackId: string }, b: { source: string; sourceTrackId: string }) {
  return a.source === b.source && a.sourceTrackId === b.sourceTrackId;
}

/** 最近播放列表，跟随 feimao-history 事件与当前曲目刷新。 */
export function useRecentTracks(): QueueItem[] {
  const player = usePlayer();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const sync = () => setTick((v) => v + 1);
    window.addEventListener('feimao-history', sync);
    return () => window.removeEventListener('feimao-history', sync);
  }, []);
  return useMemo(() => readRecent().map(toQueue), [tick, player.item]);
}

/**
 * BIB-45 · 「继续播放」：一眼看到上次听的歌，点一下接着听。
 * 当前曲目（含启动时恢复的断点）优先；否则取最近播放里第一首非示例曲。
 */
export function ContinueCard({ recent, compact = false }: { recent: QueueItem[]; compact?: boolean }) {
  const player = usePlayer();
  const current = player.item && player.item.source !== 'showcase' ? player.item : null;
  const fallback = recent.find((t) => t.source !== 'showcase') ?? null;
  const target = current ?? fallback;
  if (!target) return null;

  const isCurrent = Boolean(current && sameTrack(current, target));
  const playing = isCurrent && player.status === 'playing';
  const resumeAt = isCurrent ? player.currentTime : 0;
  const durationSec = isCurrent && player.duration > 0 ? player.duration : target.durationMs / 1000;
  const progress = durationSec > 0 ? Math.min(1, resumeAt / durationSec) : 0;

  const startTarget = () => {
    const index = recent.findIndex((t) => sameTrack(t, target));
    if (index >= 0) player.playQueue(recent, index);
    else player.playQueue([target], 0);
  };

  // BIB-50 · 整卡进入播放页；右侧独立按钮负责播放 / 暂停，与底部播放栏一致。
  const openPlayer = () => {
    if (!isCurrent) startTarget();
    player.setExpanded(true);
  };

  const togglePlay = () => {
    if (isCurrent) {
      player.toggle();
      return;
    }
    startTarget();
  };

  const sub = [target.artist, resumeAt > 1 ? `听到 ${formatClock(resumeAt)}` : ''].filter(Boolean).join(' · ');

  return (
    <section className={`ag-cont${compact ? ' is-compact' : ''}`} aria-label="继续播放" data-home-module="continue">
      <div className="ag-cont-card">
        <button
          type="button"
          className="ag-cont-open"
          onClick={openPlayer}
          aria-label={`打开播放页：${target.title}${target.artist ? ' - ' + target.artist : ''}`}
        >
        <ArtCover
          className="ag-cont-cover"
          source={target.source}
          trackId={target.sourceTrackId}
          title={target.title}
          artist={target.artist}
        />
        <span className="ag-cont-meta">
          <small className="ag-cont-kicker">{playing ? '正在播放' : '继续播放'}</small>
          <strong>{target.title}</strong>
          <small className="ag-cont-sub">{sub || formatDuration(target.durationMs)}</small>
          {progress > 0 && (
            <span className="ag-cont-progress" aria-hidden="true">
              <i style={{ width: `${Math.round(progress * 100)}%` }} />
            </span>
          )}
        </span>
        </button>
        <button
          type="button"
          className="ag-cont-go"
          onClick={togglePlay}
          aria-label={`${playing ? '暂停' : isCurrent ? '继续播放' : '播放'} ${target.title}`}
          aria-pressed={playing}
        >
          {playing ? (
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 5.5h3v13H8zM13 5.5h3v13h-3z" fill="currentColor" /></svg>
          ) : (
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8.5 5.8v12.4l10.2-6.2L8.5 5.8z" fill="currentColor" /></svg>
          )}
        </button>
      </div>
    </section>
  );
}

/* ===================== BIB-45 r2 ===================== */
import { CoverImage } from '../components/CoverImage';
import { coverHue } from '../covers/unified';
import { getPlaylist } from '../api';
import { useLibrary } from './library';

/** 首页封面：与播放栏、迷你条共用统一解析。 */
export function ArtCover({
  source,
  trackId,
  title,
  artist,
  className = '',
}: {
  source: string;
  trackId: string;
  title: string;
  artist: string;
  className?: string;
}) {
  return <CoverImage className={className} source={source} trackId={trackId} title={title} artist={artist} alt="" />;
}

/** 歌单封面：前 4 首拼成 2×2；不足 4 张用第一首补齐；空歌单按歌单 id 生成渐变。 */
function PlaylistCover({ id, trackCount, first }: { id: string; trackCount: number; first: CoverInfo }) {
  const [tracks, setTracks] = useState<Array<{ source: string; sourceTrackId: string; title: string; artist: string }> | null>(null);
  useEffect(() => {
    let stop = false;
    if (trackCount === 0) {
      setTracks([]);
      return;
    }
    void getPlaylist(id).then((detail) => {
      if (!stop) setTracks(detail.playlist.tracks.slice(0, 4));
    }).catch(() => {
      if (!stop) setTracks([]);
    });
    return () => { stop = true; };
  }, [id, trackCount]);

  const list = tracks && tracks.length > 0
    ? tracks
    : first
      ? [{ source: first.source, sourceTrackId: first.trackId, title: first.title, artist: first.artist }]
      : [];

  if (list.length === 0) {
    const h = coverHue(id);
    return (
      <span className="ag-hpl-cover ag-pl-empty" style={{ '--pl-h': h } as CSSProperties} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="20" height="20">
          <path d="M9 17.5V6.4l9-1.9v10.6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="6.9" cy="17.6" r="2.2" fill="currentColor" />
          <circle cx="15.9" cy="15.2" r="2.2" fill="currentColor" />
        </svg>
      </span>
    );
  }
  // 不足 4 首：用第一首的封面，避免拼图里重复同一张图
  if (list.length < 4) {
    const t = list[0];
    return <CoverImage className="ag-hpl-cover" source={t.source} trackId={t.sourceTrackId} title={t.title} artist={t.artist} alt="" />;
  }
  return (
    <span className="ag-hpl-cover ag-pl-mosaic" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => {
        const t = list[i] ?? list[0];
        return <CoverImage key={i} source={t.source} trackId={t.sourceTrackId} title={t.title} artist={t.artist} alt="" />;
      })}
    </span>
  );
}

export type ContinueTarget = { source: string; sourceTrackId: string } | null;

/** 与 ContinueCard 相同的选取规则（只读，不改播放逻辑）。 */
export function useContinueTarget(recent: QueueItem[]): ContinueTarget {
  const player = usePlayer();
  const current = player.item && player.item.source !== 'showcase' ? player.item : null;
  return current ?? recent.find((t) => t.source !== 'showcase') ?? null;
}

export function excludeContinue(list: QueueItem[], target: ContinueTarget): QueueItem[] {
  if (!target) return list;
  return list.filter((t) => !sameTrack(t, target));
}

type CoverInfo = { source: string; trackId: string; title: string; artist: string } | undefined;

/** 首页顶部右侧「我的歌单」：封面小方块；没有歌单时给一个「新建歌单」。 */
export function HomePlaylists({
  covers,
  onOpen,
  compact = false,
}: {
  covers: Record<string, CoverInfo>;
  onOpen: (id: string) => void;
  compact?: boolean;
}) {
  const library = useLibrary();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const rowRef = useRef<HTMLDivElement>(null);
  const list = library.playlists;
  // 手机横向歌单：首次渲染后回到最左，避免浏览器滚动锚定把第一张推出视野
  useEffect(() => {
    const el = rowRef.current;
    if (!el) return;
    const reset = () => { if (!el.dataset.touched) el.scrollLeft = 0; };
    reset();
    const raf = requestAnimationFrame(reset);
    const t = window.setTimeout(reset, 300);
    const touch = () => { el.dataset.touched = '1'; };
    el.addEventListener('pointerdown', touch);
    el.addEventListener('wheel', touch, { passive: true });
    el.addEventListener('touchstart', touch, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
      el.removeEventListener('pointerdown', touch);
      el.removeEventListener('wheel', touch);
      el.removeEventListener('touchstart', touch);
    };
  }, [list.length]);

  const submit = async (e: ReactFormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    await library.createNamedPlaylist(n);
    setName('');
    setCreating(false);
  };

  return (
    <section className={`ag-hpl${compact ? ' is-compact' : ''}`} aria-label="我的歌单" data-home-module="playlists-top">
      <div className="ag-hpl-head">
        <h2>我的歌单</h2>
        {list.length > 0 && <small className="ag-hpl-count ag-tabular">{list.length} 个</small>}
        {/* BIB-50 · 新建入口固定在标题右侧，不再作为横排末尾被截断的卡片 */}
        <button
          type="button"
          className="ag-hpl-add"
          onClick={() => setCreating((v) => !v)}
          aria-label="新建歌单"
          aria-expanded={creating}
          title="新建歌单"
        >
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 5.5v13M5.5 12h13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </div>
      {creating && (
        <form className="ag-hpl-create" onSubmit={submit}>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') { setName(''); setCreating(false); } }}
            placeholder="歌单名称"
            aria-label="新建歌单名称"
            maxLength={40}
          />
          <button type="submit" disabled={!name.trim()}>创建</button>
          <button type="button" onClick={() => { setName(''); setCreating(false); }}>取消</button>
        </form>
      )}
      <div className="ag-hpl-row" ref={rowRef}>
        {list.slice(0, compact ? 8 : 4).map((pl) => {
          const c = covers[pl.id];
          return (
            <button key={pl.id} type="button" className="ag-hpl-tile" onClick={() => onOpen(pl.id)} aria-label={`打开歌单 ${pl.name}`}>
              <PlaylistCover id={pl.id} trackCount={pl.trackCount} first={c} />
              <span className="ag-hpl-name">{pl.name}</span>
              <small className="ag-hpl-sub ag-tabular">{pl.trackCount} 首</small>
            </button>
          );
        })}
      </div>
    </section>
  );
}
