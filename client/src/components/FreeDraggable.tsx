import {
  cloneElement,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';

/** 自由拖动布局：8px 磁吸网格（按住 Alt 自由移动）+ 一键场景预设 + 自定义布局保存。 */
const STORAGE_KEY = 'feimao:free-layout:v1';
const CUSTOM_PRESET_KEY = 'feimao:free-layout:custom:v1';
const ENABLED_KEY = 'feimao:free-layout:enabled';
const THRESHOLD = 4;
const KEEP_VISIBLE = 56;
const SNAP_GRID = 8;

export type LayoutPresetId = 'default' | 'focus' | 'stage' | 'custom';

type Offset = { x: number; y: number };
type Layout = Record<string, Offset>;

export const LAYOUT_PRESET_META: { id: LayoutPresetId; label: string; desc: string }[] = [
  { id: 'default', label: '默认', desc: '居中平衡构图' },
  { id: 'focus', label: '专注伴读', desc: '极简轻退，底栏收至右下角' },
  { id: 'stage', label: '舞台聚焦', desc: '视觉抬升，居中聚光展示' },
  { id: 'custom', label: '我的自定义', desc: '恢复上次保存的专属摆放' },
];

const BUILTIN_PRESETS: Record<Exclude<LayoutPresetId, 'custom'>, Layout> = {
  default: {},
  focus: {
    'hero-orb': { x: -240, y: -32 },
    'hero-copy': { x: -240, y: -24 },
    'hero-actions': { x: -240, y: -16 },
    'hero-help': { x: -240, y: -16 },
    'playbar': { x: 168, y: 0 },
  },
  stage: {
    'hero-orb': { x: 0, y: -36 },
    'hero-copy': { x: 0, y: -20 },
    'hero-actions': { x: 0, y: 12 },
    'playbar': { x: 0, y: -12 },
  },
};

interface FreeDragState {
  enabled: boolean;
  layout: Layout;
  activePreset: LayoutPresetId;
  hasCustomPreset: boolean;
  resetTick: number;
  setEnabled: (value: boolean) => void;
  setOffset: (id: string, offset: Offset) => void;
  applyPreset: (preset: LayoutPresetId) => void;
  saveCustomPreset: () => void;
  reset: () => void;
}

const FreeDragContext = createContext<FreeDragState | null>(null);

function readLayoutFrom(key: string): Layout {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const next: Layout = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      const v = value as Partial<Offset> | null;
      if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) next[id] = { x: Number(v.x), y: Number(v.y) };
    }
    return next;
  } catch {
    return {};
  }
}

function writeLayoutTo(key: string, layout: Layout) {
  try {
    if (Object.keys(layout).length === 0) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(layout));
  } catch {
    /* ignore */
  }
}

export function FreeDragProvider({ children }: { children: ReactNode }) {
  const [layout, setLayout] = useState<Layout>(() => readLayoutFrom(STORAGE_KEY));
  const [activePreset, setActivePreset] = useState<LayoutPresetId>('default');
  const [hasCustomPreset, setHasCustomPreset] = useState<boolean>(() => Object.keys(readLayoutFrom(CUSTOM_PRESET_KEY)).length > 0);
  const [enabled, setEnabledState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ENABLED_KEY) === 'on';
    } catch {
      return false;
    }
  });
  const [resetTick, setResetTick] = useState(0);

  const setEnabled = useCallback((value: boolean) => {
    setEnabledState(value);
    try {
      localStorage.setItem(ENABLED_KEY, value ? 'on' : 'off');
    } catch {
      /* ignore */
    }
  }, []);

  const setOffset = useCallback((id: string, offset: Offset) => {
    setLayout((prev) => {
      const next = { ...prev };
      if (Math.abs(offset.x) < 0.5 && Math.abs(offset.y) < 0.5) delete next[id];
      else next[id] = { x: Math.round(offset.x), y: Math.round(offset.y) };
      writeLayoutTo(STORAGE_KEY, next);
      return next;
    });
    setActivePreset('custom');
  }, []);

  const applyPreset = useCallback((preset: LayoutPresetId) => {
    const target = preset === 'custom' ? readLayoutFrom(CUSTOM_PRESET_KEY) : BUILTIN_PRESETS[preset];
    setLayout(target);
    writeLayoutTo(STORAGE_KEY, target);
    setActivePreset(preset);
    setResetTick((v) => v + 1);
  }, []);

  const saveCustomPreset = useCallback(() => {
    setLayout((current) => {
      writeLayoutTo(CUSTOM_PRESET_KEY, current);
      setHasCustomPreset(true);
      setActivePreset('custom');
      return current;
    });
  }, []);

  const reset = useCallback(() => {
    setLayout({});
    writeLayoutTo(STORAGE_KEY, {});
    setActivePreset('default');
    setResetTick((value) => value + 1);
  }, []);

  const value = useMemo(
    () => ({
      enabled,
      layout,
      activePreset,
      hasCustomPreset,
      resetTick,
      setEnabled,
      setOffset,
      applyPreset,
      saveCustomPreset,
      reset,
    }),
    [enabled, layout, activePreset, hasCustomPreset, resetTick, setEnabled, setOffset, applyPreset, saveCustomPreset, reset],
  );
  return <FreeDragContext.Provider value={value}>{children}</FreeDragContext.Provider>;
}

export function useFreeDrag(): FreeDragState {
  const ctx = useContext(FreeDragContext);
  if (!ctx) throw new Error('FreeDragProvider 缺失');
  return ctx;
}

const INTERACTIVE = 'button, a, input, textarea, select, canvas, label, [role="slider"], [contenteditable="true"], [data-no-drag]';

interface DragSession {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  baseLeft: number;
  baseTop: number;
  width: number;
  height: number;
  active: boolean;
  lastX: number;
  lastY: number;
}

function clamp(value: number, min: number, max: number) {
  if (min > max) return (min + max) / 2;
  return Math.min(max, Math.max(min, value));
}

function snap(value: number, free: boolean): number {
  if (free) return Math.round(value);
  return Math.round(value / SNAP_GRID) * SNAP_GRID;
}

interface FreeDraggableProps {
  id: string;
  children: ReactElement<{ className?: string; style?: CSSProperties }>;
  dragFromControls?: boolean;
  className?: string;
}

export function FreeDraggable({ id, children, dragFromControls = false, className }: FreeDraggableProps) {
  const { enabled, layout, resetTick, setOffset } = useFreeDrag();
  const nodeRef = useRef<HTMLElement | null>(null);
  const session = useRef<DragSession | null>(null);
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [live, setLive] = useState<Offset | null>(null);
  const [spring, setSpring] = useState(false);
  const saved = layout[id] ?? { x: 0, y: 0 };
  const offset = live ?? saved;

  useEffect(() => {
    if (resetTick === 0) return;
    setSpring(true);
    const timer = window.setTimeout(() => setSpring(false), 620);
    return () => window.clearTimeout(timer);
  }, [resetTick]);

  useEffect(() => {
    const node = nodeRef.current;
    if (!node) return;
    const onClick = (event: MouseEvent) => {
      if (!suppressClick.current) return;
      suppressClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    };
    node.addEventListener('click', onClick, true);
    return () => node.removeEventListener('click', onClick, true);
  }, []);

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (!enabled || event.button !== 0 || !event.isPrimary) return;
    const node = event.currentTarget;
    nodeRef.current = node;
    const target = event.target as HTMLElement | null;
    if (target) {
      const nested = target.closest('[data-free-id]');
      if (nested && nested !== node) return;
      const interactive = target.closest(INTERACTIVE);
      if (interactive && interactive !== node && node.contains(interactive) && !dragFromControls) return;
      if (interactive === node && !dragFromControls && node.matches('input, textarea, select, canvas')) return;
    }
    const rect = node.getBoundingClientRect();
    session.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: saved.x,
      originY: saved.y,
      baseLeft: rect.left - saved.x,
      baseTop: rect.top - saved.y,
      width: rect.width,
      height: rect.height,
      active: false,
      lastX: saved.x,
      lastY: saved.y,
    };

    const move = (ev: PointerEvent) => {
      const s = session.current;
      if (!s || ev.pointerId !== s.pointerId) return;
      const dx = ev.clientX - s.startX;
      const dy = ev.clientY - s.startY;
      if (!s.active) {
        if (Math.hypot(dx, dy) < THRESHOLD) return;
        s.active = true;
        setDragging(true);
        try {
          node.setPointerCapture(s.pointerId);
        } catch {
          /* ignore */
        }
      }
      ev.preventDefault();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const keepX = Math.min(KEEP_VISIBLE, s.width);
      const keepY = Math.min(KEEP_VISIBLE, s.height);
      const minX = -s.baseLeft;
      const maxX = s.width <= vw ? vw - s.width - s.baseLeft : vw - keepX - s.baseLeft;
      const minX2 = s.width <= vw ? minX : keepX - s.width - s.baseLeft;
      const minY = -s.baseTop;
      const maxY = s.height <= vh ? vh - s.height - s.baseTop : vh - keepY - s.baseTop;
      const rawX = clamp(s.originX + dx, minX2, maxX);
      const rawY = clamp(s.originY + dy, minY, maxY);
      s.lastX = snap(rawX, ev.altKey);
      s.lastY = snap(rawY, ev.altKey);
      setLive({ x: s.lastX, y: s.lastY });
    };

    const end = (ev: PointerEvent) => {
      const s = session.current;
      if (!s || ev.pointerId !== s.pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      session.current = null;
      if (s.active) {
        suppressClick.current = true;
        window.setTimeout(() => {
          suppressClick.current = false;
        }, 0);
        setOffset(id, { x: s.lastX, y: s.lastY });
        setDragging(false);
      }
      setLive(null);
    };

    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  if (!isValidElement(children)) return children;
  const child = children;
  const prevClass = child.props.className ?? '';
  const moved = Math.abs(offset.x) > 0.5 || Math.abs(offset.y) > 0.5;
  const classes = [
    prevClass,
    className ?? '',
    'free-drag',
    enabled ? 'free-drag-on' : '',
    dragging ? 'is-dragging' : '',
    moved ? 'is-moved' : '',
    spring ? 'is-spring' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const style: CSSProperties = {
    ...(child.props.style ?? {}),
    ...(moved || dragging ? { transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` } : {}),
  };
  const refProp = (child as unknown as { ref?: unknown }).ref;
  return cloneElement(child as ReactElement<Record<string, unknown>>, {
    ref: (node: HTMLElement | null) => {
      nodeRef.current = node;
      if (typeof refProp === 'function') (refProp as (n: HTMLElement | null) => void)(node);
      else if (refProp && typeof refProp === 'object') (refProp as { current: HTMLElement | null }).current = node;
    },
    className: classes,
    style,
    'data-free-id': id,
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      const prev = (child.props as { onPointerDown?: (e: ReactPointerEvent<HTMLElement>) => void }).onPointerDown;
      prev?.(event);
      onPointerDown(event);
    },
  });
}

/** 布局控制组件：含自由拖动开关（8px 磁吸）、场景预设菜单与一键复位。 */
export function FreeDragControls({ inline = false }: { inline?: boolean }) {
  const { enabled, layout, activePreset, hasCustomPreset, setEnabled, applyPreset, saveCustomPreset, reset } = useFreeDrag();
  const [menuOpen, setMenuOpen] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const moved = Object.keys(layout).length > 0;

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  return (
    <div
      ref={wrapRef}
      className={inline ? 'free-drag-controls is-inline' : 'free-drag-controls'}
      data-no-drag
      data-free-drag-ui
      role="toolbar"
      aria-label="自由拖动布局"
    >
      <button
        type="button"
        className={enabled ? 'fdc-toggle on' : 'fdc-toggle'}
        aria-pressed={enabled}
        onClick={() => setEnabled(!enabled)}
        title={enabled ? '关闭自由拖动（当前 8px 磁吸，按住 Alt 自由移动）' : '开启自由拖动'}
      >
        <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
          <path d="M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span>拖动 · {enabled ? '开' : '关'}</span>
      </button>

      <div className="fdc-preset-anchor">
        <button
          type="button"
          className={menuOpen ? 'fdc-preset-btn on' : 'fdc-preset-btn'}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((v) => !v)}
          title="切换场景布局预设"
        >
          <span>预设</span>
          <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
            <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        {menuOpen && (
          <div className="fdc-preset-menu" role="dialog" aria-label="场景布局预设">
            <div className="fdc-preset-head">
              <span>场景布局预设</span>
              <small>8px 磁吸 · Alt 自由</small>
            </div>
            <div className="fdc-preset-list">
              {LAYOUT_PRESET_META.map((item) => {
                const disabled = item.id === 'custom' && !hasCustomPreset;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={disabled}
                    className={activePreset === item.id ? 'fdc-preset-item on' : 'fdc-preset-item'}
                    onClick={() => {
                      applyPreset(item.id);
                      setMenuOpen(false);
                    }}
                  >
                    <strong>{item.label}</strong>
                    <small>{disabled ? '尚未保存自定义布局' : item.desc}</small>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className="fdc-preset-save"
              onClick={() => {
                saveCustomPreset();
                setSavedToast(true);
                window.setTimeout(() => setSavedToast(false), 1600);
              }}
            >
              {savedToast ? '✓ 已保存为「我的自定义」' : '+ 保存当前摆放为自定义预设'}
            </button>
          </div>
        )}
      </div>

      {moved && (
        <button type="button" className="fdc-reset" onClick={reset} title="恢复默认布局">
          复位
        </button>
      )}
    </div>
  );
}
