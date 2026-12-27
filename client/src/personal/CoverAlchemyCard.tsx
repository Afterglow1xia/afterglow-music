import { useCallback, useEffect, useRef, useState } from 'react';
import { usePlayer } from '../player';
import { usePersonal } from './themeStore';
import { useUiConfig } from './uiConfigStore';
import {
  ALCHEMY_PERSONALITIES,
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
  const lastSw = useRef<CoverSwatches | null>(null);

  const item = player.item;
  const personality = config.alchemyPersonality;

  const extract = useCallback(
    async (p: AlchemyPersonality, animate: boolean) => {
      setBusy(true);
      try {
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

  // 切换人格时，若已经炼过皮肤则立刻按新人格重算预览（不强制覆盖，除非已提取过）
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
      <div className="ca-head">
        <div>
          <strong>封面取色</strong>
          <small>从当前歌曲封面提取颜色，一键生成整套配色</small>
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
      <div className="ca-auto-row">
        <span>
          <strong>随曲自动变色</strong>
          <small>切歌时自动重新提取，并以 500ms 平滑溶变</small>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={config.coverAutoColor}
          aria-label="随曲自动变色"
          className={config.coverAutoColor ? 'ca-switch on' : 'ca-switch'}
          onClick={() => {
            const next = !config.coverAutoColor;
            updateConfig({ coverAutoColor: next });
            if (next) void extract(personality, true);
          }}
        >
          <i />
        </button>
      </div>
      {status && <p className="ca-status" role="status">{status}</p>}
    </div>
  );
}

/** 全局挂载：开启「随曲自动变色」后，曲目变化即重新炼色并平滑过渡 */
export function CoverAlchemySync() {
  const player = usePlayer();
  const { config } = useUiConfig();
  const applySkin = useApplyAlchemySkin();
  const item = player.item;
  const key = item ? `${item.source}:${item.sourceTrackId}:${item.title}` : '';
  const lastKey = useRef<string | null>(null);
  const personality = config.alchemyPersonality;
  const auto = config.coverAutoColor;
  const applyRef = useRef(applySkin);
  applyRef.current = applySkin;

  useEffect(() => {
    if (!auto) {
      lastKey.current = null;
      return;
    }
    const sig = `${key}|${personality}`;
    if (lastKey.current === sig) return;
    const first = lastKey.current === null;
    lastKey.current = sig;
    if (!item && first) return;
    let stop = false;
    void swatchesForTrack(
      item ? { source: item.source, trackId: item.sourceTrackId, title: item.title, artist: item.artist } : null,
    ).then((sw) => {
      if (stop) return;
      transitionZones(mapSwatchesToZones(sw, personality), (z) => applyRef.current(z), 500);
    });
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, key, personality]);

  return null;
}
