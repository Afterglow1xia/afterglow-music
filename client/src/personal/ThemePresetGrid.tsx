import { THEME_PRESETS, usePersonal } from './themeStore';
import { useUiConfig } from './uiConfigStore';

/**
 * 整套主题色块（7 个预设 + 1 个自定义主色 = 2 行 × 4 列）。
 * 手机设置抽屉与桌面设置抽屉共用同一套标记与行为。
 */
export function ThemePresetGrid({
  className = 'pf-theme-grid pfc-theme-grid',
}: {
  className?: string;
}) {
  const { theme, setThemePreset, updateTheme } = usePersonal();
  const { config, updateConfig } = useUiConfig();

  const activePreset = THEME_PRESETS.find((p) => p.id === theme.presetId) ?? THEME_PRESETS[0];
  const manualAccent = Boolean(theme.customAccent) || Boolean(config.accentColor);
  const customValue = (config.accentColor || theme.customAccent || activePreset.accent).toLowerCase();

  const applyCustom = (hex: string) => {
    const next = hex.toLowerCase();
    updateTheme({ customAccent: next });
    if (config.accentColor) updateConfig({ accentColor: '' });
  };

  return (
    <div className={className}>
      {THEME_PRESETS.map((preset) => {
        const on = theme.presetId === preset.id && !manualAccent;
        return (
          <button
            key={preset.id}
            type="button"
            className={on ? 'pf-theme-card on' : 'pf-theme-card'}
            aria-pressed={on}
            data-theme-preset={preset.id}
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
            </span>
          </button>
        );
      })}
      <label
        className={manualAccent ? 'pf-theme-card pf-theme-custom on' : 'pf-theme-card pf-theme-custom'}
        title="自定义主色"
        data-theme-custom="true"
      >
        <input
          type="color"
          className="pf-theme-color-input"
          value={customValue}
          aria-label="自定义主色"
          onChange={(e) => applyCustom(e.target.value)}
        />
        <span
          className="pf-theme-swatch is-chip pf-theme-swatch-custom"
          style={{ background: customValue }}
        />
        <span className="pf-theme-meta">
          <strong>自定义</strong>
        </span>
      </label>
    </div>
  );
}
