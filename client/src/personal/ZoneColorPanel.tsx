import { useMemo } from 'react';
import { usePersonal } from './themeStore';
import { useUiConfig } from './uiConfigStore';
import { THEME_PRESETS, resolvePalette, type ZoneKey } from './colorEngine';
import './zone-colors.css';

interface ZoneMeta {
  key: ZoneKey;
  label: string;
  desc: string;
  dots: string[];
}

const ZONES: readonly ZoneMeta[] = [
  { key: 'canvasBg', label: '全局背景', desc: '整个软件的底色', dots: ['#f6f7fb', '#e3f3f5', '#fdf2f6', '#0c1a30', '#1c0f33'] },
  { key: 'cardBg', label: '卡片 / 面板', desc: '内容卡片、设置面板、弹窗', dots: ['#ffffff', '#fff8fb', '#f7fcfd', '#132645', '#281648'] },
  { key: 'navBg', label: '导航栏', desc: '电脑顶部导航 · 手机底部标签栏', dots: ['#ffffff', '#f4fbfc', '#fff7fa', '#0f2039', '#22133d'] },
  { key: 'playbarBg', label: '底部播放栏', desc: '电脑播放栏 · 手机迷你播放条', dots: ['#ffffff', '#f6fcfd', '#fff8fb', '#142a4c', '#2b184d'] },
  { key: 'accentColor', label: '按钮 / 高亮主色', desc: '按钮、选中态、进度', dots: ['#f5a263', '#3b82f6', '#0d9488', '#e86f51', '#db2777'] },
  { key: 'aura2Color', label: '辅助光晕 / 波形', desc: '背景光晕与波形副色', dots: ['#e26274', '#8b5cf6', '#0891b2', '#f0a35e', '#f472b6'] },
  { key: 'textColor', label: '文字颜色', desc: '默认按背景自动选择清晰的文字色', dots: ['#1b1f2a', '#134e4a', '#4a2c2a', '#fff8f0', '#e0f2fe'] },
  { key: 'lyricColor', label: '歌词高亮色', desc: '默认跟随主色', dots: ['#ffd7ad', '#2563eb', '#0f766e', '#d6553a', '#be185d'] },
];

export function ZoneColorPanel({ compact = false }: { compact?: boolean }) {
  const { theme, updateTheme, setThemePreset } = usePersonal();
  const { config, updateConfig } = useUiConfig();

  const resolved = useMemo(() => resolvePalette(theme, config), [theme, config]);

  const effective = (key: ZoneKey): string => {
    switch (key) {
      case 'canvasBg':
        return resolved.canvasBg;
      case 'cardBg':
        return resolved.cardBg;
      case 'navBg':
        return resolved.navBg;
      case 'playbarBg':
        return resolved.playbarBg;
      case 'accentColor':
        return resolved.accent;
      case 'aura2Color':
        return resolved.aura2;
      case 'textColor':
        return resolved.text || (resolved.mode === 'light' ? '#1b1f2a' : '#fff8f0');
      case 'lyricColor':
        return resolved.lyric;
    }
  };

  const overridden = ZONES.some((z) => Boolean(config[z.key])) || Boolean(theme.customAccent);

  const setZone = (key: ZoneKey, value: string) => {
    updateConfig({ [key]: value } as Partial<Record<ZoneKey, string>>);
  };

  const resetAll = () => {
    updateConfig({
      canvasBg: '',
      cardBg: '',
      navBg: '',
      playbarBg: '',
      accentColor: '',
      aura2Color: '',
      textColor: '',
      lyricColor: '',
    });
    if (theme.customAccent) updateTheme({ customAccent: null });
  };

  return (
    <div className={compact ? 'zc-panel is-compact' : 'zc-panel'}>
      <div className="zc-head">
        <div>
          <strong>按区域自定义颜色</strong>
          <small>每一块都可以单独指定颜色；点「自动」恢复跟随当前主题</small>
        </div>
        <button type="button" className="zc-reset-all" onClick={resetAll} disabled={!overridden}>
          恢复当前主题配色
        </button>
      </div>

      {!compact && (
        <div className="zc-presets" role="group" aria-label="主题预设">
          {THEME_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={theme.presetId === p.id ? 'zc-preset on' : 'zc-preset'}
              onClick={() => setThemePreset(p.id)}
              title={`${p.name} · ${p.en}`}
            >
              <i style={{ background: `linear-gradient(135deg, ${p.bg} 0 50%, ${p.accent} 50% 100%)` }} />
              <span>{p.name}</span>
            </button>
          ))}
        </div>
      )}

      <ul className="zc-list">
        {ZONES.map((z) => {
          const manual = Boolean(config[z.key]) || (z.key === 'accentColor' && Boolean(theme.customAccent));
          const value = effective(z.key);
          return (
            <li key={z.key} className={manual ? 'zc-row is-manual' : 'zc-row'}>
              <label className="zc-swatch" style={{ background: value }} title={`选择${z.label}颜色`}>
                <input
                  type="color"
                  value={value}
                  aria-label={`${z.label}颜色`}
                  onChange={(e) => setZone(z.key, e.target.value)}
                />
              </label>
              <div className="zc-meta">
                <strong>{z.label}</strong>
                <small>
                  {manual ? value.toUpperCase() : '随主题自动'} · {z.desc}
                </small>
              </div>
              <div className="zc-dots">
                {z.dots.map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={manual && value.toLowerCase() === d ? 'zc-dot on' : 'zc-dot'}
                    style={{ background: d }}
                    aria-label={`${z.label} ${d}`}
                    onClick={() => setZone(z.key, d)}
                  />
                ))}
              </div>
              <button
                type="button"
                className="zc-auto"
                disabled={!manual}
                onClick={() => {
                  setZone(z.key, '');
                  if (z.key === 'accentColor' && theme.customAccent) updateTheme({ customAccent: null });
                }}
              >
                自动
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
