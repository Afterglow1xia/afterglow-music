import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PlaylistCover } from './PlaylistCover';

import { useLibrary } from '../shell/library';
import type { PlaylistDetail, PlaylistSummary, PlaylistTrack } from '../../../shared/types';
import { CoverImage } from './CoverImage';
import { TrackRows } from '../shell/TrackRows';

interface Props {
  playlists: PlaylistSummary[];
  active: PlaylistDetail | null;
  mode: 'list' | 'detail' | 'both';
  onCreate: (name: string) => Promise<void>;
  onSelect: (id: string) => void;
  onRename: (id: string, name: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onRemoveTrack: (playlistId: string, itemId: string) => Promise<void>;
  onPlay: (tracks: PlaylistTrack[], index: number) => void;
  onBack?: () => void;
  backLabel?: string;
  rail?: boolean;
  covers?: Record<string, { source: string; trackId: string; title: string; artist: string } | undefined>;
}

function playlistDuration(tracks: PlaylistTrack[]): string {
  const seconds = Math.round(tracks.reduce((sum, track) => sum + (Number(track.durationMs) || 0), 0) / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return hours + ' 小时 ' + minutes + ' 分钟';
  if (minutes > 0) return minutes + ' 分钟';
  return seconds + ' 秒';
}

export function PlaylistBrowser({
  playlists,
  active,
  mode,
  onCreate,
  onSelect,
  onRename,
  onDelete,
  onRemoveTrack,
  onPlay,
  onBack,
  backLabel = '返回搜索',
  rail = false,
  covers = {},
}: Props) {
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [createError, setCreateError] = useState('');
  const creatingRef = useRef(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const activeId = active?.id;
  useEffect(() => {
    setMenuOpen(false);
    setConfirmDelete(false);
    setEditing(false);
  }, [activeId]);
  useEffect(() => {
    if (!menuOpen) return;
    const outside = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [menuOpen]);
  const library = useLibrary();
  // 撤销用：移除前先记下这首歌
  const removedRef = useRef(new Map<string, PlaylistTrack & { undoIndex?: number; undoOrder?: string[] }>());

  async function create(event: FormEvent) {
    event.preventDefault();
    const next = name.trim();
    if (!next || creatingRef.current || busy) return;
    creatingRef.current = true;
    setCreateError('');
    setBusy(true);
    try {
      await onCreate(next);
      setName('');
      setAdding(false);
    } catch (error) {
      const reason = error instanceof Error && error.message ? error.message : '请重试';
      setCreateError('新建歌单失败：' + reason);
    } finally {
      creatingRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div className={mode === 'detail' ? 'playlist-browser is-detail-page' : 'playlist-browser'}>
      {mode !== 'detail' && rail && (
        <div className="playlist-list rail-list">
          <div className="rail-head">
            <h2>歌单</h2>
            <button type="button" className="rail-plus" aria-label="新建歌单" onClick={() => setAdding(true)}>
              +
            </button>
          </div>
          {adding && (
            <form className="create-row" aria-busy={busy} onSubmit={(event) => void create(event)}>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="歌单名称"
                aria-label="新歌单名称"
                maxLength={30}
                readOnly={busy}
                autoFocus
              />
              {createError && <p className="field-error create-error" role="alert">{createError}</p>}
            </form>
          )}
          {playlists.length === 0 && !adding && (
            <button type="button" className="rail-empty" onClick={() => setAdding(true)}>
              暂无歌单 · 点 + 新建
            </button>
          )}
          <ul>
            {playlists.map((playlist) => (
              <li key={playlist.id}>
                <button
                  type="button"
                  className={active?.id === playlist.id ? 'rail-item on' : 'rail-item'}
                  onClick={() => onSelect(playlist.id)}
                >
                  <span className="rail-thumb">
                    {covers[playlist.id] ? (
                      <CoverImage source={covers[playlist.id]!.source} trackId={covers[playlist.id]!.trackId} title={covers[playlist.id]!.title} artist={covers[playlist.id]!.artist} alt="" />
                    ) : (
                      <i aria-hidden="true" />
                    )}
                  </span>
                  <strong>{playlist.name}</strong>
                  <span>{playlist.trackCount}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {mode !== 'detail' && !rail && (
        <div className="playlist-list">
          <h2>歌单</h2>
          <form className="create-row" aria-busy={busy} onSubmit={(event) => void create(event)}>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="新歌单名称"
              aria-label="新歌单名称"
              maxLength={30}
              readOnly={busy}
            />
            <button className="primary-button" type="submit" disabled={busy}>
              {busy ? '创建中…' : '新建'}
            </button>
            {createError && <p className="field-error create-error" role="alert">{createError}</p>}
          </form>
          {playlists.length === 0 && <p className="empty">还没有歌单。先建一个，再把搜索结果加进来。</p>}
          <ul>
            {playlists.map((playlist) => (
              <li key={playlist.id}>
                <button
                  type="button"
                  className={active?.id === playlist.id ? 'playlist-item active' : 'playlist-item'}
                  onClick={() => onSelect(playlist.id)}
                >
                  <strong>{playlist.name}</strong>
                  <span>{playlist.trackCount} 首</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {mode !== 'list' && (
        <div className="playlist-detail">
          {!active && (
            <>
              {onBack && <button type="button" className="pl-back" onClick={onBack} aria-label={backLabel}><span aria-hidden="true">‹</span> 返回</button>}
              <p className="empty">选一个歌单，查看里面的歌。</p>
            </>
          )}
          {active && (
            <>
              <header className="pl-hero">
                <div className="pl-top">
                  {onBack ? (
                    <button type="button" className="pl-back" onClick={onBack} aria-label={backLabel} title={backLabel}>
                      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M14.5 5 7.5 12l7 7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                      <span>返回</span>
                    </button>
                  ) : <span />}
                  <div className="pl-menu-wrap" ref={menuRef}>
                    <button type="button" className="pl-more" aria-label="歌单更多操作" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
                      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="5" cy="12" r="1.7" fill="currentColor"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/><circle cx="19" cy="12" r="1.7" fill="currentColor"/></svg>
                    </button>
                    {menuOpen && (
                      <div className="pl-menu" role="menu" aria-label="歌单操作">
                        <button type="button" role="menuitem" onClick={() => { setDraft(active.name); setEditing(true); setMenuOpen(false); }}>改名</button>
                        <button type="button" role="menuitem" className="pl-delete" onClick={() => { setConfirmDelete(true); setMenuOpen(false); }}>删除歌单</button>
                      </div>
                    )}
                  </div>
                </div>
                <div className="pl-heading">
                  <PlaylistCover id={active.id} trackCount={active.tracks.length} initialTracks={active.tracks} className="pl-cover" />
                  <div className="pl-meta">
                    {editing ? (
                      <form className="create-row pl-rename" onSubmit={(event) => {
                        event.preventDefault();
                        void onRename(active.id, draft).then(() => setEditing(false));
                      }}>
                        <input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={30} aria-label="歌单新名称" autoFocus />
                        <div className="pl-rename-actions">
                          <button className="primary-button" type="submit">保存</button>
                          <button className="pl-secondary" type="button" onClick={() => setEditing(false)}>取消</button>
                        </div>
                      </form>
                    ) : <h2>{active.name}</h2>}
                    <p className="pl-summary">{active.tracks.length} 首 · {playlistDuration(active.tracks)}</p>
                    <div className="pl-actions">
                      <button type="button" className="pl-primary" disabled={active.tracks.length === 0} onClick={() => onPlay(active.tracks, 0)}>
                        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>
                        播放全部
                      </button>
                      <button type="button" className="pl-secondary" disabled={active.tracks.length === 0} onClick={() => {
                        const shuffled = [...active.tracks];
                        for (let i = shuffled.length - 1; i > 0; i--) {
                          const j = Math.floor(Math.random() * (i + 1));
                          [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
                        }
                        onPlay(shuffled, 0);
                      }}>
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>
                        随机
                      </button>
                    </div>
                  </div>
                </div>
                {confirmDelete && (
                  <div className="pl-confirm" role="alertdialog" aria-label="确认删除歌单">
                    <span>删除歌单「{active.name}」？歌单里的歌曲不会从曲库删除。</span>
                    <div>
                      <button type="button" className="pl-secondary" onClick={() => setConfirmDelete(false)} autoFocus>取消</button>
                      <button type="button" className="pl-confirm-delete" onClick={() => void onDelete(active.id)}>确认删除</button>
                    </div>
                  </div>
                )}
              </header>
              {active.tracks.length === 0 && <p className="empty">这个歌单还是空的。去搜索里点「加入歌单」。</p>}
              <TrackRows
                tracks={active.tracks.map((track) => ({
                  key: track.id,
                  title: track.title,
                  artist: track.artist,
                  album: track.album,
                  durationMs: track.durationMs,
                  source: track.source,
                  sourceName: track.source,
                  sourceTrackId: track.sourceTrackId,
                }))}
                onPlay={(index) => onPlay(active.tracks, index)}
                onRemove={(item) => {
                  const original = active.tracks.find((t) => t.id === item.key);
                  if (original) removedRef.current.set(item.key, { ...original, undoIndex: active.tracks.indexOf(original), undoOrder: active.tracks.map((t) => t.id) });
                  return onRemoveTrack(active.id, item.key);
                }}
                onUndoRemove={(item) => {
                  const original = removedRef.current.get(item.key);
                  if (original) void library.restorePlaylistTrack(active.id, original, original.undoIndex, original.undoOrder);
                }}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}
