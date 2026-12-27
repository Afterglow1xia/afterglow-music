import { LYRIC_LAYOUT_OPTIONS, useUiConfig } from '../personal/uiConfigStore';
import './lyric-layouts.css';

/** 词境工坊：4 种歌词排版切换（纯享 ✨ 工坊与设置共用） */
export function LyricLayoutPicker({ bare = false }: { bare?: boolean }) {
  const { config, updateConfig } = useUiConfig();
  return (
    <div className={bare ? 'll-picker is-bare' : 'll-picker'} data-lyric-layout-picker="true">
      {!bare && (
        <div className="ll-picker-head">
          <strong>歌词样式</strong>
          <small>{LYRIC_LAYOUT_OPTIONS.find((o) => o.id === config.lyricLayout)?.desc}</small>
        </div>
      )}
      <div className="ll-picker-grid" role="radiogroup" aria-label="歌词排版">
        {LYRIC_LAYOUT_OPTIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={config.lyricLayout === o.id}
            data-lyric-layout-option={o.id}
            className={config.lyricLayout === o.id ? 'll-opt on' : 'll-opt'}
            title={o.desc}
            onClick={() => updateConfig({ lyricLayout: o.id })}
          >
            <i className={`ll-glyph ll-glyph-${o.id}`} aria-hidden="true"><b /><b /><b /></i>
            <span>{o.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
