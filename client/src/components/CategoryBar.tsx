import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ALL_CATEGORY,
  BUILTIN_CATEGORIES,
  categoryOf,
  useCategories,
  type ClassifiableTrack,
} from '../library/categories';
import { useUiConfig } from '../personal/uiConfigStore';
import '../library/categories.css';

/** 横向滚动的暗房分类筛选条：全部 / 内置分类 / 自定义分类 / + 新建分类 */
export function CategoryBar({
  tracks,
  value,
  onChange,
  overview = false,
}: {
  tracks: ClassifiableTrack[];
  value: string;
  onChange: (category: string) => void;
  /** 空列表时的「歌曲分类」总览样式 */
  overview?: boolean;
}) {
  const { isModuleEnabled } = useUiConfig();
  const cats = useCategories();
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (creating) inputRef.current?.focus();
  }, [creating]);

  // 当前选中的自定义分类被删除后回到「全部」
  useEffect(() => {
    if (value !== ALL_CATEGORY && !cats.categories.includes(value)) onChange(ALL_CATEGORY);
  }, [cats.categories, value, onChange]);

  const counts = new Map<string, number>();
  for (const track of tracks) {
    const category = cats.categoryOf(track);
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }

  function submit() {
    const result = cats.addCustom(draft);
    if (!result.ok) {
      setError(result.reason ?? '无法新建分类');
      return;
    }
    setDraft('');
    setError('');
    setCreating(false);
    onChange(result.name);
  }

  if (!isModuleEnabled('categories')) return null;

  return (
    <div className={overview ? 'cat-section is-overview' : 'cat-section'}>
      <div className="cat-head">
        <span className="cat-head-title">歌曲分类</span>
        <span className="cat-head-note">
          {tracks.length > 0
            ? value === ALL_CATEGORY
              ? `共 ${tracks.length} 首 · 点歌曲右侧标签可改分类`
              : `${value} · ${counts.get(value) ?? 0} 首`
            : '自动按歌名、歌手与专辑归类，也可以手动调整'}
        </span>
      </div>
      <div className="cat-bar" role="tablist" aria-label="歌曲分类">
        {cats.categories.map((category) => {
          const count = category === ALL_CATEGORY ? tracks.length : counts.get(category) ?? 0;
          const custom = cats.customCategories.includes(category);
          const active = value === category;
          return (
            <span key={category} className={active ? 'cat-pill-wrap is-active' : 'cat-pill-wrap'}>
              <button
                type="button"
                role="tab"
                aria-selected={active}
                className={`cat-pill${active ? ' is-active' : ''}${custom ? ' is-custom' : ''}`}
                onClick={() => onChange(category)}
              >
                <span className="cat-pill-label">{category}</span>
                {count > 0 && <em className="cat-count">{count}</em>}
              </button>
              {custom && (
                <button
                  type="button"
                  className="cat-pill-del"
                  aria-label={`删除分类 ${category}`}
                  title="删除这个自定义分类"
                  onClick={(event) => {
                    event.stopPropagation();
                    cats.removeCustom(category);
                  }}
                >
                  ×
                </button>
              )}
            </span>
          );
        })}
        <span className="cat-create-wrap">
          <button
            type="button"
            className={creating ? 'cat-pill cat-new is-open' : 'cat-pill cat-new'}
            aria-expanded={creating}
            onClick={() => {
              setCreating((open) => !open);
              setError('');
            }}
          >
            + 新建分类
          </button>
          {creating && (
            <form
              className="cat-create-pop"
              onSubmit={(event) => {
                event.preventDefault();
                submit();
              }}
            >
              <input
                ref={inputRef}
                value={draft}
                maxLength={12}
                aria-label="新分类名称"
                placeholder="分类名称，如 通勤"
                onChange={(event) => {
                  setDraft(event.target.value);
                  setError('');
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    setCreating(false);
                    setDraft('');
                    setError('');
                  }
                }}
              />
              <button type="submit" className="cat-create-ok">创建</button>
              <button
                type="button"
                className="cat-create-cancel"
                aria-label="取消新建分类"
                onClick={() => {
                  setCreating(false);
                  setDraft('');
                  setError('');
                }}
              >
                ×
              </button>
              {error && <span className="cat-create-error">{error}</span>}
            </form>
          )}
        </span>
      </div>
    </div>
  );
}

/** 歌曲行上的分类小标签，点击弹出分类选择 */
export function CategoryTag({ track }: { track: ClassifiableTrack }) {
  const cats = useCategories();
  const [open, setOpen] = useState(false);
  const tagRef = useRef<HTMLSpanElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const current = cats.categoryOf(track);
  const manual = cats.isManual(track);

  useLayoutEffect(() => {
    if (!open || !tagRef.current) return;
    const rect = tagRef.current.getBoundingClientRect();
    const width = 232;
    const height = 250;
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
    const below = rect.bottom + 6;
    const top = below + height > window.innerHeight - 8 ? Math.max(8, rect.top - height - 6) : below;
    setPos({ top, left });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popRef.current?.contains(target) || tagRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onScroll = () => setOpen(false);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onScroll);
    document.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onScroll);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  const stop = (event: React.SyntheticEvent) => {
    event.stopPropagation();
  };

  return (
    <>
      <span
        ref={tagRef}
        role="button"
        tabIndex={0}
        className={`cat-tag${manual ? ' is-manual' : ''}${open ? ' is-open' : ''}`}
        title={`分类：${current}${manual ? '（手动）' : '（自动识别）'} · 点击修改`}
        aria-label={`修改 ${track.title ?? ''} 的分类，当前 ${current}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onPointerDown={stop}
        onClick={(event) => {
          event.stopPropagation();
          event.preventDefault();
          setOpen((value) => !value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.stopPropagation();
            event.preventDefault();
            setOpen((value) => !value);
          }
        }}
      >
        {current}
      </span>
      {open && pos &&
        createPortal(
          <div
            ref={popRef}
            className="cat-picker"
            role="listbox"
            aria-label="选择分类"
            style={{ top: pos.top, left: pos.left }}
            onClick={stop}
            onPointerDown={stop}
          >
            <div className="cat-picker-head">
              <strong>{track.title}</strong>
              <small>{manual ? '手动分类' : `自动识别 · ${categoryOf(track, { customCategories: [], overrides: {} })}`}</small>
            </div>
            <div className="cat-picker-grid">
              {[...BUILTIN_CATEGORIES, ...cats.customCategories].map((category) => (
                <button
                  key={category}
                  type="button"
                  role="option"
                  aria-selected={current === category}
                  className={current === category ? 'cat-pick is-active' : 'cat-pick'}
                  onClick={(event) => {
                    event.stopPropagation();
                    cats.assign(track, category);
                    setOpen(false);
                  }}
                >
                  {category}
                </button>
              ))}
            </div>
            {manual && (
              <button
                type="button"
                className="cat-pick-auto"
                onClick={(event) => {
                  event.stopPropagation();
                  cats.assign(track, null);
                  setOpen(false);
                }}
              >
                恢复自动识别
              </button>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

/** 列表筛选：返回筛选后的歌曲，并保留它们在原列表中的下标 */
export function useCategoryFilter<T extends ClassifiableTrack>(tracks: T[]) {
  const cats = useCategories();
  const [selected, setSelected] = useState<string>(ALL_CATEGORY);
  const entries = tracks
    .map((track, index) => ({ track, index }))
    .filter(({ track }) => selected === ALL_CATEGORY || cats.categoryOf(track) === selected);
  return { selected, setSelected, entries, filtered: selected !== ALL_CATEGORY };
}
