import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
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

  useEffect(() => {
    let stop = false;
    void Promise.all(library.playlists.map(async (playlist) => {
      const detail = await getPlaylist(playlist.id);
      const first = detail.playlist.tracks[0];
      return [playlist.id, first ? { source: first.source, trackId: first.sourceTrackId, title: first.title, artist: first.artist } : null] as const;
    })).then((rows) => {
      if (stop) return;
      const next: Record<string, { source: string; trackId: string; title: string; artist: string }> = {};
      for (const [id, cover] of rows) if (cover) next[id] = cover;
      setCovers(next);
    }).catch(() => undefined);
    return () => { stop = true; };
  }, [library.playlists]);

  useEffect(() => {
    const featured = library.playlists.find((item) => item.trackCount > 0) || library.playlists[0];
    if (!featured) {
      setHomeTracks(locals.map(fromLocal));
      return;
    }
    void getPlaylist(featured.id).then((detail) => {
      const fromPlaylist = detail.playlist.tracks.map(playlistItem);
      const extra = locals.filter((track) => !fromPlaylist.some((item) => item.sourceTrackId === track.id)).map(fromLocal);
      setHomeTracks([...fromPlaylist, ...extra]);
    }).catch(() => setHomeTracks(locals.map(fromLocal)));
  }, [library.playlists, locals]);

  const recent = useMemo(() => readRecent().map(toQueue), [historyTick, player.item]);
  const liked = useMemo(() => readLikedTracks().map(toQueue), [historyTick]);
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
    if (!trimmed || creatingPlaylist) return;
    setCreatingPlaylist(true);
    try {
      await library.createNamedPlaylist(trimmed);
      setNewPlaylistName('');
      setPlaylistsOpen(false);
      library.setPanel('none');
      setCenter('playlist');
    } finally {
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
                </form>
              </div>
            )}
          </div>
        );
      case 'search':
        return searchOpen ? (
          <form key={id} className="ag-inline-search" onSubmit={search}>
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
              <circle cx="11" cy="11" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" />
              <path d="M16 16l4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            <input
              ref={searchInputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setSearchOpen(false);
              }}
              placeholder="搜索歌名、歌手…"
              aria-label="搜索"
              maxLength={80}
            />
            <button
              type="button"
              className="ag-inline-close"
              aria-label="收起搜索"
              onClick={() => setSearchOpen(false)}
            >
              ×
            </button>
          </form>
        ) : (
          <button
            key={id}
            type="button"
            className={navActive('search') ? 'ag-nav-item on' : 'ag-nav-item'}
            onClick={() => {
              setPlaylistsOpen(false);
              setSearchOpen(true);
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
                title="工作台（布局 / 封面补图 / 示例曲 / 后台）"
                aria-expanded={workbenchOpen}
                onClick={() => { setPlaylistsOpen(false); setWorkbenchOpen((v) => !v); }}
              >
                <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                  <rect x="4" y="4" width="6.5" height="6.5" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
                </svg>
                <span>工作台</span>
              </button>
              {workbenchOpen && (
                <div className="ag-popover ag-workbench-popover" role="dialog" aria-label="工作台工具">
                  <div className="ag-popover-head">
                    <span>工作台</span>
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
                    <p className="ag-eyebrow">SEARCH · 声源检索</p>
                    <h1>搜索</h1>
                    <p>在已启用的音源和本地音乐里查找。</p>
                  </div>
                </header>
                <SearchView key={query} initialQuery={query} onPlay={library.playAggregated} onAdd={library.askAdd} />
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
                    <p className="ag-eyebrow">RECENT · 聆听足迹</p>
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
                    <p className="ag-eyebrow">LIKED · 心动收藏</p>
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
              onShowcaseAt={(startAt) => {
                player.playShowcase();
                if (startAt > 0) window.setTimeout(() => player.seek(startAt), 450);
              }}
              onAdd={() => { setSourceTab('edit'); library.setPanel('sources'); }}
              onLocal={() => library.setPanel('local')}
              onEq={() => {
                library.setPanel('none');
                setCenter('profile');
                window.setTimeout(() => window.dispatchEvent(new CustomEvent('afterglow:open-settings', { detail: 'playback' })), 80);
              }}
            >
              {!libraryEmpty && (
                <>
                  {uiConfig.homeOrder
                    .filter((modId) => !uiConfig.homeHidden.includes(modId))
                    .map((modId) => {
                      if (modId === 'categories') {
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
                        if (recent.length === 0) return null;
                        const topRecent = recent.slice(0, 6);
                        return (
                          <div key="home-recent" data-home-module="recent">
                            <h2 className="section-title">最近常听</h2>
                            <TrackRows tracks={topRecent} onPlay={(index) => player.playQueue(topRecent, index)} />
                          </div>
                        );
                      }
                      if (modId === 'playlists') {
                        return (
                          <div key="home-playlists" data-home-module="playlists">
                            <h2 className="section-title">歌单</h2>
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
                  <h2 className="section-title">歌曲</h2>
                  <SplitStage enabled={isSplit}>
                    <TrackRows
                      tracks={homeCategory === ALL_CATEGORY ? homeTracks : homeTracks.filter((t) => categoryOf(t) === homeCategory)}
                      onPlay={(index) => {
                        const list = homeCategory === ALL_CATEGORY ? homeTracks : homeTracks.filter((t) => categoryOf(t) === homeCategory);
                        player.playQueue(list, index);
                      }}
                    />
                  </SplitStage>
                </>
              )}
              {libraryEmpty && (
                <div className="ag-dd-categories" data-home-module="categories">
                  <CategoryBar tracks={[]} value={ALL_CATEGORY} onChange={() => undefined} overview />
                </div>
              )}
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
  { id: 'horizon', title: '示例曲 · 轻快钢琴', desc: '内置示例 · 从头播放', tone: 'tone-a', startAt: 0 },
  { id: 'darkroom', title: '示例曲 · 温暖低音', desc: '内置示例 · 从 0:13 播放', tone: 'tone-b', startAt: 13.5 },
  { id: 'stardust', title: '示例曲 · 夜间节奏', desc: '内置示例 · 从 0:24 播放', tone: 'tone-c', startAt: 24.5 },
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
  children,
}: {
  empty: boolean;
  query: string;
  onQuery: (value: string) => void;
  onSearch: (event: FormEvent) => void;
  onShowcaseAt: (startAt: number) => void;
  onAdd: () => void;
  onLocal: () => void;
  onEq: () => void;
  children?: import("react").ReactNode;
}) {
  return (
    <section className="page-block ag-view-wrap ag-dd">
      <header className="ag-dd-head">
        <div className="ag-dd-title">
          <h1>{empty ? '发现' : '资料库'}</h1>
        </div>
        <form className="ag-dd-search" onSubmit={onSearch} role="search">
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
            <circle cx="11" cy="11" r="6" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path d="M15.6 15.6L20 20" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <input
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="搜索歌曲、歌手、歌单"
            aria-label="搜索歌曲、歌手、歌单"
            maxLength={80}
          />
        </form>
        <div className="ag-dd-actions">
          <button type="button" className="ag-dd-btn is-primary" onClick={onLocal}>导入本地音乐</button>
          <button type="button" className="ag-dd-btn" onClick={onAdd}>添加音源</button>
          <button type="button" className="ag-dd-btn" onClick={onEq}>音效</button>
        </div>
      </header>

      {empty && (
        <div className="ag-dd-hint" role="status">
          <span>还没有导入本地歌曲，可以先听听下面的示例曲。</span>
        </div>
      )}

      <section className="ag-shelf ag-dd-shelf" aria-label="推荐试听">
        <div className="ag-shelf-head">
          <h2>推荐试听</h2>
          <button type="button" className="ag-shelf-more" onClick={() => onShowcaseAt(0)}>播放全部</button>
        </div>
        <div className="ag-shelf-scroll ag-dd-shelf-scroll">
          {DESKTOP_SHOWCASE_MOODS.map((mood) => (
            <button key={mood.id} type="button" className={`ag-rec-card ${mood.tone}`} onClick={() => onShowcaseAt(mood.startAt)}>
              <span className="ag-rec-cover" aria-hidden="true">
                <span className="ag-rec-badge">示例</span>
                <span className="ag-rec-art">
                  <svg viewBox="0 0 48 48" width="52" height="52"><circle cx="24" cy="24" r="21" fill="none" stroke="currentColor" strokeWidth="1.4" opacity="0.55"/><circle cx="24" cy="24" r="14" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.35"/><path d="M28.5 14.5v14.2" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"/><path d="M28.5 14.5l-8 2.2v13" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none"/><ellipse cx="18" cy="30.2" rx="3.4" ry="2.6" fill="currentColor" transform="rotate(-18 18 30.2)"/><ellipse cx="26" cy="28.4" rx="3.4" ry="2.6" fill="currentColor" transform="rotate(-18 26 28.4)"/></svg>
                </span>
                <span className="ag-rec-play">
                  <svg viewBox="0 0 24 24" width="13" height="13"><path d="M8.5 5.8v12.4l10.2-6.2L8.5 5.8z" fill="currentColor" /></svg>
                </span>
              </span>
              <strong>{mood.title}</strong>
              <small>{mood.desc}</small>
            </button>
          ))}
        </div>
      </section>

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
  if (!enabled) return <>{children}</>;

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
