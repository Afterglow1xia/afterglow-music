import { useEffect, useMemo, useRef, useState } from 'react';
import { EQ_PRESETS, applyEqPreset } from '../audio/dspEngine';
import { usePlayer, type QueueItem } from '../player';
import { useOpenPure } from '../pure/context';
import { LAYOUT_PRESET_META, useFreeDrag } from './FreeDraggable';
import { THEME_PRESETS, usePersonal } from '../personal/themeStore';
import { useUiConfig } from '../personal/uiConfigStore';
import { useLibrary } from '../shell/library';
import { readRecent, toQueue } from '../shell/history';

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (target: 'home' | 'profile' | 'recent' | 'liked' | 'local' | 'sources' | 'playlist', playlistId?: string) => void;
  localList?: QueueItem[];
}

interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  keywords: string;
  run: () => void;
}

export function CommandPalette({ open, onClose, onNavigate, localList = [] }: CommandPaletteProps) {
  const player = usePlayer();
  const library = useLibrary();
  const openPure = useOpenPure();
  const { setThemePreset } = usePersonal();
  const { openCustomizer } = useUiConfig();
  const { applyPreset, reset } = useFreeDrag();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setCursor(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 10);
    return () => window.clearTimeout(timer);
  }, [open]);

  const commands = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [
      // Navigation
      { id: 'nav-customizer', group: '导航', label: '打开界面自定义', hint: '模板 / 播放栏 / 模块排序', keywords: 'customizer ui 界面 自定义 模板 播放栏 模块 风格', run: () => openCustomizer() },
      { id: 'nav-profile', group: '导航', label: '打开个人主页与个性化', hint: '主题 / 背景 / 时空胶囊', keywords: 'profile 个人主页 主题 背景 个性化', run: () => onNavigate('profile') },
      { id: 'nav-pure', group: '导航', label: '进入 / 退出黑胶纯享模式', hint: 'P · 切换纯享', keywords: 'pure vinyl 黑胶 纯享 歌词 旋律', run: () => openPure() },
      { id: 'nav-eq', group: '导航', label: '打开专业听感调音台', hint: '10 段 EQ · 响度均衡', keywords: 'eq dsp audio 调音台 均衡器 音质', run: () => window.dispatchEvent(new Event('afterglow-open-eq')) },
      { id: 'nav-home', group: '导航', label: '前往资料库', keywords: 'home library 资料库 首页', run: () => onNavigate('home') },
      { id: 'nav-recent', group: '导航', label: '前往最近播放', keywords: 'recent 最近 历史', run: () => onNavigate('recent') },
      { id: 'nav-liked', group: '导航', label: '前往我喜欢', keywords: 'liked favorite 喜欢 收藏', run: () => onNavigate('liked') },
      { id: 'nav-local', group: '导航', label: '管理本地音乐', keywords: 'local 本地 导入', run: () => onNavigate('local') },
      { id: 'nav-sources', group: '导航', label: '管理自定义音源', keywords: 'sources 音源 接口', run: () => onNavigate('sources') },

      // Playback
      { id: 'pb-showcase', group: '播放控制', label: '试听示例曲', hint: '45s Live Synth', keywords: 'showcase demo 试音 余晖 样曲', run: () => player.playShowcase() },
      { id: 'pb-toggle', group: '播放控制', label: player.status === 'playing' ? '暂停播放' : '开始 / 继续播放', hint: 'Space', keywords: 'play pause 播放 暂停', run: () => player.toggle() },
      { id: 'pb-next', group: '播放控制', label: '下一首', keywords: 'next skip 下一首 切歌', run: () => player.next() },
      { id: 'pb-prev', group: '播放控制', label: '上一首', keywords: 'prev previous 上一首', run: () => player.prev() },
    ];

    // Theme presets
    for (const t of THEME_PRESETS) {
      items.push({
        id: `theme-${t.id}`,
        group: '氛围主题',
        label: `切换主题 · ${t.name}`,
        hint: t.en,
        keywords: `theme 主题 换肤 ${t.name} ${t.en}`,
        run: () => setThemePreset(t.id),
      });
    }

    // EQ presets
    for (const eq of EQ_PRESETS) {
      items.push({
        id: `eq-${eq.id}`,
        group: '听感预设',
        label: `EQ 预设 · ${eq.label}`,
        hint: '10 段参数均衡',
        keywords: `eq 调音 音效 ${eq.label} ${eq.id}`,
        run: () => applyEqPreset(eq.id),
      });
    }

    // Layout presets
    for (const lp of LAYOUT_PRESET_META) {
      items.push({
        id: `layout-${lp.id}`,
        group: '场景布局',
        label: `布局预设 · ${lp.label}`,
        hint: lp.desc,
        keywords: `layout preset 布局 场景 拖动 ${lp.label}`,
        run: () => applyPreset(lp.id),
      });
    }
    items.push({
      id: 'layout-reset',
      group: '场景布局',
      label: '复位全部自由拖动模块',
      hint: '恢复居中默认',
      keywords: 'reset 复位 重置 布局',
      run: () => reset(),
    });

    // Playlists
    for (const pl of library.playlists) {
      items.push({
        id: `pl-${pl.id}`,
        group: '歌单',
        label: pl.name,
        hint: `${pl.trackCount} 首`,
        keywords: `playlist 歌单 ${pl.name}`,
        run: () => onNavigate('playlist', pl.id),
      });
    }

    // Recent & local tracks
    const seen = new Set<string>();
    const tracks: QueueItem[] = [...readRecent().map(toQueue), ...localList];
    for (const track of tracks.slice(0, 30)) {
      if (seen.has(track.key)) continue;
      seen.add(track.key);
      items.push({
        id: `trk-${track.key}`,
        group: '曲目快播',
        label: track.title,
        hint: track.artist,
        keywords: `track song 歌 ${track.title} ${track.artist} ${track.album}`,
        run: () => player.playQueue([track], 0),
      });
    }

    return items;
  }, [player, library.playlists, localList, openPure, onNavigate, setThemePreset, openCustomizer, applyPreset, reset]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands.slice(0, 14);
    const terms = q.split(/\s+/).filter(Boolean);
    return commands
      .filter((item) => {
        const hay = `${item.label} ${item.hint ?? ''} ${item.group} ${item.keywords}`.toLowerCase();
        return terms.every((term) => hay.includes(term));
      })
      .slice(0, 18);
  }, [commands, query]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  if (!open) return null;

  function runAt(idx: number) {
    const item = filtered[idx];
    if (!item) return;
    onClose();
    item.run();
  }

  return (
    <div className="cmdk-backdrop" role="presentation" onMouseDown={onClose}>
      <div
        className="cmdk-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="全局命令面板"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="cmdk-head">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
            <path d="M16.2 16.2L20 20" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setCursor((c) => (filtered.length ? (c + 1) % filtered.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setCursor((c) => (filtered.length ? (c - 1 + filtered.length) % filtered.length : 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                runAt(cursor);
              }
            }}
            placeholder="搜索歌曲、歌单、主题、EQ 调音或场景预设…"
            aria-label="输入命令或搜索"
          />
          <kbd className="cmdk-esc">ESC</kbd>
        </div>

        <div className="cmdk-list" role="listbox">
          {filtered.length === 0 ? (
            <p className="cmdk-empty">没有匹配「{query}」的命令或曲目</p>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === cursor}
                className={idx === cursor ? 'cmdk-item on' : 'cmdk-item'}
                onMouseEnter={() => setCursor(idx)}
                onClick={() => runAt(idx)}
              >
                <span className="cmdk-item-group">{item.group}</span>
                <strong className="cmdk-item-label">{item.label}</strong>
                {item.hint && <small className="cmdk-item-hint">{item.hint}</small>}
              </button>
            ))
          )}
        </div>

        <footer className="cmdk-foot">
          <span>↑↓ 选择</span>
          <span>↵ 执行</span>
          <span>Ctrl / ⌘ + K 随时呼出</span>
        </footer>
      </div>
    </div>
  );
}
