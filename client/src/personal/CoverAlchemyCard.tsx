import { useCallback, useEffect, useRef, useState } from 'react';
import { usePlayer } from '../player';
import { usePersonal } from './themeStore';
import { applyUiConfigToDocument, useUiConfig } from './uiConfigStore';
import { DEFAULT_ALBUM_PALETTE, setAlbumThemeOverlay, ZONE_KEYS } from './colorEngine';
import {
  ALCHEMY_PERSONALITIES,
  albumPaletteForTrack,
  mapSwatchesToZones,
  swatchesForTrack,
  transitionZones,
  type AlchemyPersonality,
  type AlchemyZones,
  type CoverSwatches,
} from './coverAlchemy';
import './cover-alchemy.css';

/** 把炼金皮肤写入 8 区域配置（同时清掉旧的自定义主色，避免主色被覆盖） */
export function useApplyAlchemySkin() {
  const { updateConfig } = useUiConfig();
  const { theme, updateTheme } = usePersonal();
  const customAccent = theme.customAccent;
  return useCallback(
    (zones: Partial<AlchemyZones>) => {
      updateConfig(zones);
      if (customAccent) updateTheme({ customAccent: null });
    },
    [updateConfig, customAccent, updateTheme],
  );
}

export function CoverAlchemyCard({ compact = false }: { compact?: boolean }) {
  const player = usePlayer();
  const { config, updateConfig } = useUiConfig();
  const applySkin = useApplyAlchemySkin();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string>('');
  const [preview, setPreview] = useState<AlchemyZones | null>(null);
  const { theme, updateTheme } = usePersonal();
  const [canRestore, setCanRestore] = useState(() => {
    try { return Boolean(localStorage.getItem(BEFORE_EXTRACT_KEY)); } catch { return false; }
  });
  const lastSw = useRef<CoverSwatches | null>(null);

  const item = player.item;
  const personality = config.alchemyPersonality;

  const rememberBefore = () => {
    try {
      if (!localStorage.getItem(BEFORE_EXTRACT_KEY)) {
        const zones: Record<string, string> = {};
        for (const k of ZONE_KEYS) zones[k] = (config as unknown as Record<string, string>)[k] ?? '';
        localStorage.setItem(BEFORE_EXTRACT_KEY, JSON.stringify({ zones, customAccent: theme.customAccent }));
      }
      setCanRestore(true);
    } catch {
      /* ignore */
    }
  };

  const restoreBefore = () => {
    try {
      const raw = localStorage.getItem(BEFORE_EXTRACT_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { zones?: Record<string, string>; customAccent?: string | null };
      if (saved.zones) updateConfig(saved.zones);
      updateTheme({ customAccent: saved.customAccent ?? null });
      localStorage.removeItem(BEFORE_EXTRACT_KEY);
      setCanRestore(false);
      setPreview(null);
      setStatus('已恢复提取配色之前的手动配色');
    } catch {
      /* ignore */
    }
  };

  const extract = useCallback(
    async (p: AlchemyPersonality, animate: boolean) => {
      setBusy(true);
      try {
        rememberBefore();
        const sw = await swatchesForTrack(
          item ? { source: item.source, trackId: item.sourceTrackId, title: item.title, artist: item.artist } : null,
        );
        lastSw.current = sw;
        const zones = mapSwatchesToZones(sw, p);
        setPreview(zones);
        if (animate) transitionZones(zones, applySkin, 500);
        else applySkin(zones);
        const label = ALCHEMY_PERSONALITIES.find((x) => x.id === p)?.label ?? '';
        setStatus(
          item
            ? `已从「${item.title}」封面${sw.source === 'hash' ? '（无封面，按歌名生成）' : ''}生成「${label}」整套配色`
            : `当前没有播放曲目，已按 Afterglow 默认封面生成「${label}」配色`,
        );
      } finally {
        setBusy(false);
      }
    },
    [item, applySkin],
  );

  const pickPersonality = (p: AlchemyPersonality) => {
    updateConfig({ alchemyPersonality: p });
    if (lastSw.current) {
      const zones = mapSwatchesToZones(lastSw.current, p);
      setPreview(zones);
      transitionZones(zones, applySkin, 500);
    }
  };

  return (
    <div className={compact ? 'ca-card is-compact' : 'ca-card'} data-cover-alchemy="true">
      <div className="ca-auto-row" style={{ marginTop: 0, paddingTop: 0, borderTop: 'none', marginBottom: 12 }}>
        <span>
          <strong>随专辑封面变色</strong>
          <small>切歌时整机强调色、播放条与纯享极光随唱片自动换装；关闭即恢复手动配色</small>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={config.coverAutoColor}
          aria-label="随专辑封面变色"
          data-album-sync-toggle="settings"
          className={config.coverAutoColor ? 'ca-switch on' : 'ca-switch'}
          onClick={() => {
            const next = !config.coverAutoColor;
            updateConfig({ coverAutoColor: next });
            setStatus(next ? '已开启随专辑封面自动变色' : '已锁定手动主题与自定义配色');
          }}
        >
          <i />
        </button>
      </div>

      <IslandSettingRow />
      <VinylSettingRow />

      <div className="ca-head">
        <div>
          <strong>从封面提取配色</strong>
          <small>用当前歌曲的封面生成整套颜色，会覆盖你手动设置的整体颜色和各区域颜色</small>
        </div>
        {preview && (
          <span className="ca-preview" aria-hidden="true">
            {[preview.canvasBg, preview.cardBg, preview.accentColor, preview.aura2Color, preview.lyricColor].map((c, i) => (
              <span key={i} style={{ background: c }} />
            ))}
          </span>
        )}
      </div>
      <div className="ca-pills" role="radiogroup" aria-label="调色人格">
        {ALCHEMY_PERSONALITIES.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={personality === p.id}
            className={personality === p.id ? 'ca-pill on' : 'ca-pill'}
            title={p.desc}
            data-personality={p.id}
            onClick={() => pickPersonality(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>
      <p className="ca-desc">{ALCHEMY_PERSONALITIES.find((p) => p.id === personality)?.desc}</p>
      <button type="button" className="ca-extract" disabled={busy} onClick={() => void extract(personality, true)}>
        {busy ? '正在提取…' : '从当前封面提取整套配色'}
      </button>
      {canRestore && (
        <button type="button" className="ca-restore" onClick={restoreBefore}>
          恢复提取前的配色
        </button>
      )}
      {status && <p className="ca-status" role="status">{status}</p>}
    </div>
  );
}

/**
 * 全局挂载（BIB-36 · 一曲一境）：
 * 开启「随专辑封面变色」后，不覆盖用户的手动区域配置，而是实时提取当前曲目封面色板
 * 作为非破坏性动态层写入 :root，驱动整机强调色、微光氛围、播放条与纯享极光平滑过渡。
 * 关闭后立即清掉动态层，秒切回用户自己的手动主题与区域自定义配色。
 */
export function CoverAlchemySync() {
  const player = usePlayer();
  const { config } = useUiConfig();
  const item = player.item;
  const key = item ? `${item.source}:${item.sourceTrackId}:${item.title}:${item.artist}` : 'idle';
  const auto = config.coverAutoColor;
  const configRef = useRef(config);
  configRef.current = config;

  useEffect(() => {
    if (!auto) {
      setAlbumThemeOverlay(null);
      applyUiConfigToDocument(configRef.current);
      return;
    }

    let stop = false;
    if (!item) {
      setAlbumThemeOverlay(DEFAULT_ALBUM_PALETTE);
      applyUiConfigToDocument(configRef.current);
      return;
    }

    void albumPaletteForTrack({
      source: item.source,
      trackId: item.sourceTrackId,
      title: item.title,
      artist: item.artist,
    }).then((palette) => {
      if (stop) return;
      setAlbumThemeOverlay(palette);
      applyUiConfigToDocument(configRef.current);
    });

    return () => {
      stop = true;
    };
  }, [auto, key, item]);

  return null;
}

const ISLAND_PREF_KEY = 'afterglow.island.enabled';

/** BIB-38 · 设置里的「后台灵动岛」开关 + 体验预览入口 */
function IslandSettingRow() {
  const desktop = typeof window !== 'undefined' ? window.feimaoDesktop : undefined;
  const [on, setOn] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ISLAND_PREF_KEY) !== '0';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    if (!desktop?.getIsland) return;
    let alive = true;
    void desktop.getIsland().then((value) => {
      if (alive) setOn(Boolean(value));
    }).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [desktop]);

  const toggle = () => {
    const next = !on;
    setOn(next);
    try {
      localStorage.setItem(ISLAND_PREF_KEY, next ? '1' : '0');
    } catch {
      /* ignore */
    }
    const setter = desktop?.setIsland;
    if (setter) void setter(next).then((value) => setOn(Boolean(value))).catch(() => undefined);
  };

  return (
    <div className="ca-auto-row ca-island-row" data-island-setting="true">
      <span>
        <strong>后台灵动岛</strong>
        <small>切到后台播放时，在屏幕顶部浮现随专辑变色的黑曜石胶囊</small>
      </span>
      <span className="ca-island-actions">
        <a
          className="ca-island-preview"
          href="/island.html?preview=1"
          target="_blank"
          rel="noopener noreferrer"
        >
          体验预览
        </a>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="后台灵动岛"
          data-island-toggle="settings"
          className={on ? 'ca-switch on' : 'ca-switch'}
          onClick={toggle}
        >
          <i />
        </button>
      </span>
    </div>
  );
}

const BEFORE_EXTRACT_KEY = 'afterglow.colors.beforeCoverExtract';

/** BIB-50 · 黑胶旋转效果独立开关（与播放栏「旋转圆封面」同一设置，持久保存） */
function VinylSettingRow() {
  const { config, updateConfig } = useUiConfig();
  const on = config.spinCoverDisc;
  return (
    <div className="ca-auto-row ca-vinyl-row" data-vinyl-setting="true">
      <span>
        <strong>黑胶旋转效果</strong>
        <small>播放时，播放栏上的封面会像唱片一样旋转</small>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="黑胶旋转效果"
        className={on ? 'ca-switch on' : 'ca-switch'}
        onClick={() => updateConfig({ spinCoverDisc: !on })}
      >
        <i />
      </button>
    </div>
  );
}
