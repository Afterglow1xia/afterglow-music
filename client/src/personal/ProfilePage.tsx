import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { getPlaylist, localTracks } from '../api';
import { usePlayer, type QueueItem } from '../player';
import { useOpenPure } from '../pure/context';
import { readLikedTracks, readRecent, toQueue } from '../shell/history';
import { useLibrary } from '../shell/library';
import { PlatformSyncCard } from '../components/PlatformSyncCard';
import { useUiConfig, type ModuleId } from './uiConfigStore';
import { updateDspSettings, type ReverbMode } from '../audio/dspEngine';
import { ZoneColorPanel } from './ZoneColorPanel';
import { CoverAlchemyCard } from './CoverAlchemyCard';
import { SoundStagePanel } from '../components/SoundStagePanel';
import { LyricLayoutPicker } from '../pure/LyricLayoutPicker';
import { CoverSetting } from '../covers/CoverSetting';
import { useLyricVisibility } from '../lyric-order';
import { useShowRoma } from '../pure/romaPref';
import './profile-clean.css';
import { setAmbienceLevel, stopAllAmbience, type AmbienceId } from '../audio/ambienceEngine';
import {
  LYRIC_FONT_OPTIONS,
  LYRIC_PATH_OPTIONS,
  MOOD_TAGS,
  PRESET_AVATARS,
  STAGE_MODE_OPTIONS,
  THEME_PRESETS,
  VISUALIZER_OPTIONS,
  resizeImageToDataUrl,
  usePersonal,
} from './themeStore';

export type ProfileNavKind = 'liked' | 'recent' | 'local' | 'playlists' | 'smart' | 'sources';
type SettingsTab = 'theme' | 'layout' | 'sources' | 'playback';

interface ProfilePageProps {
  onImportLocal?: () => void;
  onAddSource?: () => void;
  compact?: boolean;
  onNavigate?: (kind: ProfileNavKind) => void;
}

interface MoodRadioDef {
  id: 'late-night' | 'focus' | 'golden-hour' | 'after-rain';
  title: string;
  en: string;
  desc: string;
  accent: string;
  reverb: ReverbMode;
  wet: number;
  ambience: Partial<Record<AmbienceId, number>>;
  emptyMode: 'showcase' | 'soundscape';
  emptyToast: string;
}

const MOOD_RADIOS: readonly MoodRadioDef[] = [
  {
    id: 'late-night',
    title: '深夜微醺',
    en: 'LATE NIGHT',
    desc: '深夜唱片房 · 黑胶炒豆 · 慢节奏长曲',
    accent: '#f4a261',
    reverb: 'vinyl_room',
    wet: 0.28,
    ambience: { vinyl: 0.28 },
    emptyMode: 'showcase',
    emptyToast: '已开启深夜微醺黑胶声场与示例曲试听',
  },
  {
    id: 'focus',
    title: '专注心流',
    en: 'DEEP FOCUS',
    desc: '雨夜车厢 · 细雨白噪 · 稳定伴读声场',
    accent: '#8fa8d6',
    reverb: 'rain_car',
    wet: 0.22,
    ambience: { rain: 0.40 },
    emptyMode: 'soundscape',
    emptyToast: '已开启专注雨夜声场',
  },
  {
    id: 'golden-hour',
    title: '日落',
    en: 'GOLDEN HOUR',
    desc: '音乐厅 · 海岸浪涌 · 宽广暖光声场',
    accent: '#e76f51',
    reverb: 'concert_hall',
    wet: 0.26,
    ambience: { surf: 0.32 },
    emptyMode: 'showcase',
    emptyToast: '已开启日落海浪声场与示例曲试听',
  },
  {
    id: 'after-rain',
    title: '雨后慢行',
    en: 'AFTER RAIN',
    desc: '唱片房 · 细雨与壁炉 · 柔和治愈慢歌',
    accent: '#d4956a',
    reverb: 'vinyl_room',
    wet: 0.20,
    ambience: { rain: 0.24, hearth: 0.28 },
    emptyMode: 'soundscape',
    emptyToast: '已开启雨后壁炉治愈声场',
  },
];

function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function formatDate(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}.${m}.${day} · ${hh}:${mm}`;
}

export function ProfilePage({ onImportLocal, onAddSource, compact = false, onNavigate }: ProfilePageProps) {
  const {
    profile,
    theme,
    purePrefs,
    capsules,
    updateProfile,
    updateTheme,
    setThemePreset,
    updatePurePrefs,
    updateCapsuleNote,
    deleteCapsule,
  } = usePersonal();
  const library = useLibrary();
  const player = usePlayer();
  const openPure = useOpenPure();
  const { config: uiConfig, openCustomizer } = useUiConfig();
  const [lyricVisibility, setLyricVisibility] = useLyricVisibility();
  const [showRomaSetting, setShowRomaSetting] = useShowRoma();

  const [editingBio, setEditingBio] = useState(false);
  const [nameDraft, setNameDraft] = useState(profile.nickname);
  const [bioDraft, setBioDraft] = useState(profile.bio);
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [radioStatus, setRadioStatus] = useState<string | null>(null);
  const [editingCapsuleId, setEditingCapsuleId] = useState<string | null>(null);
  const [capsuleNoteDraft, setCapsuleNoteDraft] = useState('');
  const [poolCount, setPoolCount] = useState(0);
  const [localCount, setLocalCount] = useState(0);
  const [editOpen, setEditOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('theme');
  const [peeking, setPeeking] = useState(false);
  const sheetDrag = useRef<{ y: number; active: boolean } | null>(null);
  const [sheetDragY, setSheetDragY] = useState(0);
  const smartCount = (() => {
    try {
      const raw = localStorage.getItem('afterglow.smartPlaylists.v1');
      const parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed)) return parsed.length;
      if (parsed && Array.isArray(parsed.playlists)) return parsed.playlists.length;
      if (parsed && Array.isArray(parsed.items)) return parsed.items.length;
    } catch {
      /* ignore */
    }
    return 5;
  })();

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const bgInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setNameDraft(profile.nickname);
    setBioDraft(profile.bio);
  }, [profile.nickname, profile.bio]);

  useEffect(() => {
    void localTracks()
      .then((res) => {
        const localCount = res.tracks?.length ?? 0;
        setLocalCount(localCount);
        const recentCount = readRecent().length;
        const likedCount = readLikedTracks().length;
        setPoolCount(localCount + recentCount + likedCount);
      })
      .catch(() => {
        setPoolCount(readRecent().length + readLikedTracks().length);
      });
  }, [library.playlists]);

  const activePreset = useMemo(
    () => THEME_PRESETS.find((p) => p.id === theme.presetId) ?? THEME_PRESETS[0],
    [theme.presetId],
  );
  const activeAvatarPreset = useMemo(
    () => PRESET_AVATARS.find((a) => a.id === profile.avatarPreset) ?? PRESET_AVATARS[0],
    [profile.avatarPreset],
  );

  const listenMinutes = Math.max(0, Math.round(profile.totalSeconds / 60));

  async function onAvatarFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file, 320, 0.86);
      updateProfile({ avatarImage: dataUrl });
      setAvatarPickerOpen(false);
    } catch {
      /* ignore invalid image */
    }
  }

  async function onBgFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file, 1600, 0.78);
      updateTheme({ bgImage: dataUrl });
    } catch {
      /* ignore */
    }
  }

  function saveIdentity() {
    updateProfile({
      nickname: nameDraft.trim() || 'Afterglow Listener',
      bio: bioDraft.trim() || '听你想听的歌',
    });
    setEditingBio(false);
  }

  function toggleTag(tag: string) {
    const exists = profile.tags.includes(tag);
    const next = exists ? profile.tags.filter((t) => t !== tag) : [...profile.tags, tag].slice(0, 6);
    updateProfile({ tags: next });
  }

  async function launchMoodRadio(radio: MoodRadioDef) {
    setRadioStatus(`正在调频「${radio.title}」…`);
    try {
      // Transform the live Afterglow Acoustic Lab & Procedural Ambience soundstage immediately
      updateDspSettings({ reverbMode: radio.reverb, reverbWet: radio.wet });
      stopAllAmbience();
      await Promise.all(
        (Object.entries(radio.ambience) as [AmbienceId, number][]).map(([id, lvl]) =>
          setAmbienceLevel(id, lvl),
        ),
      );

      const map = new Map<string, QueueItem>();
      const addItem = (item: QueueItem) => {
        if (!map.has(item.key)) map.set(item.key, item);
      };

      const liked = readLikedTracks().map(toQueue);
      const recent = readRecent().map(toQueue);
      liked.forEach(addItem);
      recent.forEach(addItem);

      const loc = await localTracks().catch(() => ({ tracks: [] }));
      for (const t of loc.tracks ?? []) {
        addItem({
          key: `local:${t.id}`,
          title: t.title,
          artist: t.artist,
          album: t.album,
          durationMs: t.durationMs,
          source: 'local',
          sourceName: '本地音乐',
          sourceTrackId: t.id,
        });
      }

      for (const pl of library.playlists.slice(0, 4)) {
        const detail = await getPlaylist(pl.id).catch(() => null);
        if (!detail) continue;
        for (const t of detail.playlist.tracks) {
          addItem({
            key: `${t.source}:${t.sourceTrackId}`,
            title: t.title,
            artist: t.artist,
            album: t.album,
            durationMs: t.durationMs,
            source: t.source,
            sourceName: t.source,
            sourceTrackId: t.sourceTrackId,
          });
        }
      }

      const pool = Array.from(map.values());
      if (pool.length === 0) {
        if (radio.emptyMode === 'showcase') {
          player.playShowcase();
        }
        setRadioStatus(radio.emptyToast);
        return;
      }

      let selected: QueueItem[];
      if (radio.id === 'late-night') {
        selected = shuffle(pool).sort((a, b) => (b.durationMs || 0) - (a.durationMs || 0));
      } else if (radio.id === 'after-rain') {
        const recentKeys = new Set(recent.slice(0, 5).map((r) => r.key));
        const gems = pool.filter((p) => !recentKeys.has(p.key));
        selected = shuffle(gems.length > 0 ? gems : pool);
      } else {
        selected = shuffle(pool);
      }

      player.playQueue(selected, 0);
      setRadioStatus(`已开启「${radio.title}」声场 · 共 ${selected.length} 首`);
      window.setTimeout(() => setRadioStatus(null), 3200);
    } catch {
      setRadioStatus('调频失败，请稍后重试');
    }
  }

  const likedList = readLikedTracks();
  const recentList = readRecent();

  const go = (kind: ProfileNavKind) => {
    if (onNavigate) onNavigate(kind);
    else if (kind === 'local') onImportLocal?.();
    else if (kind === 'sources') onAddSource?.();
  };

  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      setSettingsTab(detail === 'playback' || detail === 'layout' || detail === 'sources' ? detail : 'theme');
      setSettingsOpen(true);
    };
    window.addEventListener('afterglow:open-settings', onOpen);
    return () => window.removeEventListener('afterglow:open-settings', onOpen);
  }, []);

  const openSettings = (tab: SettingsTab) => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  };

  const avatarNode = profile.avatarImage ? (
    <img src={profile.avatarImage} alt="" className="pf-avatar-img" />
  ) : (
    <span
      className="pf-avatar-orb"
      style={{
        background: `radial-gradient(circle at 32% 28%, ${activeAvatarPreset.colors[0]}, ${activeAvatarPreset.colors[1]} 58%, ${activeAvatarPreset.colors[2]} 100%)`,
      }}
    >
      <span className="pf-avatar-ring" />
    </span>
  );

  const quick: { kind: ProfileNavKind; label: string; count: number; icon: ReactNode }[] = [
    {
      kind: 'liked',
      label: '我喜欢',
      count: likedList.length,
      icon: (
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 19s-6-3.6-6-8a3.2 3.2 0 0 1 6-1.4A3.2 3.2 0 0 1 18 11c0 4.4-6 8-6 8z" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
      ),
    },
    {
      kind: 'recent',
      label: '最近播放',
      count: recentList.length,
      icon: (
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M12 8v4l2.5 1.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
      ),
    },
    {
      kind: 'local',
      label: '本地音乐',
      count: localCount,
      icon: (
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 8h6l2 2h8v8H4V8z" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
      ),
    },
    {
      kind: 'smart',
      label: '动态歌单',
      count: smartCount,
      icon: (
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /><path d="M18 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" fill="currentColor" /></svg>
      ),
    },
  ];

  return (
    <section className={compact ? 'ag-profile ag-profile-compact pfc' : 'ag-profile pfc'} aria-label="我的">
      {/* ── 简洁个人中心头部 ── */}
      <header className="pfc-head">
        <button type="button" className="pfc-avatar" onClick={() => setEditOpen(true)} aria-label="编辑资料" title="编辑资料">
          {avatarNode}
        </button>
        <div className="pfc-id">
          <div className="pfc-name-row">
            <h1>{profile.nickname}</h1>
            <button type="button" className="pfc-edit" onClick={() => setEditOpen(true)} aria-label="编辑资料" title="编辑资料">
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></svg>
            </button>
          </div>
          <p className="pfc-bio">{profile.bio}</p>
        </div>
        <button type="button" className="pfc-gear" onClick={() => openSettings('theme')} aria-label="设置" title="设置">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="1.7" />
            <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
        </button>
      </header>

      {!(compact && profile.tracksPlayed === 0 && listenMinutes === 0 && likedList.length === 0 && capsules.length === 0) && (
      <div className="pfc-stats ag-tabular">
        <div><strong>{profile.tracksPlayed}</strong><span>已听曲目</span></div>
        <div><strong>{listenMinutes}</strong><span>聆听分钟</span></div>
        <div><strong>{likedList.length}</strong><span>喜欢</span></div>
        <div><strong>{capsules.length}</strong><span>歌词胶囊</span></div>
      </div>
      )}

      {/* ── 快捷入口 ── */}
      <nav className="pfc-quick" aria-label="音乐快捷入口">
        {quick.map((q) => (
          <button key={q.kind} type="button" className="pfc-quick-item" onClick={() => go(q.kind)}>
            <i aria-hidden="true">{q.icon}</i>
            <span>{q.label}</span>
            {!compact && <em className="ag-tabular">{q.count}</em>}
          </button>
        ))}
      </nav>

      {/* ── 我的歌单 ── */}
      <section className="pfc-block">
        <div className="pfc-block-head">
          <h2>我的歌单</h2>
          <span className="pfc-block-actions">
            {!(compact && library.playlists.length === 0) && (
              <button type="button" className="pfc-link" onClick={() => go('playlists')}>全部 {library.playlists.length} ›</button>
            )}
            {compact && (
              <button type="button" className="pfc-new-pl" onClick={() => go('playlists')} aria-label="新建歌单" title="新建歌单"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg></button>
            )}
          </span>
        </div>
        {library.playlists.length === 0 ? (
          <button type="button" className="pfc-empty" onClick={() => go('playlists')}>还没有歌单，去新建一个 ›</button>
        ) : (
          <ul className="pfc-playlists">
            {library.playlists.slice(0, 6).map((pl) => (
              <li key={pl.id}>
                <button type="button" onClick={() => go('playlists')}>
                  <i className="pfc-pl-art" aria-hidden="true">♫</i>
                  <span>
                    <strong>{pl.name}</strong>
                    <small className="ag-tabular">{typeof pl.trackCount === 'number' ? `${pl.trackCount} 首` : '歌单'}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ── 最近在听 ── */}
      {recentList.length > 0 && (
        <section className="pfc-block">
          <div className="pfc-block-head">
            <h2>最近在听</h2>
            <button type="button" className="pfc-link" onClick={() => go('recent')}>更多 ›</button>
          </div>
          <ul className="pfc-recent">
            {recentList.slice(0, 5).map((t, idx) => {
              const q = toQueue(t);
              return (
                <li key={`${q.key}-${idx}`}>
                  <button type="button" onClick={() => player.playQueue(recentList.slice(0, 30).map(toQueue), idx)}>
                    <span className="pfc-recent-idx ag-tabular">{idx + 1}</span>
                    <span className="pfc-recent-meta">
                      <strong>{q.title}</strong>
                      <small>{q.artist}</small>
                    </span>
                    <i aria-hidden="true">▶</i>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* ── 歌词胶囊（仅在有内容时展示） ── */}
      {capsules.length > 0 && (
        <section className="pfc-block">
          <div className="pfc-block-head">
            <h2>歌词胶囊</h2>
            <span className="pfc-link ag-tabular">{capsules.length}</span>
          </div>
          <div className="pf-capsule-wall pfc-capsules">
            {capsules.slice(0, 4).map((cap) => (
              <article key={cap.id} className="pf-capsule-card">
                <blockquote>“{cap.text}”</blockquote>
                {cap.note && <p className="pf-capsule-note">✎ {cap.note}</p>}
                <footer className="pf-capsule-foot">
                  <span>{cap.trackTitle} · {cap.trackArtist}</span>
                  <div className="pf-capsule-ops">
                    <time className="ag-tabular">{formatDate(cap.createdAt)}</time>
                    <button type="button" className="danger" onClick={() => deleteCapsule(cap.id)}>删除</button>
                  </div>
                </footer>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* ── 编辑资料弹层 ── */}
      {editOpen &&  createPortal((
        <div className="pfc-sheet-backdrop" onClick={() => setEditOpen(false)}>
          <div className="pfc-sheet pfc-edit-sheet" role="dialog" aria-modal="true" aria-label="编辑资料" onClick={(e) => e.stopPropagation()}>
            <div className="pfc-sheet-head">
              <strong>编辑资料</strong>
              <button type="button" className="pfc-close" onClick={() => setEditOpen(false)} aria-label="关闭">✕</button>
            </div>
            <div className="pfc-edit-avatar">
              <span className="pfc-avatar is-static">{avatarNode}</span>
              <div className="pf-avatar-pop-row">
                {PRESET_AVATARS.map((av) => (
                  <button
                    key={av.id}
                    type="button"
                    className={!profile.avatarImage && profile.avatarPreset === av.id ? 'pf-av-swatch on' : 'pf-av-swatch'}
                    title={av.label}
                    aria-label={av.label}
                    onClick={() => updateProfile({ avatarPreset: av.id, avatarImage: null })}
                    style={{ background: `radial-gradient(circle at 30% 30%, ${av.colors[0]}, ${av.colors[1]} 60%, ${av.colors[2]})` }}
                  />
                ))}
              </div>
              <button type="button" className="pf-mini-btn" onClick={() => avatarInputRef.current?.click()}>上传头像</button>
              <input ref={avatarInputRef} type="file" accept="image/*" hidden onChange={onAvatarFile} />
            </div>
            <label className="pfc-field">
              <span>昵称</span>
              <input value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} maxLength={32} placeholder="输入你的昵称" className="pf-name-input" />
            </label>
            <label className="pfc-field">
              <span>签名</span>
              <input value={bioDraft} onChange={(e) => setBioDraft(e.target.value)} maxLength={80} placeholder="写一句听歌心情签名…" className="pf-bio-input" />
            </label>
            <div className="pfc-field">
              <span>音乐偏好（最多 6 个）</span>
              <div className="pf-tags" role="group" aria-label="音乐偏好标签">
                {MOOD_TAGS.map((tag) => {
                  const on = profile.tags.includes(tag);
                  return (
                    <button key={tag} type="button" className={on ? 'pf-tag on' : 'pf-tag'} aria-pressed={on} onClick={() => toggleTag(tag)}>
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="pf-edit-actions">
              <button
                type="button"
                className="pf-btn-primary"
                onClick={() => {
                  saveIdentity();
                  setEditOpen(false);
                }}
              >
                保存
              </button>
              <button type="button" className="pf-btn-ghost" onClick={() => setEditOpen(false)}>取消</button>
            </div>
          </div>
        </div>
      ), document.body)}

      {/* ── 设置（⚙） ── */}
      {settingsOpen &&  createPortal((
        <div
          className={`pfc-sheet-backdrop${settingsTab === 'theme' ? ' is-theme-peek' : ''}${peeking ? ' is-peeking' : ''}`}
          onClick={() => setSettingsOpen(false)}
        >
          <div
            className={`pfc-sheet pfc-settings${peeking ? ' is-peeking' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-label="设置"
            onClick={(e) => e.stopPropagation()}
            style={sheetDragY > 0 ? { transform: `translate3d(0, ${sheetDragY}px, 0)`, transition: 'none' } : undefined}
          >
            <div
              className="pfc-sheet-grabber"
              aria-hidden="true"
              onPointerDown={(e) => {
                sheetDrag.current = { y: e.clientY, active: true };
                try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
              }}
              onPointerMove={(e) => {
                if (!sheetDrag.current?.active) return;
                setSheetDragY(Math.max(0, e.clientY - sheetDrag.current.y));
              }}
              onPointerUp={(e) => {
                if (!sheetDrag.current?.active) return;
                const dy = e.clientY - sheetDrag.current.y;
                sheetDrag.current = null;
                setSheetDragY(0);
                if (dy > 90) setSettingsOpen(false);
              }}
              onPointerCancel={() => {
                sheetDrag.current = null;
                setSheetDragY(0);
              }}
            >
              <i />
            </div>
            <div className="pfc-sheet-head">
              <strong>设置</strong>
              <div className="pfc-sheet-head-actions">
                {settingsTab === 'theme' && (
                  <button
                    type="button"
                    className={peeking ? 'pfc-peek on' : 'pfc-peek'}
                    aria-pressed={peeking}
                    title="按住查看真实界面的配色效果"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setPeeking(true);
                    }}
                    onPointerUp={() => setPeeking(false)}
                    onPointerLeave={() => setPeeking(false)}
                    onPointerCancel={() => setPeeking(false)}
                    onKeyDown={(e) => {
                      if (e.key === ' ' || e.key === 'Enter') setPeeking(true);
                    }}
                    onKeyUp={() => setPeeking(false)}
                    onContextMenu={(e) => e.preventDefault()}
                  >
                    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" fill="none" stroke="currentColor" strokeWidth="1.6" /><circle cx="12" cy="12" r="2.6" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
                    按住预览
                  </button>
                )}
                <button type="button" className="pfc-close" onClick={() => setSettingsOpen(false)} aria-label="关闭设置">✕</button>
              </div>
            </div>
            <div className="pfc-tabs" role="tablist" aria-label="设置分类">
              {(
                [
                  ['theme', '主题与配色'],
                  ['layout', '界面与房间'],
                  ['sources', '音源接入'],
                  ['playback', '播放与音频'],
                ] as [SettingsTab, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={settingsTab === id}
                  className={settingsTab === id ? 'pfc-tab on' : 'pfc-tab'}
                  onClick={() => setSettingsTab(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="pfc-sheet-body">
              {settingsTab === 'theme' && (
                <div className="pfc-pane">
                  <div className="pfc-pane-title">
                    <strong>整套主题</strong>
                    <small>一键切换，背景、卡片、导航栏、播放栏与文字全部跟随</small>
                  </div>
                  <div className="pf-theme-grid pfc-theme-grid">
                    {THEME_PRESETS.map((preset) => {
                      const on = theme.presetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          className={on ? 'pf-theme-card on' : 'pf-theme-card'}
                          aria-pressed={on}
                          onClick={() => setThemePreset(preset.id)}
                        >
                          <span
                            className="pf-theme-swatch is-chip"
                            style={{ background: preset.swatch[0] }}
                          >
                            <i style={{ background: preset.swatch[1] }} />
                            <i style={{ background: preset.swatch[2] }} />
                          </span>
                          <span className="pf-theme-meta">
                            <strong>{preset.name}</strong>
                            {on && (
                              <span className="pf-theme-check" aria-hidden="true">
                                <svg viewBox="0 0 24 24" width="14" height="14"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <CoverAlchemyCard compact />

                  <ZoneColorPanel compact />

                  <div className="pf-control-card pfc-card">
                    <div className="pf-control-row pf-bg-row">
                      <div>
                        <strong>自定义画布背景图</strong>
                        <small>上传摄影或壁纸作为背景</small>
                      </div>
                      <div className="pf-bg-tools">
                        <input ref={bgInputRef} type="file" accept="image/*" hidden onChange={onBgFile} />
                        <button type="button" className="pf-mini-btn primary" onClick={() => bgInputRef.current?.click()}>
                          {theme.bgImage ? '更换背景图' : '上传背景图'}
                        </button>
                        {theme.bgImage && (
                          <button type="button" className="pf-mini-btn" onClick={() => updateTheme({ bgImage: null })}>清除</button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="pf-control-card pf-sliders-card pfc-card">
                    <label className="pf-slider-row">
                      <span className="pf-slider-head"><strong>背景模糊度</strong><em className="ag-tabular">{theme.bgBlur} px</em></span>
                      <input type="range" min={0} max={40} step={1} value={theme.bgBlur} onChange={(e) => updateTheme({ bgBlur: Number(e.target.value) })} />
                    </label>
                    <label className="pf-slider-row">
                      <span className="pf-slider-head"><strong>辉光强度</strong><em className="ag-tabular">{theme.glowIntensity}%</em></span>
                      <input type="range" min={0} max={100} step={2} value={theme.glowIntensity} onChange={(e) => updateTheme({ glowIntensity: Number(e.target.value) })} />
                    </label>
                    <label className="pf-slider-row">
                      <span className="pf-slider-head"><strong>胶片颗粒</strong><em className="ag-tabular">{theme.grainOpacity}%</em></span>
                      <input type="range" min={0} max={6} step={0.5} value={theme.grainOpacity} onChange={(e) => updateTheme({ grainOpacity: Number(e.target.value) })} />
                    </label>
                  </div>
                </div>
              )}

              {settingsTab === 'layout' && (
                <div className="pfc-pane">
                  <button
                    type="button"
                    className="pfc-menu-row"
                    onClick={() => {
                      setSettingsOpen(false);
                      openCustomizer();
                    }}
                  >
                    <span>
                      <strong>界面自定义</strong>
                      <small>布局、导航栏、播放栏样式、字体、首页模块与私人房间</small>
                    </span>
                    <em>›</em>
                  </button>
                  <button type="button" className="pfc-menu-row" onClick={() => openPure()}>
                    <span>
                      <strong>进入纯享模式</strong>
                      <small>沉浸式歌词舞台</small>
                    </span>
                    <em>›</em>
                  </button>
                </div>
              )}

              {settingsTab === 'sources' && (
                <div className="pfc-pane">
                  <div className="pfc-pane-title">
                    <strong>平台账号与歌单接入</strong>
                    <small>接入你自己部署的网易云 / 酷狗接口，同步个人歌单；数据只经过你的自建接口</small>
                  </div>
                  <PlatformSyncCard compact />
                  {onAddSource && (
                    <button
                      type="button"
                      className="pfc-menu-row"
                      onClick={() => {
                        setSettingsOpen(false);
                        if (onNavigate) onNavigate('sources');
                        else onAddSource();
                      }}
                    >
                      <span>
                        <strong>管理音源</strong>
                        <small>查看、添加或编辑自定义音源</small>
                      </span>
                      <em>›</em>
                    </button>
                  )}
                </div>
              )}

              {settingsTab === 'playback' && (
                <div className="pfc-pane">
                  <div className="pf-pure-prefs pfc-card">
                    <div className="pf-pref-group">
                      <span className="pf-pref-label">纯享默认舞台形态</span>
                      <div className="pf-chip-row">
                        {STAGE_MODE_OPTIONS.map((opt) => (
                          <button key={opt.id} type="button" className={purePrefs.stageMode === opt.id ? 'pf-chip on' : 'pf-chip'} onClick={() => updatePurePrefs({ stageMode: opt.id })}>{opt.label}</button>
                        ))}
                      </div>
                    </div>
                    <div className="pf-pref-group">
                      <span className="pf-pref-label">歌词路径显示</span>
                      <div className="pf-chip-row">
                        {LYRIC_PATH_OPTIONS.map((opt) => (
                          <button key={opt.id} type="button" className={purePrefs.lyricPath === opt.id ? 'pf-chip on' : 'pf-chip'} onClick={() => updatePurePrefs({ lyricPath: opt.id })}>{opt.label}</button>
                        ))}
                      </div>
                    </div>
                    <div className="pf-pref-group">
                      <span className="pf-pref-label">动感旋律可视化</span>
                      <div className="pf-chip-row">
                        {VISUALIZER_OPTIONS.map((opt) => (
                          <button key={opt.id} type="button" className={purePrefs.visualizer === opt.id ? 'pf-chip on' : 'pf-chip'} onClick={() => updatePurePrefs({ visualizer: opt.id })}>{opt.label}</button>
                        ))}
                      </div>
                    </div>
                    <div className="pf-pref-group">
                      <span className="pf-pref-label">歌词艺术字体</span>
                      <div className="pf-font-grid">
                        {LYRIC_FONT_OPTIONS.map((opt) => (
                          <button key={opt.id} type="button" className={purePrefs.lyricFont === opt.id ? 'pf-font-tile on' : 'pf-font-tile'} onClick={() => updatePurePrefs({ lyricFont: opt.id })}>
                            <span className={`pf-font-demo lyric-font-${opt.id}`}>{opt.preview}</span>
                            <small>{opt.label}</small>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="pfc-menu-row is-static">
                    <span>
                      <strong>网上补封面</strong>
                      <small>没有内嵌封面时，按歌名自动补一张封面图</small>
                    </span>
                    <CoverSetting />
                  </div>
                  <div className="pf-pure-prefs pfc-card pfc-lyric-sub">
                    <div className="pfc-sub-row">
                      <span>
                        <strong>歌词翻译</strong>
                        <small>默认关闭，开启后在歌词下方显示翻译</small>
                      </span>
                      <button type="button" role="switch" aria-checked={lyricVisibility.translation} aria-label="歌词翻译" data-translation-toggle="settings" className={lyricVisibility.translation ? 'gold-switch on' : 'gold-switch'} onClick={() => setLyricVisibility('translation', !lyricVisibility.translation)} />
                    </div>
                    <div className="pfc-sub-row">
                      <span>
                        <strong>歌词音译</strong>
                        <small>默认关闭，开启后显示罗马音 / 音译注音</small>
                      </span>
                      <button type="button" role="switch" aria-checked={showRomaSetting} aria-label="歌词音译" data-roma-toggle="settings" className={showRomaSetting ? 'gold-switch on' : 'gold-switch'} onClick={() => setShowRomaSetting(!showRomaSetting)} />
                    </div>
                  </div>
                  <SoundStagePanel compact />
                  <LyricLayoutPicker />
                  <p className="pfc-hint">歌词音译、均衡器 EQ 与音效在播放栏的「音效」面板里开关。</p>
                </div>
              )}
            </div>
          </div>
        </div>
      ), document.body)}
    </section>
  );
}
