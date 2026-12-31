import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AggregatedTrack } from '../../../shared/types';
import { getPlaylist, localTracks, searchTracks } from '../api';
import { CustomSources } from '../components/CustomSources';
import { LocalMusic } from '../components/LocalMusic';
import { PlaylistBrowser } from '../components/PlaylistBrowser';
import { CoverImage } from '../components/CoverImage';
import { ProfilePage } from '../personal/ProfilePage';
import { PlatformSyncCard } from '../components/PlatformSyncCard';
import { PersonalBgLayer } from '../personal/themeStore';
import { useUiConfig, type MobileTabId } from '../personal/uiConfigStore';
import { formatDuration, preferredVariant } from '../format';
import { usePlayer, type QueueItem } from '../player';
import { StatusBanners, useLibrary } from './library';
import { NowPlaying } from './NowPlaying';
import { PlayBar } from './PlayBar';
import { TrackRows } from './TrackRows';
import { CategoryBar } from '../components/CategoryBar';
import { ALL_CATEGORY } from '../library/categories';
import { readLikedTracks, readRecent, toQueue } from './history';
import { SmartPlaylistSection } from '../library/SmartPlaylistSection';
import { ShowcaseList } from './ShowcaseList';
import { ContinueCard, HomePlaylists, excludeContinue, useContinueTarget, useRecentTracks } from './HomePriority';
import '../home-priority.css';
import '../mobile.css';
import '../chrome.css';
import '../liquid.css';
import '../afterglow.css';

const SHOWCASE_MOODS = [
  { id: 'horizon', trackId: 'horizon-live-v1', title: '落日海平线 · 轻快钢琴', desc: '琥珀晚霞 · 暖色唱片', tone: 'tone-a', startAt: 0 },
  { id: 'darkroom', trackId: 'darkroom-glacier-v1', title: '极夜冰川 · 氛围低音', desc: '冰川极光 · 冷色唱片', tone: 'tone-b', startAt: 13.5 },
  { id: 'stardust', trackId: 'stardust-emerald-v1', title: '翠雾星尘 · 夜间节奏', desc: '松林极光 · 青翠唱片', tone: 'tone-c', startAt: 24.5 },
] as const;

type Tab = MobileTabId;
type Mine = 'menu' | 'playlists' | 'local' | 'custom' | 'recent' | 'liked';
type PlaylistFrom = 'home' | 'search' | 'list' | 'menu';

interface LocalTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
}

function MobileTabIcon({ id }: { id: MobileTabId }) {
  switch (id) {
    case 'discover':
      return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.5"/><path d="M12 8l2 6-6-2z" fill="currentColor"/></svg>;
    case 'search':
      return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6" fill="none" stroke="currentColor" strokeWidth="1.5"/><path d="M16 16l4 4" stroke="currentColor" strokeWidth="1.5"/></svg>;
    case 'mine':
      return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="9" r="3" fill="none" stroke="currentColor" strokeWidth="1.5"/><path d="M6 18c1.2-2.4 3-3.6 6-3.6S16.8 15.6 18 18" fill="none" stroke="currentColor" strokeWidth="1.5"/></svg>;
    case 'recent':
      return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" strokeWidth="1.5"/><path d="M12 8v4l2.8 1.8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>;
    case 'liked':
      return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19s-6-3.6-6-8a3.2 3.2 0 0 1 6-1.4A3.2 3.2 0 0 1 18 11c0 4.4-6 8-6 8z" fill="none" stroke="currentColor" strokeWidth="1.5"/></svg>;
    case 'local':
      return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h6l2 2h8v8H4V8z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/></svg>;
    case 'sources':
      return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>;
  }
}

export function MobileShell() {
  const player = usePlayer();
  const library = useLibrary();
  const { config: uiConfig } = useUiConfig();
  const [tab, setTab] = useState<Tab>('discover');
  const [mine, setMine] = useState<Mine>('menu');
  const [playlistOpen, setPlaylistOpen] = useState(false);
  // BIB-50 · 歌单详情只留一个返回，回到打开它的页面
  const [playlistFrom, setPlaylistFrom] = useState<PlaylistFrom>('list');
  const [smartFocus, setSmartFocus] = useState(0);
  // BIB-49 · 本地音乐页的返回，回到打开它的页面（搜索 / 我的 / 首页）
  const [localFrom, setLocalFrom] = useState<'search' | 'mine' | 'home'>('mine');
  const [docked, setDocked] = useState(false);
  const lastScroll = useRef(0);

  const enabledTabs = uiConfig.mobileTabItems.filter((item) => item.enabled);
  // 歌单详情沿用打开它的导航标签
  const navTab: Tab = tab === 'mine' && mine === 'playlists' && playlistOpen
    ? playlistFrom === 'home' ? 'discover'
      : playlistFrom === 'search' ? 'search'
        : tab
    : tab;

  useEffect(() => {
    if (enabledTabs.length > 0 && !enabledTabs.some((t) => t.id === tab)) {
      setTab(enabledTabs[0].id);
    }
  }, [enabledTabs, tab]);

  const recentTracks = tab === 'recent' ? readRecent().map(toQueue) : [];
  const likedTracks = tab === 'liked' ? readLikedTracks().map(toQueue) : [];

  return (
      <div className={docked ? 'm-shell ag-mobile dock-collapsed' : 'm-shell ag-mobile'}>
        <PersonalBgLayer />

        <div
          className="m-body"
          onScroll={(event) => {
            const top = event.currentTarget.scrollTop;
            const delta = top - lastScroll.current;
            lastScroll.current = top;
            if (delta > 10 && top > 24) setDocked(true);
            else if (delta < -8) setDocked(false);
          }}
          onPointerDown={() => setDocked(false)}
        >
          <StatusBanners />
          <div key={`${tab}-${mine}`} className="ag-view-enter">
          {tab === 'discover' && (
            <Discover
              onOpenPlaylist={() => { setPlaylistFrom('home'); setTab('mine'); setMine('playlists'); setPlaylistOpen(true); }}
              onSmart={() => { setTab('mine'); setMine('playlists'); setPlaylistOpen(false); setSmartFocus((n) => n + 1); }}
              onAddSource={() => { setTab('mine'); setMine('custom'); }}
              onLocal={() => { setLocalFrom('home'); setTab('mine'); setMine('local'); }}
              onLiked={() => { setTab('mine'); setMine('liked'); }}
              onRecent={() => { setTab('mine'); setMine('recent'); }}
              onSearch={() => setTab('search')}
              onSettings={() => window.dispatchEvent(new CustomEvent('afterglow:open-settings', { detail: 'theme' }))}
              onEq={() => window.dispatchEvent(new CustomEvent('afterglow:open-settings', { detail: 'playback' }))}
            />
          )}
          {tab === 'search' && <MobileSearch onAddSource={() => { setTab('mine'); setMine('custom'); }} onImportLocal={() => { setLocalFrom('search'); setTab('mine'); setMine('local'); }} onOpenPlaylist={(id) => { void library.selectPlaylist(id).then(() => { setPlaylistFrom('search'); setTab('mine'); setMine('playlists'); setPlaylistOpen(true); }); }} />}
          {tab === 'mine' && (
            <MinePage
              mine={mine}
              playlistOpen={playlistOpen}
              playlistFrom={playlistFrom}
              smartFocus={smartFocus}
              onMine={(next) => { if (next === 'local') setLocalFrom('mine'); setMine(next); }}
              onPlaylistOpen={setPlaylistOpen}
              onPlaylistFrom={setPlaylistFrom}
              onLeaveLocal={() => {
                if (localFrom === 'search') { setMine('menu'); setTab('search'); }
                else if (localFrom === 'home') { setMine('menu'); setTab('discover'); }
                else setMine('menu');
              }}
              onLeavePlaylist={() => {
                setPlaylistOpen(false);
                if (playlistFrom === 'home') setTab('discover');
                else if (playlistFrom === 'search') setTab('search');
                else if (playlistFrom === 'menu') setMine('menu');
              }}
            />
          )}
          {tab === 'recent' && (
            <div className="m-page">
              <header className="m-top"><h1>最近播放</h1></header>
              <TrackRows
                tracks={recentTracks}
                onPlay={(index) => player.playQueue(recentTracks, index)}
                onImportLocal={() => setTab('local')}
                onAddSource={() => setTab('sources')}
              />
            </div>
          )}
          {tab === 'liked' && (
            <div className="m-page">
              <header className="m-top"><h1>我喜欢</h1></header>
              <TrackRows
                tracks={likedTracks}
                onPlay={(index) => player.playQueue(likedTracks, index)}
                onImportLocal={() => setTab('local')}
                onAddSource={() => setTab('sources')}
              />
            </div>
          )}
          {tab === 'local' && (
            <div className="m-page">
              <LocalMusic onClose={() => setTab(enabledTabs[0]?.id ?? 'discover')} />
            </div>
          )}
          {tab === 'sources' && (
            <div className="m-page">
              <header className="m-top"><h1>音源接入</h1></header>
              <PlatformSyncCard compact />
              <CustomSources onChanged={() => void library.reloadSources().catch(() => undefined)} />
            </div>
          )}
          </div>
        </div>
        {!(tab === 'mine' && mine === 'menu') && (
          <div className="ag-settings-host" hidden aria-hidden="true">
            <ProfilePage compact />
          </div>
        )}
        {player.item && !player.expanded && <PlayBar compact />}
        {!(tab === 'mine' && mine === 'custom') && (
          <nav
            className="m-tabs"
            aria-label="手机导航"
            style={{ gridTemplateColumns: `repeat(${enabledTabs.length}, minmax(0, 1fr))` }}
          >
            {enabledTabs.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-selected={navTab === item.id}
                onClick={() => {
                  setTab(item.id);
                  if (item.id === 'mine') setMine('menu');
                }}
              >
                <MobileTabIcon id={item.id} />
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        )}
        {player.item ? (
          <div className={player.expanded ? 'stage-expand is-open' : 'stage-expand'}>
            <NowPlaying />
          </div>
        ) : null}
      </div>
  );
}

function Discover({
  onOpenPlaylist,
  onSmart,
  onAddSource,
  onLocal,
  onLiked,
  onRecent,
  onSearch,
  onSettings,
  onEq,
}: {
  onOpenPlaylist: () => void;
  onSmart: () => void;
  onAddSource: () => void;
  onLocal: () => void;
  onLiked: () => void;
  onRecent: () => void;
  onSearch: () => void;
  onSettings: () => void;
  onEq: () => void;
}) {
  const library = useLibrary();
  const player = usePlayer();
  const [covers, setCovers] = useState<Record<string, { source: string; trackId: string; title: string; artist: string }>>({});
  const [songs, setSongs] = useState<QueueItem[]>([]);

  const [localList, setLocalList] = useState<QueueItem[]>([]);
  const [loadNote, setLoadNote] = useState('');

  // BIB-50 · 本地曲库独立加载：歌单失败不影响本地歌曲显示。
  useEffect(() => {
    let stop = false;
    void localTracks()
      .then((local) => {
        if (stop) return;
        setLocalList((local.tracks ?? []).map((track) => ({
          key: track.id,
          title: track.title,
          artist: track.artist,
          album: track.album,
          durationMs: track.durationMs,
          source: 'local',
          sourceName: '本地',
          sourceTrackId: track.id,
        })));
      })
      .catch(() => { if (!stop) setLocalList([]); });
    return () => { stop = true; };
  }, [library.playlists]);

  // BIB-50 · 逐个歌单处理错误；提交前再次确认请求未过期；按 来源+ID 去重。
  useEffect(() => {
    let stop = false;
    const playlists = library.playlists;
    void Promise.allSettled(playlists.map(async (playlist) => {
      const detail = await getPlaylist(playlist.id);
      return { playlist, tracks: detail.playlist.tracks };
    })).then((results) => {
      if (stop) return;
      const next: Record<string, { source: string; trackId: string; title: string; artist: string }> = {};
      const collected = new Map<string, QueueItem>();
      let failed = 0;
      results.forEach((result, i) => {
        if (result.status !== 'fulfilled') {
          failed += 1;
          return;
        }
        const { playlist, tracks } = result.value;
        const first = tracks[0];
        if (first) next[playlist.id] = { source: first.source, trackId: first.sourceTrackId, title: first.title, artist: first.artist };
        for (const track of tracks) {
          const key = `${track.source}:${track.sourceTrackId}`;
          if (collected.has(key)) continue;
          collected.set(key, {
            key: track.id,
            title: track.title,
            artist: track.artist,
            album: track.album,
            durationMs: track.durationMs,
            source: track.source,
            sourceName: track.source === 'local' ? '本地' : track.source,
            sourceTrackId: track.sourceTrackId,
          });
        }
      });
      void playlists;
      if (stop) return;
      setCovers(next);
      setSongs([...collected.values()]);
      setLoadNote(failed > 0 ? `有 ${failed} 个歌单暂时读取失败，其他内容不受影响。` : '');
    });
    return () => { stop = true; };
  }, [library.playlists]);

  const empty = library.playlists.length === 0 && songs.length === 0 && localList.length === 0;
  const recent = useRecentTracks();
  const continueTarget = useContinueTarget(recent);
  const recentTop = excludeContinue(recent.filter((t) => t.source !== 'showcase'), continueTarget).slice(0, 3);
  // 本地音乐预览：本地曲库 + 歌单里的本地歌，按 来源+ID 去重
  const localSongs = (() => {
    const map = new Map<string, QueueItem>();
    for (const t of [...localList, ...songs.filter((t) => t.source === 'local')]) {
      const key = `${t.source}:${t.sourceTrackId}`;
      if (!map.has(key)) map.set(key, t);
    }
    return [...map.values()];
  })();
  const playlistOnly = songs.filter((t) => t.source !== 'local');
  const preview = localSongs.length > 0 ? localSongs : playlistOnly;
  const playShowcaseAt = (startAt: number, moodId: 'horizon' | 'darkroom' | 'stardust' = 'horizon') => {
    player.playShowcase(moodId, startAt);
  };

  const quickAll: { id: string; label: string; onClick: () => void; icon: ReactNode }[] = [
    {
      id: 'local', label: '本地音乐', onClick: onLocal,
      icon: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 17.5V6.2l9-1.8v11" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/><circle cx="6.8" cy="17.6" r="2.3" fill="none" stroke="currentColor" strokeWidth="1.8"/><circle cx="15.8" cy="15.6" r="2.3" fill="none" stroke="currentColor" strokeWidth="1.8"/></svg>,
    },
    {
      id: 'liked', label: '我喜欢', onClick: onLiked,
      icon: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19.2s-6.6-3.9-6.6-8.6A3.5 3.5 0 0 1 12 8.3a3.5 3.5 0 0 1 6.6 2.3c0 4.7-6.6 8.6-6.6 8.6z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/></svg>,
    },
    {
      id: 'smart', label: '动态歌单', onClick: onSmart,
      icon: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 7h15M4.5 12h10M4.5 17h7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/><path d="M17.5 14.2v5.2m-2.6-2.6h5.2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>,
    },
    {
      id: 'eq', label: '音效', onClick: onEq,
      icon: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4.5v15M12 4.5v15M18 4.5v15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/><circle cx="6" cy="9" r="2" fill="var(--ag-card-bg, #fff)" stroke="currentColor" strokeWidth="1.8"/><circle cx="12" cy="15" r="2" fill="var(--ag-card-bg, #fff)" stroke="currentColor" strokeWidth="1.8"/><circle cx="18" cy="8" r="2" fill="var(--ag-card-bg, #fff)" stroke="currentColor" strokeWidth="1.8"/></svg>,
    },
    {
      id: 'sources', label: '音源', onClick: onAddSource,
      icon: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13.5a4.5 4.5 0 0 0 6.4 0l2.1-2.1a4.5 4.5 0 0 0-6.4-6.4l-1 1" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/><path d="M14 10.5a4.5 4.5 0 0 0-6.4 0l-2.1 2.1a4.5 4.5 0 0 0 6.4 6.4l1-1" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>,
    },
  ];

  // BIB-45 · 空库时「本地音乐」「音源」由下方引导卡承担，快捷入口里不再重复出现。
  const quick = empty ? quickAll.filter((q) => q.id !== 'local' && q.id !== 'sources') : quickAll;

  return (
    <div className="m-page ag-discover">
      <header className="ag-disc-top ag-disc-top-merged">
        <h1 className="ag-m-page-title">资料库</h1>
        <button type="button" className="ag-disc-search" onClick={onSearch} aria-label="搜索歌曲、歌手、歌单" title="搜索">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="11" cy="11" r="6" fill="none" stroke="currentColor" strokeWidth="1.8"/><path d="M15.6 15.6L20 20" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>
        </button>
        <button type="button" className="ag-disc-gear" onClick={onSettings} aria-label="设置" title="设置">
          <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true">
            <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="1.7" />
            <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
        </button>
      </header>

      <nav className={empty ? 'ag-quick5 is-empty' : 'ag-quick5'} aria-label="快捷入口">
        {quick.map((q) => (
          <button key={q.id} type="button" className="ag-quick5-item" onClick={q.onClick}>
            <i aria-hidden="true">{q.icon}</i>
            <span>{q.label}</span>
          </button>
        ))}
      </nav>

      {empty ? (
        <div className="ag-start is-compact" data-home-module="start">
          <div className="ag-start-text">
            <strong>导入本地音乐</strong>
            <small>支持 mp3、flac、m4a 等格式</small>
          </div>
          <div className="ag-start-actions">
            <button type="button" className="ag-start-btn is-primary" onClick={onLocal}>导入</button>
            <button type="button" className="ag-start-btn" onClick={onAddSource}>添加音源</button>
          </div>
        </div>
      ) : (
        <>
          <ContinueCard recent={recent} compact />
          <HomePlaylists compact covers={covers} onOpen={(id) => { void library.selectPlaylist(id).then(onOpenPlaylist); }} />
        </>
      )}

      {empty && <ShowcaseList moods={SHOWCASE_MOODS} onPlayAt={playShowcaseAt} />}

      {!empty && (
        <>
          {recentTop.length > 0 && (
            <section className="ag-shelf" data-home-module="recent">
              <div className="ag-shelf-head"><h2>最近播放</h2><button type="button" className="ag-home-more" onClick={onRecent}>全部 ›</button></div>
              <TrackRows home tracks={recentTop} onPlay={(index) => player.playQueue(recentTop, index)} />
            </section>
          )}
          {preview.length > 0 && (
            <section className="ag-shelf" data-home-module="local">
              <div className="ag-shelf-head">
                <h2>{localSongs.length > 0 ? '本地音乐' : '歌单歌曲'}</h2>
                {localSongs.length > 0
                  ? <button type="button" className="ag-home-more" onClick={onLocal}>查看全部 ›</button>
                  : <small className="ag-tabular">{preview.length} 首</small>}
              </div>
              <TrackRows home tracks={preview.slice(0, 4)} onPlay={(index) => player.playQueue(preview, index)} />
            </section>
          )}
          {loadNote && <p className="ag-home-note" role="status">{loadNote}</p>}
        </>
      )}

    </div>
  );
}

/** BIB-50 · 从「动态歌单」入口进入后，滚动到动态歌单区块。 */
function SmartScroll({ focus }: { focus: number }) {
  useEffect(() => {
    const t = window.setTimeout(() => {
      const el = document.querySelector<HTMLElement>('.m-page .sp-section');
      el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 160);
    return () => window.clearTimeout(t);
  }, [focus]);
  return null;
}

const MOBILE_SEARCH_HINT = '先添加音源，或播放本地音乐和歌单。';

const mobileSearchMemory: {
  query: string;
  tracks: AggregatedTrack[];
  noResult: boolean;
  message: string;
  playlistHits: { id: string; name: string; trackCount: number }[];
} = { query: '', tracks: [], noResult: false, message: MOBILE_SEARCH_HINT, playlistHits: [] };

function MobileSearch({ onAddSource, onImportLocal, onOpenPlaylist }: { onAddSource: () => void; onImportLocal: () => void; onOpenPlaylist: (id: string) => void }) {
  const library = useLibrary();
  const player = usePlayer();
  // v0.5.11 · 去本地音乐 / 歌单再回到搜索时，保留关键词和结果（组件会因切换页面被卸载）。
  const [query, setQueryState] = useState(mobileSearchMemory.query);
  const [tracks, setTracksState] = useState<AggregatedTrack[]>(mobileSearchMemory.tracks);
  const [loading, setLoading] = useState(false);
  const [noResult, setNoResultState] = useState(mobileSearchMemory.noResult);
  const [message, setMessageState] = useState(mobileSearchMemory.message);
  const [playlistHits, setPlaylistHitsState] = useState<{ id: string; name: string; trackCount: number }[]>(mobileSearchMemory.playlistHits);
  const seq = useRef(0);
  const setQuery = (value: string) => { mobileSearchMemory.query = value; setQueryState(value); };
  const setTracks = (value: AggregatedTrack[]) => { mobileSearchMemory.tracks = value; setTracksState(value); };
  const setNoResult = (value: boolean) => { mobileSearchMemory.noResult = value; setNoResultState(value); };
  const setMessage = (value: string) => { mobileSearchMemory.message = value; setMessageState(value); };
  const setPlaylistHits = (value: { id: string; name: string; trackCount: number }[]) => { mobileSearchMemory.playlistHits = value; setPlaylistHitsState(value); };

  // BIB-44 · 清空：回到初始状态，并让还在路上的旧请求作废（seq 不一致时结果会被丢弃）。
  function reset() {
    seq.current += 1;
    setQuery('');
    setTracks([]);
    setPlaylistHits([]);
    setNoResult(false);
    setLoading(false);
    setMessage(MOBILE_SEARCH_HINT);
  }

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
    // BIB-49 · 新搜索一开始就清掉上一次的歌曲和提示，加载期间不混用两次结果。歌单命中按本次关键词算。
    setTracks([]);
    setPlaylistHits(hits);
    setNoResult(false);
    setMessage('正在搜索“' + q + '”…');
    setLoading(true);
    try {
      const result = await searchTracks(q);
      if (id !== seq.current) return;
      setTracks(result.tracks);
      const found = result.tracks.length > 0 || hits.length > 0;
      setNoResult(!found);
      setMessage(found ? '' : '在已启用的音源和歌单里没有找到“' + q + '”');
    } catch (error) {
      if (id !== seq.current) return;
      setNoResult(false);
      setTracks([]);
      setMessage(error instanceof Error ? error.message : '搜索失败');
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }

  return (
    <div className="m-page ag-mobile-search">
      <h1 className="m-discover-title">搜索</h1>
      <form
        className="m-search"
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
              if (!event.target.value.trim() && (tracks.length || playlistHits.length || noResult || loading || message !== MOBILE_SEARCH_HINT)) reset();
              else setQuery(event.target.value);
            }}
            placeholder="搜索歌曲、歌手、歌单"
            aria-label="搜索歌曲、歌手、歌单" maxLength={80} enterKeyHint="search" />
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
        <button type="submit" disabled={loading}>
          {loading ? '…' : '搜索'}
        </button>
      </form>
      {message && <p className="m-empty">{message}</p>}
      {playlistHits.length > 0 && (
        <section className="m-search-playlists" aria-label="歌单结果">
          <p className="m-empty ag-search-group-title">歌单 · {playlistHits.length} 个</p>
          <ul className="m-rows">
            {playlistHits.map((pl) => (
              <li key={pl.id}>
                <button type="button" className="m-row" onClick={() => onOpenPlaylist(pl.id)} aria-label={`打开歌单 ${pl.name}`}>
                  <span className="m-search-playlist-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="24" height="24"><path d="M4.5 7h15M4.5 12h10M4.5 17h7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /><path d="M17.5 14.2v5.2m-2.6-2.6h5.2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                  </span>
                  <span>
                    <strong>{pl.name}</strong>
                    <small>歌单 · {pl.trackCount} 首</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!tracks.length && !playlistHits.length && !loading && (
        noResult ? (
        <div className="m-search-actions">
          <button type="button" className="primary-button spring-press" onClick={onAddSource}>
            添加音源
          </button>
          <button type="button" className="ag-empty-link spring-press" onClick={onImportLocal}>
            导入本地音乐
          </button>
        </div>
        ) : (
        <div className="m-search-actions">
          <button type="button" className="welcome-primary spring-press" onClick={() => player.playShowcase()}>
            试听示例曲
          </button>
          <button type="button" className="welcome-secondary spring-press" onClick={onAddSource}>
            添加音源
          </button>
        </div>
        )
      )}
      {tracks.length > 0 && <p className="ag-search-group-title">歌曲 · {tracks.length} 首</p>}
      <TrackStack tracks={tracks} />
    </div>
  );
}

function TrackStack({ tracks }: { tracks: AggregatedTrack[] }) {
  const library = useLibrary();
  return (
    <ul className="m-rows m-search-songs">
      {tracks.map((track) => {
        const variant = preferredVariant(track);
        return (
          <li key={track.key}>
            <button type="button" className="m-row" onClick={() => library.playAggregated(track, tracks)} disabled={!variant}>
              <CoverImage
                source={variant?.source || 'local'}
                trackId={variant?.sourceTrackId || track.key}
                title={track.title}
                artist={track.artist}
                alt=""
              />
              <span>
                <strong>{track.title}</strong>
                <small>
                  {track.artist} · {formatDuration(track.durationMs)}
                </small>
              </span>
            </button>
            <button type="button" className="m-add m-search-add" aria-label={"加入歌单 " + track.title} title="加入歌单" disabled={!variant} onClick={(event) => { event.stopPropagation(); library.askAdd(track); }}>
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function MinePage({
  mine,
  playlistOpen,
  playlistFrom,
  smartFocus,
  onMine,
  onPlaylistOpen,
  onPlaylistFrom,
  onLeavePlaylist,
  onLeaveLocal,
}: {
  mine: Mine;
  playlistOpen: boolean;
  playlistFrom: PlaylistFrom;
  smartFocus: number;
  onMine: (mine: Mine) => void;
  onPlaylistOpen: (open: boolean) => void;
  onPlaylistFrom: (from: PlaylistFrom) => void;
  onLeavePlaylist: () => void;
  onLeaveLocal: () => void;
}) {
  const library = useLibrary();
  const player = usePlayer();
  const { openCustomizer } = useUiConfig();
  const [localCount, setLocalCount] = useState(0);
  useEffect(() => {
    void localTracks().then((res) => setLocalCount((res.tracks ?? []).length)).catch(() => setLocalCount(0));
  }, [mine]);

  if (mine === 'recent') {
    const recent = readRecent().map(toQueue);
    return (
      <div className="m-page m-sub">
        <div className="m-subnav">
          <button type="button" aria-label="返回" onClick={() => onMine('menu')}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M14.5 5 L7.5 12 L14.5 19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </button>
          <h1>最近播放</h1>
          <span />
        </div>
        <TrackRows tracks={recent} onPlay={(index) => player.playQueue(recent, index)} onImportLocal={() => onMine('local')} onAddSource={() => onMine('custom')} />
      </div>
    );
  }

  if (mine === 'liked') {
    const liked = readLikedTracks().map(toQueue);
    return (
      <div className="m-page m-sub">
        <div className="m-subnav">
          <button type="button" aria-label="返回" onClick={() => onMine('menu')}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M14.5 5 L7.5 12 L14.5 19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </button>
          <h1>我喜欢</h1>
          <span />
        </div>
        <TrackRows tracks={liked} onPlay={(index) => player.playQueue(liked, index)} onImportLocal={() => onMine('local')} onAddSource={() => onMine('custom')} />
      </div>
    );
  }

  if (mine === 'local') return <div className="m-page m-sub m-local-full"><LocalMusic onClose={onLeaveLocal} /></div>;
  if (mine === 'custom') {
    return (
      <div className="m-page m-sub">
        <div className="m-subnav">
          <button type="button" aria-label="返回" onClick={() => onMine('menu')}>
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M14.5 5 L7.5 12 L14.5 19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </button>
          <h1>添加音源</h1>
          <span />
        </div>
        <PlatformSyncCard compact />
        <CustomSources onChanged={() => void library.reloadSources().catch(() => undefined)} />
      </div>
    );
  }

  if (mine === 'playlists') {
    return (
      <div className={playlistOpen ? 'm-page m-sub m-playlist-page' : 'm-page m-sub'}>
        {!playlistOpen && (
          <button type="button" className="m-text-btn" onClick={() => { onPlaylistOpen(false); onMine('menu'); }}>
            返回
          </button>
        )}
        <PlaylistBrowser
          playlists={library.playlists}
          active={library.active}
          mode={playlistOpen ? 'detail' : 'both'}
          onCreate={async (name) => {
            await library.createNamedPlaylist(name);
            onPlaylistFrom('list');
            onPlaylistOpen(true);
          }}
          onSelect={async (id) => {
            onPlaylistFrom('list');
            await library.selectPlaylist(id);
            onPlaylistOpen(true);
          }}
          onRename={library.renameNamedPlaylist}
          onDelete={async (id) => {
            await library.deleteNamedPlaylist(id);
            if (playlistFrom === 'list') onPlaylistOpen(false);
            else onLeavePlaylist();
          }}
          onRemoveTrack={library.removePlaylistTrack}
          onPlay={library.playPlaylist}
          onBack={playlistOpen ? () => {
            if (playlistFrom === 'list') onPlaylistOpen(false);
            else onLeavePlaylist();
          } : undefined}
          backLabel="返回"
        />
        {!playlistOpen && <SmartPlaylistSection compact />}
        {!playlistOpen && smartFocus > 0 && <SmartScroll focus={smartFocus} />}
      </div>
    );
  }

  const sourceCount = library.sources.filter((source) => source.id.startsWith('c-')).length;
  return (
    <div className="m-page">
      <ProfilePage
        compact
        onImportLocal={() => onMine('local')}
        onAddSource={() => onMine('custom')}
        onNavigate={(kind) => {
          if (kind === 'sources') onMine('custom');
          else {
            if (kind === 'smart') onPlaylistOpen(false);
            onMine(kind === 'smart' ? 'playlists' : kind);
          }
        }}
      />
    </div>
  );
}
