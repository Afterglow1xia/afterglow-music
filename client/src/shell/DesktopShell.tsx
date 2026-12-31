import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { PlayerPanel } from '../components/PlayerPanel';
import { PlaylistBrowser } from '../components/PlaylistBrowser';
import { SearchView } from '../components/SearchView';
import { getPlaylist, localTracks } from '../api';
import { usePlayer, type QueueItem } from '../player';
import { CoverSetting } from '../covers/CoverSetting';
import { SourcesPage } from './SourcesPage';
import { LocalMusic } from '../components/LocalMusic';
import { StatusBanners, useLibrary } from './library';
import { PlayBar } from './PlayBar';
import { PlaylistGrid, TrackRows } from './TrackRows';
import { CategoryBar } from '../components/CategoryBar';
import { ALL_CATEGORY, categoryOf } from '../library/categories';
import { readLikedTracks, readRecent, toQueue } from './history';
import { FreeDragControls, FreeDraggable } from '../components/FreeDraggable';
import { CommandPalette } from '../components/CommandPalette';
import { ProfilePage } from '../personal/ProfilePage';
import { PersonalBgLayer } from '../personal/themeStore';
import { CoverImage } from '../components/CoverImage';
import { SplitStageCover } from '../pure/StageVisual';
import { useCoverArt } from '../covers/useCoverArt';
import { useUiConfig, type DesktopNavId } from '../personal/uiConfigStore';
import '../chrome.css';
import '../liquid.css';
import '../afterglow.css';

import { SmartPlaylistSection } from '../library/SmartPlaylistSection';
import { ShowcaseList } from './ShowcaseList';
import { ContinueCard, effectiveHomeOrder, HomePlaylists, excludeContinue, useContinueTarget } from './HomePriority';
import '../home-priority.css';

type Center = 'home' | 'profile' | 'search' | 'playlist' | 'smart' | 'recent' | 'liked' | 'local';

interface LocalTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
}

export function DesktopShell() {
  const library = useLibrary();
  const player = usePlayer();
  const { config: uiConfig, openCustomizer } = useUiConfig();
  const [center, setCenter] = useState<Center>('home');
  const [sourceTab, setSourceTab] = useState<'list' | 'edit'>('edit');
  const [showHelp, setShowHelp] = useState(false);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [playlistsOpen, setPlaylistsOpen] = useState(false);
  const [workbenchOpen, setWorkbenchOpen] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [playlistCreateError, setPlaylistCreateError] = useState('');
  const playlistCreateLock = useRef(false);
  const [locals, setLocals] = useState<LocalTrack[]>([]);
  const [covers, setCovers] = useState<Record<string, { source: string; trackId: string; title: string; artist: string }>>({});
  const [homeTracks, setHomeTracks] = useState<QueueItem[]>([]);
  const [homeCategory, setHomeCategory] = useState<string>(ALL_CATEGORY);
  const [historyTick, setHistoryTick] = useState(0);
  const popoverRef = useRef<HTMLDivElement>(null);
  const workbenchRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const sync = () => setHistoryTick((value) => value + 1);
    window.addEventListener('feimao-history', sync);
    return () => window.removeEventListener('feimao-history', sync);
  }, []);

  useEffect(() => {
    if (!playlistsOpen) return;
    const onDown = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setPlaylistsOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [playlistsOpen]);

  useEffect(() => {
    if (!workbenchOpen) return;
    const onDown = (event: MouseEvent) => {
      if (workbenchRef.current && !workbenchRef.current.contains(event.target as Node)) {
        setWorkbenchOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [workbenchOpen]);

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCmdkOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    void localTracks().then((body) => setLocals(body.tracks ?? [])).catch(() => setLocals([]));
  }, [library.panel]);

  const [playlistSongs, setPlaylistSongs] = useState<QueueItem[]>([]);
  const [loadNote, setLoadNote] = useState('');

  // BIB-50 · 逐个歌单处理错误，失败的歌单不影响其他内容；按 来源+ID 去重。
  useEffect(() => {
    let stop = false;
    void Promise.allSettled(library.playlists.map(async (playlist) => {
      const detail = await getPlaylist(playlist.id);
      return { playlist, tracks: detail.playlist.tracks };
    })).then((results) => {
      if (stop) return;
      const next: Record<string, { source: string; trackId: string; title: string; artist: string }> = {};
      const collected = new Map<string, QueueItem>();
      let failed = 0;
      for (const result of results) {
        if (result.status !== 'fulfilled') {
          failed += 1;
          continue;
        }
        const { playlist, tracks } = result.value;
        const first = tracks[0];
        if (first) next[playlist.id] = { source: first.source, trackId: first.sourceTrackId, title: first.title, artist: first.artist };
        for (const track of tracks) {
          const key = `${track.source}:${track.sourceTrackId}`;
          if (!collected.has(key)) collected.set(key, playlistItem(track));
        }
      }
      if (stop) return;
      setCovers(next);
      setPlaylistSongs([...collected.values()]);
      setLoadNote(failed > 0 ? `有 ${failed} 个歌单暂时读取失败，其他内容不受影响。` : '');
    });
    return () => { stop = true; };
  }, [library.playlists]);

  useEffect(() => {
    setHomeTracks(locals.map(fromLocal));
  }, [locals]);

  const recent = useMemo(() => readRecent().map(toQueue), [historyTick, player.item]);
  const liked = useMemo(() => readLikedTracks().map(toQueue), [historyTick]);
  const continueTarget = useContinueTarget(recent);
  const libraryEmpty = library.playlists.length === 0 && library.sources.filter((source) => source.id.startsWith('c-')).length === 0 && locals.length === 0;

  function search(event: FormEvent) {
    event.preventDefault();
    if (!query.trim()) {
      library.setPanel('none');
      setCenter('search');
      return;
    }
    library.setPanel('none');
    setCenter('search');
  }

  async function handleCreatePlaylist(event: FormEvent) {
    event.preventDefault();
    const trimmed = newPlaylistName.trim();
    if (!trimmed || creatingPlaylist || playlistCreateLock.current) return;
    playlistCreateLock.current = true;
    setCreatingPlaylist(true);
    setPlaylistCreateError('');
    try {
      await library.createNamedPlaylist(trimmed);
      setNewPlaylistName('');
      setPlaylistsOpen(false);
      library.setPanel('none');
      setCenter('playlist');
    } catch (error) {
      setPlaylistCreateError('新建歌单失败：' + (error instanceof Error && error.message ? error.message : '请重试'));
    } finally {
      playlistCreateLock.current = false;
      setCreatingPlaylist(false);
    }
  }

  const navActive = (key: Center) => library.panel === 'none' && center === key;

  const renderNavItem = (id: DesktopNavId, label: string) => {
    switch (id) {
      case 'library':
        return (
          <button
            key={id}
            type="button"
            className={navActive('home') ? 'ag-nav-item on' : 'ag-nav-item'}
            onClick={() => { library.setPanel('none'); setCenter('home'); setPlaylistsOpen(false); }}
          >
            <span>{label}</span>
            <i className="ag-dot" aria-hidden="true" />
          </button>
        );
      case 'profile':
        return (
          <button
            key={id}
            type="button"
            className={navActive('profile') ? 'ag-nav-item on' : 'ag-nav-item'}
            onClick={() => { library.setPanel('none'); setCenter('profile'); setPlaylistsOpen(false); }}
          >
            <span>{label}</span>
            <i className="ag-dot" aria-hidden="true" />
          </button>
        );
      case 'recent':
        return (
          <button
            key={id}
            type="button"
            className={navActive('recent') ? 'ag-nav-item on' : 'ag-nav-item'}
            onClick={() => { library.setPanel('none'); setCenter('recent'); setPlaylistsOpen(false); }}
          >
            <span>{label}</span>
            <i className="ag-dot" aria-hidden="true" />
          </button>
        );
      case 'liked':
        return (
          <button
            key={id}
            type="button"
            className={navActive('liked') ? 'ag-nav-item on' : 'ag-nav-item'}
            onClick={() => { library.setPanel('none'); setCenter('liked'); setPlaylistsOpen(false); }}
          >
            <span>{label}</span>
            <i className="ag-dot" aria-hidden="true" />
          </button>
        );
      case 'local':
        return (
          <button
            key={id}
            type="button"
            className={library.panel === 'local' || center === 'local' ? 'ag-nav-item on' : 'ag-nav-item'}
            onClick={() => { library.setPanel('local'); setCenter('local'); setPlaylistsOpen(false); }}
          >
            <span>{label}</span>
            <i className="ag-dot" aria-hidden="true" />
          </button>
        );
      case 'sources':
        return (
          <button
            key={id}
            type="button"
            className={library.panel === 'sources' ? 'ag-nav-item on' : 'ag-nav-item'}
            onClick={() => { setSourceTab('list'); library.setPanel('sources'); setPlaylistsOpen(false); }}
          >
            <span>{label}</span>
            <i className="ag-dot" aria-hidden="true" />
          </button>
        );
      case 'playlists':
        return (
          <div key={id} className="ag-nav-anchor" ref={popoverRef}>
            <button
              type="button"
              className={navActive('playlist') || playlistsOpen ? 'ag-nav-item on' : 'ag-nav-item'}
              aria-expanded={playlistsOpen}
              onClick={() => setPlaylistsOpen((v) => !v)}
            >
              <span>{label}</span>
              {library.playlists.length > 0 && <em className="ag-nav-count">{library.playlists.length}</em>}
              <i className="ag-dot" aria-hidden="true" />
            </button>

            {playlistsOpen && (
              <div className="ag-popover" role="dialog" aria-label="歌单列表">
                <div className="ag-popover-head">
                  <span>我的歌单</span>
                  <small>{library.playlists.length} 个</small>
                </div>
                {library.playlists.length === 0 ? (
                  <p className="ag-popover-empty">还没有歌单，输入名称新建一个</p>
                ) : (
                  <ul className="ag-popover-list">
                    {library.playlists.map((pl) => (
                      <li key={pl.id}>
                        <button
                          type="button"
                          className={library.active?.id === pl.id && center === 'playlist' ? 'on' : ''}
                          onClick={() => {
                            void library.selectPlaylist(pl.id).then(() => {
                              library.setPanel('none');
                              setCenter('playlist');
                              setPlaylistsOpen(false);
                            });
                          }}
                        >
                          <strong>{pl.name}</strong>
                          <span>{pl.trackCount} 首</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <button
                  type="button"
                  className="sp-popover-link"
                  onClick={() => {
                    library.setPanel('none');
                    setCenter('smart');
                    setPlaylistsOpen(false);
                  }}
                >
                  <span>✦ 规则动态歌单</span>
                  <span>›</span>
                </button>
                <form className="ag-popover-create" onSubmit={handleCreatePlaylist}>
                  <input
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                    placeholder="新建歌单名称…"
                    maxLength={40}
                    aria-label="新建歌单名称"
                  />
                  <button type="submit" disabled={creatingPlaylist || !newPlaylistName.trim()}>
                    + 新建
                  </button>
                  {playlistCreateError && <p role="alert" style={{ color: '#d94b45', fontSize: 13, margin: 0 }}>{playlistCreateError}</p>}
                </form>
              </div>
            )}
          </div>
        );
      case 'search':
        return (
          <button
            key={id}
            type="button"
            className={navActive('search') ? 'ag-nav-item on' : 'ag-nav-item'}
            onClick={() => {
              setPlaylistsOpen(false);
              setSearchOpen(false);
              library.setPanel('none');
              setCenter('search');
            }}
          >
            <span>{label}</span>
            <i className="ag-dot" aria-hidden="true" />
          </button>
        );
    }
  };

  const isSplit = uiConfig.libraryView === 'split';


  return (
      <div className={player.item ? 'app ag-app has-track' : 'app ag-app'}>
        {/* Deep Dusk Optical Canvas + Film Grain */}
        <PersonalBgLayer />

        {/* Frameless Top Navigation Rail (Zero Left Sidebar) */}
        {uiConfig.navPosition === 'hidden' && (
          <div className="ag-hidden-nav-pill" role="region" aria-label="快捷导航">
            <button type="button" onClick={() => setCmdkOpen(true)} title="打开命令面板 (⌘K)">
              菜单 · ⌘K
            </button>
            <i aria-hidden="true" />
            <button type="button" onClick={openCustomizer} title="界面自定义">
              自定义
            </button>
          </div>
        )}
        <header className="ag-topbar">
          <button
            type="button"
            className="ag-brand"
            onClick={() => {
              library.setPanel('none');
              setCenter('home');
              setPlaylistsOpen(false);
            }}
          >
            <span className="ag-brand-mark" aria-hidden="true">
              <img src="/icons/icon-64.png" alt="" width={24} height={24} className="ag-brand-img" />
            </span>
            <span className="ag-brand-name">Afterglow</span>
          </button>

          <nav className="ag-nav" aria-label="主导航">
            {uiConfig.desktopNavItems.filter((item) => item.enabled).map((item) => renderNavItem(item.id, item.label))}
          </nav>

          <div className="ag-utils" role="group" aria-label="工具">
            <button
              type="button"
              className={cmdkOpen ? 'ag-util-btn ag-cmdk-btn on' : 'ag-util-btn ag-cmdk-btn'}
              title="全局命令面板 (Ctrl+K / ⌘K)"
              onClick={() => setCmdkOpen(true)}
            >
              <kbd>⌘K</kbd>
            </button>
            <button
              type="button"
              className={library.panel === 'sources' ? 'ag-util-btn on' : 'ag-util-btn'}
              title="音源"
              onClick={() => { setSourceTab('list'); library.setPanel('sources'); setPlaylistsOpen(false); }}
            >
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                <path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                <path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
              <span>音源</span>
            </button>
            <div className="ag-nav-anchor" ref={workbenchRef}>
              <button
                type="button"
                className={workbenchOpen ? 'ag-util-btn on' : 'ag-util-btn'}
                title="更多设置（布局 / 封面补图 / 示例曲 / 后台）"
                aria-expanded={workbenchOpen}
                onClick={() => { setPlaylistsOpen(false); setWorkbenchOpen((v) => !v); }}
              >
                <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                  <rect x="4" y="4" width="6.5" height="6.5" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
                </svg>
                <span>更多设置</span>
              </button>
              {workbenchOpen && (
                <div className="ag-popover ag-workbench-popover" role="dialog" aria-label="更多设置">
                  <div className="ag-popover-head">
                    <span>更多设置</span>
                    <small>布局与工具</small>
                  </div>
                  <div className="ag-wb-section">
                    <span className="ag-wb-label">自由布局与场景预设</span>
                    <FreeDragControls inline />
                  </div>
                  <div className="ag-wb-section">
                    <span className="ag-wb-label">封面自动补图</span>
                    <CoverSetting />
                  </div>
                  <div className="ag-wb-actions">
                    <button
                      type="button"
                      className="ag-wb-action-btn is-accent"
                      onClick={() => {
                        setWorkbenchOpen(false);
                        openCustomizer();
                      }}
                    >
                      <span>界面自定义</span>
                      <small>模板 / 播放栏 / 模块</small>
                    </button>
                    <button
                      type="button"
                      className="ag-wb-action-btn"
                      onClick={() => {
                        setWorkbenchOpen(false);
                        player.playShowcase();
                      }}
                    >
                      <span>试听示例曲</span>
                      <small>45s Live Synth</small>
                    </button>
                    <button
                      type="button"
                      className="ag-wb-action-btn"
                      onClick={() => { location.href = '/admin'; }}
                    >
                      <span>管理后台</span>
                      <small>/admin</small>
                    </button>
                  </div>
                  <div className="ag-wb-foot" style={{ marginTop: 8, fontSize: 11, letterSpacing: '0.04em', color: 'rgba(235, 222, 215, 0.5)' }}>P · 切换纯享　⌘K · 命令面板</div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Optical Stage */}
        <main className="ag-stage">
          <StatusBanners />
          <div key={`${library.panel}-${center}`} className="ag-view-enter">
          {library.panel === 'sources' ? (
            <FreeDraggable id="sources-panel">
              <div className="free-drag-block ag-view-wrap">
                <SourcesPage startOn={sourceTab} forceHelp={showHelp} />
              </div>
            </FreeDraggable>
          ) : library.panel === 'local' ? (
            <FreeDraggable id="local-panel">
              <div className="free-drag-block ag-view-wrap">
                <LocalMusic onClose={() => { library.setPanel('none'); setCenter('home'); }} />
              </div>
            </FreeDraggable>
          ) : center === 'profile' ? (
            <FreeDraggable id="profile-panel">
              <div className="free-drag-block ag-view-wrap">
                <ProfilePage
                  onImportLocal={() => { library.setPanel('local'); setCenter('local'); }}
                  onAddSource={() => { setSourceTab('edit'); library.setPanel('sources'); }}
                  onNavigate={(kind) => {
                    setPlaylistsOpen(false);
                    if (kind === 'liked' || kind === 'recent') { library.setPanel('none'); setCenter(kind); }
                    else if (kind === 'local') { library.setPanel('local'); setCenter('local'); }
                    else if (kind === 'smart') { library.setPanel('none'); setCenter('smart'); }
                    else if (kind === 'sources') { setSourceTab('edit'); library.setPanel('sources'); }
                    else { library.setPanel('none'); setCenter('home'); }
                  }}
                />
              </div>
            </FreeDraggable>
          ) : center === 'search' ? (
            <FreeDraggable id="search-panel">
              <section className="page-block ag-view-wrap">
                <header className="page-hero">
                  <div>
                    <h1>搜索</h1>
                  </div>
                </header>
                <SearchView key={query} initialQuery={query} onPlay={library.playAggregated} onAdd={library.askAdd} onAddSource={() => { setSourceTab('list'); library.setPanel('sources'); }} onImportLocal={() => library.setPanel('local')} onOpenPlaylist={(id) => { void library.selectPlaylist(id).then(() => setCenter('playlist')); }} />
              </section>
            </FreeDraggable>
          ) : center === 'playlist' ? (
            <FreeDraggable id="playlist-detail">
              <div className="free-drag-block ag-view-wrap">
                <PlaylistBrowser
                  playlists={library.playlists}
                  active={library.active}
                  mode="detail"
                  onCreate={library.createNamedPlaylist}
                  onSelect={(id) => void library.selectPlaylist(id)}
                  onRename={library.renameNamedPlaylist}
                  onDelete={async (id) => {
                    await library.deleteNamedPlaylist(id);
                    setCenter('home');
                  }}
                  onRemoveTrack={library.removePlaylistTrack}
                  onPlay={library.playPlaylist}
                  onBack={() => setCenter('home')}
                  backLabel="返回资料库"
                />
              </div>
            </FreeDraggable>
          ) : center === 'smart' ? (
            <FreeDraggable id="smart-playlists-panel">
              <section className="page-block ag-view-wrap">
                <SmartPlaylistSection />
              </section>
            </FreeDraggable>
          ) : center === 'recent' ? (
            <FreeDraggable id="recent-panel">
              <section className="page-block ag-view-wrap">
                <header className="page-hero">
                  <div>
                    <h1>最近播放</h1>
                    <p>刚刚听过的歌会留在这里。</p>
                  </div>
                </header>
                <SplitStage enabled={isSplit}><TrackRows tracks={recent} onPlay={(index) => player.playQueue(recent, index)} onImportLocal={() => library.setPanel('local')} onAddSource={() => { setSourceTab('edit'); library.setPanel('sources'); }} /></SplitStage>
              </section>
            </FreeDraggable>
          ) : center === 'liked' ? (
            <FreeDraggable id="liked-panel">
              <section className="page-block ag-view-wrap">
                <header className="page-hero">
                  <div>
                    <h1>我喜欢</h1>
                    <p>在纯享模式里点亮爱心后，会出现在这里。</p>
                  </div>
                </header>
                <SplitStage enabled={isSplit}><TrackRows tracks={liked} onPlay={(index) => player.playQueue(liked, index)} onImportLocal={() => library.setPanel('local')} onAddSource={() => { setSourceTab('edit'); library.setPanel('sources'); }} /></SplitStage>
              </section>
            </FreeDraggable>
          ) : (
            <DesktopDiscover
              empty={libraryEmpty}
              query={query}
              onQuery={setQuery}
              onSearch={search}
              onShowcaseAt={(startAt, moodId) => {
                player.playShowcase(moodId, startAt);
              }}
              onAdd={() => { setSourceTab('edit'); library.setPanel('sources'); }}
              onLocal={() => library.setPanel('local')}
              recent={recent}
              covers={covers}
              onOpenPlaylist={(id) => { void library.selectPlaylist(id).then(() => setCenter('playlist')); }}
              onAllRecent={() => { library.setPanel('none'); setCenter('recent'); }}
              onEq={() => {
                library.setPanel('none');
                setCenter('profile');
                window.setTimeout(() => window.dispatchEvent(new CustomEvent('afterglow:open-settings', { detail: 'playback' })), 80);
              }}
            >
              {!libraryEmpty && (
                <>
                  {(() => {
                    const localSection = (() => {
                    const localPreview = (() => {
                      const map = new Map<string, QueueItem>();
                      for (const t of [...locals.map(fromLocal), ...playlistSongs.filter((t) => t.source === 'local')]) {
                        const key = `${t.source}:${t.sourceTrackId}`;
                        if (!map.has(key)) map.set(key, t);
                      }
                      return [...map.values()];
                    })();
                    const other = playlistSongs.filter((t) => t.source !== 'local');
                    const preview = localPreview.length > 0 ? localPreview : other;
                    if (preview.length === 0) return loadNote ? <p className="ag-home-note" role="status">{loadNote}</p> : null;
                    return (
                      <div data-home-module="local-preview">
                        <div className="ag-home-head">
                          <h2 className="section-title">{localPreview.length > 0 ? '本地音乐' : '歌单歌曲'}</h2>
                          {localPreview.length > 0 ? (
                            <button type="button" className="ag-home-more" onClick={() => { library.setPanel('local'); setCenter('local'); }}>查看全部 ›</button>
                          ) : (
                            <small className="ag-tabular">{preview.length} 首</small>
                          )}
                        </div>
                        <SplitStage enabled={isSplit}>
                          <TrackRows home tracks={preview.slice(0, 8)} onPlay={(index) => player.playQueue(preview, index)} />
                        </SplitStage>
                        {loadNote && <p className="ag-home-note" role="status">{loadNote}</p>}
                      </div>
                    );
                  })();
                    return (
                      <>
                  {effectiveHomeOrder(uiConfig.homeOrder)
                    .filter((modId) => !uiConfig.homeHidden.includes(modId))
                    .map((modId) => {
                      if (modId === 'categories') {
                        // BIB-45 r2 · 歌曲分类移出首页，保留在本地音乐页
                        return null;
                        return (
                          <div key="home-categories" data-home-module="categories">
                            <CategoryBar tracks={homeTracks} value={homeCategory} onChange={setHomeCategory} />
                          </div>
                        );
                      }
                      if (modId === 'smartPlaylists') {
                        return (
                          <div key="home-smartPlaylists" data-home-module="smartPlaylists">
                            <SmartPlaylistSection />
                          </div>
                        );
                      }
                      if (modId === 'recent') {
                        const topRecent = excludeContinue(recent.filter((t) => t.source !== 'showcase'), continueTarget).slice(0, 5);
                        if (topRecent.length === 0) return <Fragment key="home-recent">{localSection}</Fragment>;
                        return (
                          <Fragment key="home-recent">
                          <div data-home-module="recent">
                            <div className="ag-home-head">
                              <h2 className="section-title">最近播放</h2>
                              <button type="button" className="ag-home-more" onClick={() => { library.setPanel('none'); setCenter('recent'); }}>全部 ›</button>
                            </div>
                            <TrackRows home tracks={topRecent} onPlay={(index) => player.playQueue(topRecent, index)} />
                          </div>
                          {localSection}
                          </Fragment>
                        );
                      }
                      if (modId === 'playlists') {
                        // BIB-45 r2 · 我的歌单已移到顶部继续播放右侧
                        return null;
                        if (library.playlists.length === 0) return null;
                        return (
                          <div key="home-playlists" data-home-module="playlists">
                            <h2 className="section-title">我的歌单</h2>
                            <PlaylistGrid
                              playlists={library.playlists}
                              covers={covers}
                              onOpen={(id) => { void library.selectPlaylist(id).then(() => setCenter('playlist')); }}
                            />
                          </div>
                        );
                      }
                      return null;
                    })}
                        {(!effectiveHomeOrder(uiConfig.homeOrder).includes('recent') || uiConfig.homeHidden.includes('recent')) && localSection}
                      </>
                    );
                  })()}
                </>
              )}
              {/* BIB-45 r2 · 空库首页不再显示歌曲分类 */}
            </DesktopDiscover>
          )}
          </div>
        </main>

        {player.item ? (
          <div className={player.expanded ? 'stage-expand is-open' : 'stage-expand'}>
            <PlayerPanel
              layout="overlay"
              onAdd={(item) =>
                library.askAdd({
                  key: item.key,
                  title: item.title,
                  artist: item.artist,
                  album: item.album,
                  durationMs: item.durationMs,
                  coverSource: item.source,
                  coverTrackId: item.sourceTrackId,
                  sources: [{ source: item.source, sourceName: item.sourceName, sourceTrackId: item.sourceTrackId, playable: true }],
                })
              }
            />
            <button type="button" className="now-close ghost-button spring-press" onClick={() => player.setExpanded(false)}>收起</button>
          </div>
        ) : null}

        <PlayBar />
        <CommandPalette
          open={cmdkOpen}
          onClose={() => setCmdkOpen(false)}
          localList={locals.map(fromLocal)}
          onNavigate={(target, playlistId) => {
            setPlaylistsOpen(false);
            if (target === 'sources') {
              setSourceTab('list');
              library.setPanel('sources');
              return;
            }
            if (target === 'local') {
              library.setPanel('local');
              setCenter('local');
              return;
            }
            if (target === 'playlist' && playlistId) {
              void library.selectPlaylist(playlistId).then(() => {
                library.setPanel('none');
                setCenter('playlist');
              });
              return;
            }
            library.setPanel('none');
            setCenter(target as Center);
          }}
        />
      </div>
  );
}

function fromLocal(track: LocalTrack): QueueItem {
  return {
    key: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album,
    durationMs: track.durationMs,
    source: 'local',
    sourceName: '本地',
    sourceTrackId: track.id,
  };
}

function playlistItem(track: { id: string; title: string; artist: string; album: string; durationMs: number; source: string; sourceTrackId: string }): QueueItem {
  return {
    key: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album,
    durationMs: track.durationMs,
    source: track.source,
    sourceName: track.source === 'local' ? '本地' : track.source,
    sourceTrackId: track.sourceTrackId,
  };
}

const DESKTOP_SHOWCASE_MOODS = [
  { id: 'horizon', trackId: 'horizon-live-v1', title: '落日海平线 · 轻快钢琴', desc: '琥珀晚霞 · 暖色唱片', tone: 'tone-a', startAt: 0 },
  { id: 'darkroom', trackId: 'darkroom-glacier-v1', title: '极夜冰川 · 氛围低音', desc: '冰川极光 · 冷色唱片', tone: 'tone-b', startAt: 13.5 },
  { id: 'stardust', trackId: 'stardust-emerald-v1', title: '翠雾星尘 · 夜间节奏', desc: '松林极光 · 青翠唱片', tone: 'tone-c', startAt: 24.5 },
] as const;

function DesktopDiscover({
  empty,
  query,
  onQuery,
  onSearch,
  onShowcaseAt,
  onAdd,
  onLocal,
  onEq,
  recent = [],
  covers = {},
  onOpenPlaylist,
  onAllRecent,
  children,
}: {
  empty: boolean;
  query: string;
  onQuery: (value: string) => void;
  onSearch: (event: FormEvent) => void;
  onShowcaseAt: (startAt: number, moodId?: 'horizon' | 'darkroom' | 'stardust') => void;
  onAdd: () => void;
  onLocal: () => void;
  onEq: () => void;
  recent?: QueueItem[];
  covers?: Record<string, { source: string; trackId: string; title: string; artist: string } | undefined>;
  onOpenPlaylist?: (id: string) => void;
  onAllRecent?: () => void;
  children?: import("react").ReactNode;
}) {
  useEffect(() => {
    const stage = document.querySelector<HTMLElement>('.ag-stage');
    if (!stage) return;
    const update = () => {
      const end = stage.scrollTop + stage.clientHeight >= stage.scrollHeight - 4;
      stage.classList.toggle('is-home-end', end);
    };
    update();
    stage.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(stage);
    const page = stage.querySelector('.ag-dd');
    if (page) ro.observe(page);
    return () => {
      stage.removeEventListener('scroll', update);
      ro.disconnect();
      stage.classList.remove('is-home-end');
    };
  }, []);
  return (
    <section className="page-block ag-view-wrap ag-dd">
      <header className="ag-dd-head">
        <div className="ag-dd-title">
          <h1>资料库</h1>
        </div>
        {/* BIB-50 · 搜索只保留顶部导航的一个入口 */}
        {/* BIB-45 · 空库时导入 / 添加音源由下方引导卡承担，这里不重复 */}
        <div className="ag-dd-actions" style={empty ? { display: 'none' } : undefined}>
          <button type="button" className="ag-dd-btn is-primary" onClick={onLocal}>导入本地音乐</button>
          <button type="button" className="ag-dd-btn" onClick={onEq}>音效</button>
        </div>
      </header>

      {empty ? (
        <div className="ag-start" data-home-module="start">
          <div className="ag-start-text">
            <strong>导入本地音乐，开始听你自己的歌</strong>
            <small>支持 mp3、flac、m4a、ogg、wav。也可以先添加音源，或试听下面的示例曲。</small>
          </div>
          <div className="ag-start-actions">
            <button type="button" className="ag-start-btn is-primary" onClick={onLocal}>导入本地音乐</button>
            <button type="button" className="ag-start-btn" onClick={onAdd}>添加音源</button>
          </div>
        </div>
      ) : (
        <div className="ag-top-row">
          <ContinueCard recent={recent} />
          <HomePlaylists covers={covers} onOpen={(id) => onOpenPlaylist?.(id)} />
        </div>
      )}

      {empty && <ShowcaseList moods={DESKTOP_SHOWCASE_MOODS} onPlayAt={onShowcaseAt} desktop />}

      {children}


    </section>
  );
}

function SplitStage({ enabled, children }: { enabled: boolean; children: React.ReactNode }) {
  const player = usePlayer();
  const { config: uiConfig } = useUiConfig();
  const splitItem = player.item;
  const splitArt = useCoverArt(
    splitItem
      ? { source: splitItem.source, trackId: splitItem.sourceTrackId, title: splitItem.title, artist: splitItem.artist }
      : null,
  );
  // BIB-39 · 右侧分屏卡片不再内嵌占位；播放列表改为右侧边缘浮层抽屉，按需滑出。
  void enabled;
  return <>{children}</>;

  const playing = player.status === 'playing';
  let activeIdx = -1;
  if (player.lyrics.length > 0) {
    for (let i = player.lyrics.length - 1; i >= 0; i--) {
      if (player.currentTime >= player.lyrics[i].time - 0.15) {
        activeIdx = i;
        break;
      }
    }
    if (activeIdx < 0) activeIdx = 0;
  }
  const lyricSlice =
    activeIdx >= 0
      ? player.lyrics.slice(Math.max(0, activeIdx - 1), Math.min(player.lyrics.length, activeIdx + 3))
      : [];

  return (
    <div className="ag-split-stage">
      <div className="ag-split-list">{children}</div>
      <aside className="ag-split-card" aria-label="当前播放与歌词">
        <SplitStageCover
          mode={uiConfig.stageMode}
          coverUrl={splitArt.url}
          fallback={splitArt.fallback}
          title={player.item?.title || 'Afterglow'}
          artist={player.item?.artist || 'Afterglow'}
          playing={playing && Boolean(player.item)}
        />
        <div className="ag-split-meta">
          <strong>{player.item?.title || '尚无正在播放'}</strong>
          <small>{player.item?.artist || '从左侧选择歌曲开始播放'}</small>
        </div>
        <div className="ag-split-lyrics">
          {lyricSlice.length > 0 ? (
            lyricSlice.map((line, i) => {
              const lineIdx = Math.max(0, activeIdx - 1) + i;
              return (
                <p key={`${line.time}-${i}`} className={lineIdx === activeIdx ? 'is-active' : ''}>
                  {line.text}
                </p>
              );
            })
          ) : (
            <p className="ag-split-lyrics-empty">
              {player.item ? '暂无同步歌词' : '分屏模式 · 左侧选歌，右侧实时封面与歌词'}
            </p>
          )}
        </div>
        <div className="ag-split-actions">
          {player.item ? (
            <>
              <button type="button" className="ag-split-btn" onClick={player.toggle}>
                {playing ? '暂停' : '继续播放'}
              </button>
              <button
                type="button"
                className="ag-split-btn primary"
                onClick={() => window.dispatchEvent(new CustomEvent('afterglow:open-pure'))}
              >
                进入纯享
              </button>
            </>
          ) : (
            <button type="button" className="ag-split-btn primary" onClick={() => player.playShowcase()}>
              试听示例曲
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
