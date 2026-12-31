import { useEffect, useMemo, useState } from 'react';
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


function hexToRgbParts(hex: string): [number, number, number] {
  const raw = hex.replace('#', '').trim();
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const n = Number.parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(n)) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.min(255, Math.max(0, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

function parseHexInput(text: string): string | null {
  const raw = text.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(raw)) return `#${raw.toLowerCase()}`;
  if (/^[0-9a-fA-F]{3}$/.test(raw)) return `#${raw.split('').map((c) => c + c).join('').toLowerCase()}`;
  return null;
}

/** BIB-43 · 整体颜色：取色器 + R/G/B 数值 + HEX，实时预览，随主题一起保存。 */
function RgbAccentRow() {
  const { theme, updateTheme } = usePersonal();
  const { config, updateConfig } = useUiConfig();
  const resolved = useMemo(() => resolvePalette(theme, config), [theme, config]);
  const manual = Boolean(theme.customAccent) || Boolean(config.accentColor);
  const current = (config.accentColor || theme.customAccent || resolved.accent).toLowerCase();
  const [r, g, b] = hexToRgbParts(current);
  const [hexText, setHexText] = useState(current.toUpperCase());
  const [rgbText, setRgbText] = useState<[string, string, string]>([String(r), String(g), String(b)]);

  useEffect(() => {
    setHexText(current.toUpperCase());
    setRgbText([String(r), String(g), String(b)]);
  }, [current, r, g, b]);

  const apply = (hex: string) => {
    updateTheme({ customAccent: hex });
    if (config.accentColor) updateConfig({ accentColor: '' });
  };
  const reset = () => {
    updateTheme({ customAccent: null });
    if (config.accentColor) updateConfig({ accentColor: '' });
  };

  const commitRgb = (index: 0 | 1 | 2, text: string) => {
    const next: [string, string, string] = [...rgbText] as [string, string, string];
    next[index] = text;
    setRgbText(next);
    if (text.trim() === '' || !/^\d{1,3}$/.test(text.trim())) return;
    const parts = next.map((v, i) => {
      const n = Number.parseInt(v, 10);
      return Number.isFinite(n) ? Math.min(255, Math.max(0, n)) : [r, g, b][i];
    });
    apply(rgbToHex(parts[0], parts[1], parts[2]));
  };

  return (
    <div className={manual ? 'zc-rgb is-manual' : 'zc-rgb'} data-rgb-accent="true">
      <div className="zc-rgb-label">
        <strong>整体颜色</strong>
        <small>{manual ? `自定义 RGB ${r}, ${g}, ${b}` : '随主题 / 专辑封面'}</small>
      </div>
      <label className="zc-rgb-picker" style={{ background: current }} title="选择整体颜色">
        <input type="color" value={current} aria-label="整体颜色取色器" onChange={(e) => apply(e.target.value.toLowerCase())} />
      </label>
      <div className="zc-rgb-fields">
        {(['R', 'G', 'B'] as const).map((ch, i) => (
          <label key={ch} className="zc-rgb-num">
            <span>{ch}</span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={255}
              value={rgbText[i]}
              aria-label={`整体颜色 ${ch}`}
              onChange={(e) => commitRgb(i as 0 | 1 | 2, e.target.value)}
              onBlur={() => setRgbText([String(r), String(g), String(b)])}
            />
          </label>
        ))}
        <label className="zc-rgb-hex">
          <span>HEX</span>
          <input
            type="text"
            value={hexText}
            spellCheck={false}
            maxLength={7}
            aria-label="整体颜色 HEX"
            onChange={(e) => {
              setHexText(e.target.value);
              const parsed = parseHexInput(e.target.value);
              if (parsed) apply(parsed);
            }}
            onBlur={() => setHexText(current.toUpperCase())}
          />
        </label>
      </div>
      <button type="button" className="zc-auto" disabled={!manual} onClick={reset}>
        重置
      </button>
    </div>
  );
}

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

      <RgbAccentRow />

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
