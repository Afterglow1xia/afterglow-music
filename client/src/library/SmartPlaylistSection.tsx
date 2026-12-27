import { useEffect, useMemo, useRef, useState } from 'react';
import { TrackRows } from '../shell/TrackRows';
import { usePlayer, type QueueItem } from '../player';
import { useCoverArt } from '../covers/useCoverArt';
import { cardTilt } from '../components/tilt';
import { SmartPlaylistEditor } from './SmartPlaylistEditor';
import { useSmartLibrary } from './useSmartLibrary';
import {
  formatPlaylistSummary,
  formatRuleSummary,
  formatSortSummary,
  type SmartPlaylist,
  type SmartTrack,
} from './smartPlaylists';
import './smart-playlists.css';

function toQueue(track: SmartTrack): QueueItem {
  return {
    key: track.key || track.source + ':' + track.sourceTrackId,
    title: track.title,
    artist: track.artist,
    album: track.album,
    durationMs: track.durationMs,
    source: track.source,
    sourceName: track.sourceName || track.source,
    sourceTrackId: track.sourceTrackId,
  };
}

function shuffled<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function hashOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const ART_BY_ID: Record<string, string> = {
  'builtin-late-night': 'night',
  'builtin-heavy-rotation': 'amber',
  'builtin-forgotten-gems': 'rose',
  'builtin-long-tracks': 'slate',
  'builtin-instrumental': 'teal',
};
const CUSTOM_ARTS = ['night', 'amber', 'rose', 'slate', 'teal', 'wine', 'dusk'];

function artOf(playlist: SmartPlaylist): string {
  return ART_BY_ID[playlist.id] ?? CUSTOM_ARTS[hashOf(playlist.id) % CUSTOM_ARTS.length];
}

/** 一行安静的规则摘要，例如「已喜欢 · 超过 30 天未听」。 */
function quietSummary(playlist: SmartPlaylist): string {
  if (playlist.rules.length === 0) return '全部歌曲';
  const parts = playlist.rules.map((rule) => formatRuleSummary(rule).replace('（含从未播放）', ''));
  return parts.join(playlist.matchMode === 'any' && parts.length > 1 ? ' · 或 · ' : ' · ');
}

function PlayGlyph({ size = 14 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path fill="currentColor" d="M8.2 5.6v12.8a.8.8 0 0 0 1.22.68l10.2-6.4a.8.8 0 0 0 0-1.36L9.42 4.92a.8.8 0 0 0-1.22.68z" />
    </svg>
  );
}

function DotsGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <circle cx="5.5" cy="12" r="1.7" fill="currentColor" />
      <circle cx="12" cy="12" r="1.7" fill="currentColor" />
      <circle cx="18.5" cy="12" r="1.7" fill="currentColor" />
    </svg>
  );
}

/** 暗房光学封套：每种配方一套独特的光影几何。 */
function OpticalArt({ art, seed }: { art: string; seed: number }) {
  const tilt = (seed % 40) - 20;
  return (
    <span className={'sp-art sp-art-' + art} aria-hidden="true">
      <span className="sp-art-glow a" />
      <span className="sp-art-glow b" />
      <svg className="sp-art-geo" viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice">
        {art === 'night' && (
          <g>
            <circle cx="138" cy="58" r="26" fill="rgba(226,232,255,0.92)" />
            <circle cx="128" cy="52" r="24" fill="#141a3a" opacity="0.55" />
            <g fill="none" stroke="rgba(200,210,255,0.22)" strokeWidth="0.8">
              <circle cx="138" cy="58" r="44" />
              <circle cx="138" cy="58" r="64" />
              <circle cx="138" cy="58" r="86" />
            </g>
            <g fill="rgba(230,236,255,0.8)">
              <circle cx="42" cy="40" r="1.1" /><circle cx="70" cy="92" r="0.8" /><circle cx="30" cy="120" r="1" />
              <circle cx="96" cy="28" r="0.7" /><circle cx="170" cy="130" r="0.9" /><circle cx="58" cy="160" r="0.8" />
            </g>
            <path d="M0 168 Q100 140 200 172 L200 200 L0 200Z" fill="rgba(8,10,28,0.55)" />
          </g>
        )}
        {art === 'amber' && (
          <g>
            <circle cx="104" cy="104" r="78" fill="#0b0807" opacity="0.72" />
            <g fill="none" stroke="rgba(255,214,170,0.16)" strokeWidth="0.7">
              {[70, 62, 54, 46, 38, 30].map((r) => <circle key={r} cx="104" cy="104" r={r} />)}
            </g>
            <path d="M104 26 A78 78 0 0 1 180 92" fill="none" stroke="rgba(255,226,190,0.55)" strokeWidth="2.2" strokeLinecap="round" />
            <circle cx="104" cy="104" r="20" fill="rgba(240,160,84,0.9)" />
            <circle cx="104" cy="104" r="4" fill="#1a0e06" />
          </g>
        )}
        {art === 'rose' && (
          <g>
            <circle cx="100" cy="96" r="70" fill="none" stroke="rgba(255,214,190,0.28)" strokeWidth="0.9" />
            <circle cx="100" cy="96" r="52" fill="none" stroke="rgba(255,214,190,0.18)" strokeWidth="0.7" />
            <circle cx="100" cy="96" r="34" fill="rgba(255,206,176,0.16)" />
            <rect x="0" y="0" width="200" height="200" fill="url(#none)" />
            <g stroke="rgba(255,230,210,0.10)" strokeWidth="0.6">
              {Array.from({ length: 9 }, (_, i) => <line key={i} x1={i * 24 - 10} y1="0" x2={i * 24 + 30} y2="200" />)}
            </g>
            <path d="M62 128 C80 112 120 112 138 128" fill="none" stroke="rgba(255,220,196,0.5)" strokeWidth="1.2" strokeLinecap="round" />
          </g>
        )}
        {art === 'slate' && (
          <g>
            <circle cx="100" cy="118" r="34" fill="rgba(214,226,246,0.55)" />
            <rect x="0" y="124" width="200" height="76" fill="rgba(16,24,40,0.55)" />
            <path d="M0 124 Q100 118 200 124" stroke="rgba(230,238,255,0.45)" strokeWidth="0.8" fill="none" />
            <g stroke="rgba(220,230,250,0.16)" strokeWidth="0.7">
              <line x1="30" y1="140" x2="170" y2="140" /><line x1="56" y1="154" x2="144" y2="154" /><line x1="76" y1="168" x2="124" y2="168" />
            </g>
            <g fill="none" stroke="rgba(210,222,245,0.14)" strokeWidth="0.8">
              <circle cx="100" cy="118" r="52" /><circle cx="100" cy="118" r="72" />
            </g>
          </g>
        )}
        {art === 'teal' && (
          <g>
            <path d="M150 -10 L186 -10 L92 210 L40 210 Z" fill="rgba(190,255,236,0.13)" />
            <path d="M168 -10 L176 -10 L70 210 L58 210 Z" fill="rgba(210,255,244,0.16)" />
            <g fill="none" stroke="rgba(170,240,220,0.22)" strokeWidth="0.8">
              <circle cx="70" cy="132" r="40" /><circle cx="70" cy="132" r="26" />
            </g>
            <circle cx="70" cy="132" r="5" fill="rgba(190,255,236,0.7)" />
          </g>
        )}
        {art === 'wine' && (
          <g transform={'rotate(' + tilt + ' 100 100)'}>
            <ellipse cx="100" cy="100" rx="80" ry="30" fill="none" stroke="rgba(255,200,210,0.28)" strokeWidth="0.9" />
            <ellipse cx="100" cy="100" rx="56" ry="20" fill="none" stroke="rgba(255,200,210,0.2)" strokeWidth="0.8" />
            <circle cx="100" cy="100" r="22" fill="rgba(230,120,140,0.55)" />
          </g>
        )}
        {art === 'dusk' && (
          <g>
            <path d="M0 150 L60 96 L96 132 L140 78 L200 140 L200 200 L0 200Z" fill="rgba(20,12,30,0.5)" />
            <circle cx="140" cy="70" r="22" fill="rgba(255,196,150,0.75)" />
            <g stroke="rgba(255,220,200,0.14)" strokeWidth="0.7">
              <line x1="0" y1="52" x2="200" y2="40" /><line x1="0" y1="70" x2="200" y2="58" />
            </g>
          </g>
        )}
      </svg>
      <span className="sp-art-grain" />
      <span className="sp-art-sheen" />
    </span>
  );
}

function CoverArt({ playlist, cover }: { playlist: SmartPlaylist; cover?: SmartTrack }) {
  const art = useCoverArt(cover ? { source: cover.source, trackId: cover.sourceTrackId, title: "", artist: "" } : null);
  const kind = artOf(playlist);
  if (cover && !art.fallback) {
    return (
      <span className={'sp-art sp-art-' + kind + ' has-photo'} aria-hidden="true">
        <img src={art.url} alt="" />
        <span className="sp-art-photo-tint" />
        <span className="sp-art-grain" />
        <span className="sp-art-sheen" />
      </span>
    );
  }
  return <OpticalArt art={kind} seed={hashOf(playlist.id)} />;
}

function MoreMenu({
  playlist,
  onEdit,
  onDelete,
}: {
  playlist: SmartPlaylist;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setConfirm(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('touchstart', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('touchstart', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="sp-more" ref={ref}>
      <button
        type="button"
        className={open ? 'sp-more-btn on' : 'sp-more-btn'}
        aria-label={'更多操作 ' + playlist.name}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
          setConfirm(false);
        }}
      >
        <DotsGlyph />
      </button>
      {open && (
        <div className="sp-menu" role="menu" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            role="menuitem"
            aria-label={'编辑 ' + playlist.name}
            onClick={() => {
              setOpen(false);
              onEdit();
            }}
          >
            编辑规则
          </button>
          {confirm ? (
            <button
              type="button"
              role="menuitem"
              className="danger"
              onClick={() => {
                setOpen(false);
                setConfirm(false);
                onDelete();
              }}
            >
              确认删除
            </button>
          ) : (
            <button type="button" role="menuitem" className="danger" aria-label={'删除 ' + playlist.name} onClick={() => setConfirm(true)}>
              删除
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function SmartPlaylistSection({ compact = false }: { compact?: boolean }) {
  const lib = useSmartLibrary();
  const player = usePlayer();
  const [openId, setOpenId] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ open: boolean; initial: SmartPlaylist | null }>({ open: false, initial: null });
  const [confirmRestore, setConfirmRestore] = useState(false);

  const evaluated = useMemo(
    () => lib.playlists.map((playlist) => ({ playlist, tracks: lib.evaluate(playlist) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lib.playlists, lib.tracks, lib.context],
  );
  const opened = openId ? evaluated.find((e) => e.playlist.id === openId) ?? null : null;
  const sectionClass = 'sp-section' + (compact ? ' compact' : '');

  const editorNode = editor.open ? (
    <SmartPlaylistEditor
      initial={editor.initial}
      tracks={lib.tracks}
      context={lib.context}
      onClose={() => setEditor({ open: false, initial: null })}
      onSave={(playlist) => {
        lib.save(playlist);
        setEditor({ open: false, initial: null });
      }}
    />
  ) : null;

  if (opened) {
    const { playlist, tracks } = opened;
    const queue = tracks.map(toQueue);
    return (
      <section className={sectionClass + ' sp-detail'} aria-label={'规则动态歌单：' + playlist.name}>
        <button type="button" className="sp-back" onClick={() => setOpenId(null)}>‹ 规则动态歌单</button>
        <header className="sp-detail-head">
          <div className="sp-detail-cover">
            <CoverArt playlist={playlist} cover={tracks[0]} />
          </div>
          <div className="sp-detail-meta">
            <p className="sp-kicker">{playlist.builtin ? '私人电台配方' : '自定义规则'}</p>
            <h2>{playlist.name}</h2>
            <p className="sp-detail-rule">{quietSummary(playlist)}</p>
            <p className="sp-detail-count">{tracks.length} 首 · {formatSortSummary(playlist)} · 自动更新</p>
            <div className="sp-detail-actions">
              <button type="button" className="sp-pill-btn primary" disabled={queue.length === 0} onClick={() => player.playQueue(queue, 0)}>
                <PlayGlyph size={12} /> 播放
              </button>
              <button type="button" className="sp-pill-btn" disabled={queue.length === 0} onClick={() => player.playQueue(shuffled(queue), 0)}>随机播放</button>
              <button type="button" className="sp-text-btn" onClick={() => setEditor({ open: true, initial: playlist })}>编辑规则</button>
            </div>
          </div>
        </header>
        {queue.length === 0 ? (
          <div className="sp-empty">
            <p className="sp-empty-title">暂时还没有歌曲符合这些规则</p>
            <p>它会在你的曲库里自动寻找：{formatPlaylistSummary(playlist)}。</p>
            <p>多听几首歌、点亮喜欢、或给歌曲设置分类后，符合条件的歌会自动出现在这里。</p>
          </div>
        ) : (
          <TrackRows tracks={queue} onPlay={(index) => player.playQueue(queue, index)} />
        )}
        {editorNode}
      </section>
    );
  }

  return (
    <section className={sectionClass} aria-label="规则动态歌单">
      <header className="sp-head">
        <div className="sp-head-text">
          <h2 className="sp-title">规则动态歌单</h2>
          <p className="sp-sub">按条件自动收录，随曲库与聆听记录更新</p>
        </div>
        <div className="sp-head-actions">
          {confirmRestore ? (
            <>
              <button type="button" className="sp-text-btn" onClick={() => { lib.restoreBuiltins(); setConfirmRestore(false); }}>确认恢复</button>
              <button type="button" className="sp-text-btn quiet" onClick={() => setConfirmRestore(false)}>取消</button>
            </>
          ) : (
            <button type="button" className="sp-text-btn quiet" onClick={() => setConfirmRestore(true)}>恢复默认</button>
          )}
          <button type="button" className="sp-pill-btn" aria-label="+ 新建规则歌单" onClick={() => setEditor({ open: true, initial: null })}>+ 新建</button>
        </div>
      </header>

      {evaluated.length === 0 ? (
        <div className="sp-empty">
          <p className="sp-empty-title">还没有规则歌单</p>
          <p>点「恢复默认」找回 5 个内置配方，或新建一个自己的规则。</p>
        </div>
      ) : (
        <div className="sp-gallery">
          {evaluated.map(({ playlist, tracks }) => (
            <article className="sp-card" key={playlist.id} data-smart-id={playlist.id}>
              <div className="sp-cover ag-tilt-card" {...cardTilt}>
                <button type="button" className="sp-card-main sp-cover-open" onClick={() => setOpenId(playlist.id)} aria-label={'打开规则歌单 ' + playlist.name}>
                  <CoverArt playlist={playlist} cover={tracks[0]} />
                </button>
                <span className="sp-cover-count">{tracks.length} 首</span>
                <MoreMenu
                  playlist={playlist}
                  onEdit={() => setEditor({ open: true, initial: playlist })}
                  onDelete={() => lib.remove(playlist.id)}
                />
                <button
                  type="button"
                  className="sp-cover-play"
                  disabled={tracks.length === 0}
                  aria-label={'播放 ' + playlist.name}
                  onClick={() => player.playQueue(tracks.map(toQueue), 0)}
                >
                  <PlayGlyph size={15} />
                </button>
              </div>
              <button type="button" className="sp-card-main sp-card-text" onClick={() => setOpenId(playlist.id)} tabIndex={-1}>
                <strong className="sp-card-name">{playlist.name}</strong>
                <span className="sp-card-rule">{quietSummary(playlist)}</span>
                <span className="sp-card-rule sp-card-rule-mobile">{quietSummary(playlist)} · {tracks.length} 首</span>
              </button>
              <div className="sp-row-actions">
                <button
                  type="button"
                  className="sp-row-play"
                  disabled={tracks.length === 0}
                  aria-label={'播放 ' + playlist.name}
                  onClick={() => player.playQueue(tracks.map(toQueue), 0)}
                >
                  <PlayGlyph size={13} />
                </button>
                <MoreMenu
                  playlist={playlist}
                  onEdit={() => setEditor({ open: true, initial: playlist })}
                  onDelete={() => lib.remove(playlist.id)}
                />
              </div>
            </article>
          ))}
        </div>
      )}
      {editorNode}
    </section>
  );
}
