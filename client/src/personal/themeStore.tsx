import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import {
  THEME_PRESETS,
  THEME_PRESET_IDS,
  applyUnifiedPalette,
  broadcastPresetApplied,
  type ThemePreset,
  type ThemePresetId,
} from './colorEngine';

export { THEME_PRESETS, type ThemePreset, type ThemePresetId };
export type StageMode = 'vinyl' | 'cover' | 'halo';
export type LyricPathMode = 'center' | 'arc' | 'diagonal' | 'wave' | 'vertical';
export type LyricFontStyle = 'sans' | 'serif' | 'calligraphy' | 'cinema' | 'typewriter' | 'neon' | 'gilded';
export type VisualizerMode = 'ring' | 'stardust' | 'curtain' | 'off';

export const PRESET_AVATARS = [
  { id: 'eclipse', label: '日落渐变', colors: ['#f5a263', '#e26274', '#16111b'] as const },
  { id: 'midnight', label: '极夜星环', colors: ['#60a5fa', '#a5b4fc', '#0b1220'] as const },
  { id: 'dawn', label: '晨曦桃金', colors: ['#fbbf8c', '#f472b6', '#241626'] as const },
  { id: 'mist', label: '青雾琉璃', colors: ['#2dd4bf', '#bae6fd', '#0c191f'] as const },
  { id: 'violet', label: '暮紫棱镜', colors: ['#e879f9', '#fb7185', '#160c24'] as const },
] as const;

export const MOOD_TAGS = [
  '深夜器乐',
  '独立民谣',
  '氛围电子',
  '城市流行',
  '爵士蓝调',
  '后摇',
  '古典黑胶',
  '原声配乐',
] as const;

export const STAGE_MODE_OPTIONS: { id: StageMode; label: string }[] = [
  { id: 'vinyl', label: '黑胶唱片' },
  { id: 'cover', label: '液态封面' },
  { id: 'halo', label: '光环' },
];

export const LYRIC_PATH_OPTIONS: { id: LyricPathMode; label: string; desc: string }[] = [
  { id: 'center', label: '居中景深', desc: '经典电影浅景深' },
  { id: 'arc', label: '弧形环绕', desc: '沿唱片轨道微弧' },
  { id: 'diagonal', label: '斜角电影流', desc: '错落斜向杂志流' },
  { id: 'wave', label: '波浪律动', desc: '随节拍轻柔起伏' },
  { id: 'vertical', label: '竖排诗意', desc: '东方竖排杂志诗' },
];

export const LYRIC_FONT_OPTIONS: { id: LyricFontStyle; label: string; preview: string }[] = [
  { id: 'sans', label: '默认黑体', preview: '歌词预览' },
  { id: 'serif', label: '优雅衬线', preview: '歌词预览' },
  { id: 'calligraphy', label: '水墨书法', preview: '歌词预览' },
  { id: 'cinema', label: '电影黑体', preview: '歌词预览' },
  { id: 'typewriter', label: '复古打字机', preview: 'AFTERGLOW' },
  { id: 'neon', label: '霞光霓虹', preview: '歌词预览' },
  { id: 'gilded', label: '鎏金浮雕', preview: '歌词预览' },
];

export const VISUALIZER_OPTIONS: { id: VisualizerMode; label: string }[] = [
  { id: 'ring', label: '唱片声波环' },
  { id: 'stardust', label: '星尘' },
  { id: 'curtain', label: '柔和光幕' },
  { id: 'off', label: '关闭' },
];

export interface UserProfile {
  nickname: string;
  bio: string;
  avatarPreset: string;
  avatarImage: string | null;
  tags: string[];
  tracksPlayed: number;
  totalSeconds: number;
}

export interface ThemeSettings {
  presetId: ThemePresetId;
  customAccent: string | null;
  bgImage: string | null;
  bgBlur: number;
  glowIntensity: number;
  grainOpacity: number;
}

export interface PurePreferences {
  stageMode: StageMode;
  lyricPath: LyricPathMode;
  lyricFont: LyricFontStyle;
  visualizer: VisualizerMode;
  /** 用户是否主动选过歌词字体；未选过时旧默认「serif」迁移为无衬线 */
  lyricFontPicked?: boolean;
}

export interface LyricCapsule {
  id: string;
  text: string;
  translation?: string;
  trackTitle: string;
  trackArtist: string;
  trackKey?: string;
  time?: number;
  note: string;
  createdAt: number;
}

const PROFILE_KEY = 'afterglow:profile:v1';
const THEME_KEY = 'afterglow:theme:v1';
const PURE_KEY = 'afterglow:pure-prefs:v1';
const CAPSULE_KEY = 'feimao:lyric-capsules:v1';

const DEFAULT_PROFILE: UserProfile = {
  nickname: 'Afterglow Listener',
  bio: '听你想听的歌',
  avatarPreset: 'eclipse',
  avatarImage: null,
  tags: ['深夜器乐', '氛围电子', '古典黑胶'],
  tracksPlayed: 0,
  totalSeconds: 0,
};

const DEFAULT_THEME: ThemeSettings = {
  presetId: 'daylight',
  customAccent: null,
  bgImage: null,
  bgBlur: 14,
  glowIntensity: 72,
  grainOpacity: 3,
};

const DEFAULT_PURE: PurePreferences = {
  stageMode: 'vinyl',
  lyricPath: 'center',
  lyricFont: 'sans',
  visualizer: 'ring',
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return fallback;
    return { ...fallback, ...(parsed as Partial<T>) };
  } catch {
    return fallback;
  }
}

function readPurePrefs(): PurePreferences {
  const prefs = readJson<PurePreferences>(PURE_KEY, DEFAULT_PURE);
  // 旧版本默认歌词字体是衬线「serif」；只有用户主动选过才保留，否则改用干净的无衬线默认
  if (!prefs.lyricFontPicked && prefs.lyricFont === 'serif') return { ...prefs, lyricFont: 'sans' };
  if (!LYRIC_FONT_OPTIONS.some((o) => o.id === prefs.lyricFont)) return { ...prefs, lyricFont: 'sans' };
  return prefs;
}

function readCapsules(): LyricCapsule[] {
  try {
    const raw = localStorage.getItem(CAPSULE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((c): c is LyricCapsule => Boolean(c && typeof c === 'object' && typeof (c as LyricCapsule).text === 'string'));
  } catch {
    return [];
  }
}

export function applyThemeToDocument(theme: ThemeSettings): void {
  // 统一配色引擎：若界面配置已注册，则与按区域颜色一起解析；否则仅按主题预设解析
  applyUnifiedPalette(theme, readRegisteredZones());
  const root = document.documentElement;
  root.style.setProperty('--ag-glow-opacity', (Math.max(0, Math.min(100, theme.glowIntensity)) / 100).toFixed(2));
  root.style.setProperty('--ag-grain-opacity', (Math.max(0, Math.min(6, theme.grainOpacity)) / 100).toFixed(3));
  root.style.setProperty('--ag-bg-blur', `${Math.max(0, Math.min(40, theme.bgBlur))}px`);
}

let zoneReader: (() => Partial<import('./colorEngine').ZoneColors>) | null = null;
export function registerZoneReader(fn: (() => Partial<import('./colorEngine').ZoneColors>) | null): void {
  zoneReader = fn;
}
function readRegisteredZones(): Partial<import('./colorEngine').ZoneColors> {
  try {
    return zoneReader ? zoneReader() : {};
  } catch {
    return {};
  }
}

export async function resizeImageToDataUrl(file: File, maxDim: number, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('图片解析失败'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

interface PersonalState {
  profile: UserProfile;
  theme: ThemeSettings;
  purePrefs: PurePreferences;
  capsules: LyricCapsule[];
  updateProfile: (patch: Partial<UserProfile>) => void;
  recordTrackPlay: () => void;
  addListeningSeconds: (seconds: number) => void;
  updateTheme: (patch: Partial<ThemeSettings>) => void;
  setThemePreset: (id: ThemePresetId) => void;
  updatePurePrefs: (patch: Partial<PurePreferences>) => void;
  addCapsule: (item: Omit<LyricCapsule, 'id' | 'createdAt'>) => LyricCapsule;
  updateCapsuleNote: (id: string, note: string) => void;
  deleteCapsule: (id: string) => void;
}

const PersonalContext = createContext<PersonalState | null>(null);

export function PersonalProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<UserProfile>(() => readJson(PROFILE_KEY, DEFAULT_PROFILE));
  const [theme, setTheme] = useState<ThemeSettings>(() => {
    const t = readJson(THEME_KEY, DEFAULT_THEME);
    return THEME_PRESET_IDS.has(t.presetId) ? t : { ...t, presetId: 'daylight' };
  });
  const [purePrefs, setPurePrefs] = useState<PurePreferences>(() => readPurePrefs());
  const [capsules, setCapsules] = useState<LyricCapsule[]>(readCapsules);

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const updateProfile = useCallback((patch: Partial<UserProfile>) => {
    setProfile((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(PROFILE_KEY, JSON.stringify(next));
      } catch {
        /* ignore quota errors */
      }
      return next;
    });
  }, []);

  const recordTrackPlay = useCallback(() => {
    setProfile((prev) => {
      const next = { ...prev, tracksPlayed: prev.tracksPlayed + 1 };
      try {
        localStorage.setItem(PROFILE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const addListeningSeconds = useCallback((seconds: number) => {
    if (seconds <= 0) return;
    setProfile((prev) => {
      const next = { ...prev, totalSeconds: prev.totalSeconds + seconds };
      try {
        localStorage.setItem(PROFILE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const updateTheme = useCallback((patch: Partial<ThemeSettings>) => {
    setTheme((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(THEME_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const setThemePreset = useCallback((id: ThemePresetId) => {
    broadcastPresetApplied(id);
    setTheme((prev) => {
      const next = { ...prev, presetId: id, customAccent: null };
      try {
        localStorage.setItem(THEME_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const updatePurePrefs = useCallback((patch: Partial<PurePreferences>) => {
    setPurePrefs((prev) => {
      const next = { ...prev, ...patch, ...(patch.lyricFont ? { lyricFontPicked: true } : {}) };
      try {
        localStorage.setItem(PURE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const addCapsule = useCallback((item: Omit<LyricCapsule, 'id' | 'createdAt'>): LyricCapsule => {
    const created: LyricCapsule = {
      ...item,
      id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: Date.now(),
    };
    setCapsules((prev) => {
      const next = [created, ...prev].slice(0, 120);
      try {
        localStorage.setItem(CAPSULE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
    return created;
  }, []);

  const updateCapsuleNote = useCallback((id: string, note: string) => {
    setCapsules((prev) => {
      const next = prev.map((c) => (c.id === id ? { ...c, note } : c));
      try {
        localStorage.setItem(CAPSULE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const deleteCapsule = useCallback((id: string) => {
    setCapsules((prev) => {
      const next = prev.filter((c) => c.id !== id);
      try {
        localStorage.setItem(CAPSULE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  // Listen to global track play / listening tick events emitted by player
  useEffect(() => {
    const onPlay = () => recordTrackPlay();
    const onTick = (e: Event) => {
      const detail = (e as CustomEvent<number>).detail;
      if (typeof detail === 'number' && detail > 0) addListeningSeconds(detail);
    };
    window.addEventListener('afterglow-track-played', onPlay);
    window.addEventListener('afterglow-listen-tick', onTick);
    return () => {
      window.removeEventListener('afterglow-track-played', onPlay);
      window.removeEventListener('afterglow-listen-tick', onTick);
    };
  }, [recordTrackPlay, addListeningSeconds]);

  const value = useMemo<PersonalState>(
    () => ({
      profile,
      theme,
      purePrefs,
      capsules,
      updateProfile,
      recordTrackPlay,
      addListeningSeconds,
      updateTheme,
      setThemePreset,
      updatePurePrefs,
      addCapsule,
      updateCapsuleNote,
      deleteCapsule,
    }),
    [
      profile,
      theme,
      purePrefs,
      capsules,
      updateProfile,
      recordTrackPlay,
      addListeningSeconds,
      updateTheme,
      setThemePreset,
      updatePurePrefs,
      addCapsule,
      updateCapsuleNote,
      deleteCapsule,
    ],
  );

  return <PersonalContext.Provider value={value}>{children}</PersonalContext.Provider>;
}

export function usePersonal(): PersonalState {
  const ctx = useContext(PersonalContext);
  if (!ctx) throw new Error('PersonalProvider 缺失');
  return ctx;
}

export function PersonalBgLayer() {
  const { theme } = usePersonal();
  if (!theme.bgImage) return null;
  return (
    <div className="ag-custom-bg" aria-hidden="true">
      <div
        className="ag-custom-bg-img"
        style={{
          backgroundImage: `url(${theme.bgImage})`,
          filter: `blur(${theme.bgBlur}px) saturate(1.15)`,
        }}
      />
      <div className="ag-custom-bg-scrim" />
    </div>
  );
}
