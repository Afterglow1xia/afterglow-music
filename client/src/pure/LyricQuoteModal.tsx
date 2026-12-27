import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { LyricLine } from '../../../shared/types';
import type { LyricFontStyle } from '../personal/themeStore';
import { usePersonal } from '../personal/themeStore';
import { useLyricVisibility } from '../lyric-order';
import './lyric-quote.css';

type QuoteStyle = 'serif' | 'polaroid' | 'glass';

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  artist: string;
  coverUrl: string;
  coverFallback: boolean;
  lyrics: LyricLine[];
  initialIndex: number;
  trackKey?: string;
  fontStyle: LyricFontStyle;
}

const STYLES: { id: QuoteStyle; label: string }[] = [
  { id: 'serif', label: '经典' },
  { id: 'polaroid', label: '拍立得' },
  { id: 'glass', label: '极简' },
];

const WORD_TAG_RE = /<\d{1,2}:\d{2}(?:\.\d{1,3})?>/g;
const clean = (t: string) => t.replace(WORD_TAG_RE, '').trim();

interface Palette {
  bg: string;
  card: string;
  accent: string;
  aura2: string;
  ink: string;
  light: boolean;
}

function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function toRgb(color: string): [number, number, number] {
  const m = color.match(/rgba?\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  const raw = color.replace('#', '').trim();
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const n = Number.parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(n)) return [244, 162, 97];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgba(color: string, a: number): string {
  const [r, g, b] = toRgb(color);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function lum(color: string): number {
  const [r, g, b] = toRgb(color).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function readPalette(): Palette {
  const bg = cssVar('--ag-bg', '#0b0a10');
  return {
    bg,
    card: cssVar('--ag-card-bg', '#17121d'),
    accent: cssVar('--ag-amber', '#f5a263'),
    aura2: cssVar('--ag-aura-2', '#e26274'),
    ink: cssVar('--ag-ink', '#fff8f0'),
    light: lum(bg) > 0.36,
  };
}

function lyricFontFamily(style: LyricFontStyle): string {
  const el = document.querySelector('.lyric-sheet .verse .verse-text') as HTMLElement | null;
  if (el) {
    const f = getComputedStyle(el).fontFamily;
    if (f) return f;
  }
  if (style === 'serif' || style === 'calligraphy') return '"Noto Serif SC", "Songti SC", Georgia, serif';
  if (style === 'typewriter') return '"JetBrains Mono", ui-monospace, monospace';
  return '"PingFang SC", "Noto Sans SC", sans-serif';
}

function loadImg(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (!url.startsWith('blob:') && !url.startsWith('data:') && !url.startsWith('/')) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  // 中文逐字、英文按单词切分，避免把英文单词拆成两半
  const tokens = text.match(/[A-Za-z0-9'’\-.,!?]+\s*|\s+|[^A-Za-z0-9'’\-.,!?\s]/g) ?? Array.from(text);
  const out: string[] = [];
  let line = '';
  for (const tk of tokens) {
    if (ctx.measureText(line + tk).width > maxWidth && line.trim()) {
      out.push(line.trimEnd());
      line = tk.trimStart();
      // 超长单词再逐字拆
      if (ctx.measureText(line).width > maxWidth) {
        const chars = Array.from(line);
        line = '';
        for (const ch of chars) {
          if (ctx.measureText(line + ch).width > maxWidth && line) {
            out.push(line);
            line = ch;
          } else line += ch;
        }
      }
    } else line += tk;
  }
  if (line.trim()) out.push(line.trimEnd());
  return out;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

interface DrawInput {
  style: QuoteStyle;
  lines: string[];
  translations: string[];
  title: string;
  artist: string;
  cover: HTMLImageElement | null;
  palette: Palette;
  font: string;
}

const W = 1080;
const H = 1440;

function drawCover(ctx: CanvasRenderingContext2D, cover: HTMLImageElement | null, x: number, y: number, size: number, p: Palette, radius = 0) {
  ctx.save();
  if (radius) {
    roundRect(ctx, x, y, size, size, radius);
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.rect(x, y, size, size);
    ctx.clip();
  }
  if (cover) {
    ctx.drawImage(cover, x, y, size, size);
  } else {
    const g = ctx.createLinearGradient(x, y, x + size, y + size);
    g.addColorStop(0, p.accent);
    g.addColorStop(1, p.aura2);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.font = `300 ${Math.round(size * 0.4)}px serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('♪', x + size / 2, y + size / 2);
  }
  ctx.restore();
}

export function drawQuoteCard(canvas: HTMLCanvasElement, d: DrawInput): void {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const p = d.palette;
  const serif = '"Noto Serif SC", "Songti SC", Georgia, serif';
  ctx.clearRect(0, 0, W, H);

  if (d.style === 'serif') {
    // 文艺衬线：封面流光背景 + 大衬线引号
    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, W, H);
    if (d.cover) {
      ctx.save();
      ctx.filter = 'blur(60px) saturate(140%)';
      ctx.globalAlpha = 0.55;
      ctx.drawImage(d.cover, -120, -120, W + 240, H + 240);
      ctx.restore();
    }
    const veil = ctx.createLinearGradient(0, 0, 0, H);
    veil.addColorStop(0, rgba(p.bg, 0.55));
    veil.addColorStop(1, rgba(p.bg, 0.92));
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(W * 0.8, H * 0.15, 10, W * 0.8, H * 0.15, 620);
    glow.addColorStop(0, rgba(p.accent, 0.38));
    glow.addColorStop(1, rgba(p.accent, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = rgba(p.accent, 0.9);
    ctx.font = `700 260px ${serif}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('“', 90, 330);

    const ink = p.light ? '#1f1a17' : '#fff6ec';
    ctx.fillStyle = ink;
    ctx.font = `500 68px ${serif}`;
    let y = 470;
    for (const line of d.lines) {
      for (const seg of wrap(ctx, line, W - 200)) {
        ctx.fillText(seg, 100, y);
        y += 104;
      }
      y += 10;
    }
    if (d.translations.length) {
      ctx.fillStyle = rgba(ink, 0.62);
      ctx.font = `400 38px ${serif}`;
      y += 20;
      for (const t of d.translations) {
        for (const seg of wrap(ctx, t, W - 200)) {
          ctx.fillText(seg, 100, y);
          y += 58;
        }
      }
    }
    // footer
    drawCover(ctx, d.cover, 100, H - 250, 130, p, 18);
    ctx.fillStyle = ink;
    ctx.font = `600 40px ${serif}`;
    ctx.fillText(d.title, 260, H - 190);
    ctx.fillStyle = rgba(ink, 0.66);
    ctx.font = `400 32px ${serif}`;
    ctx.fillText(d.artist, 260, H - 140);
    ctx.textAlign = 'right';
    ctx.fillStyle = rgba(p.accent, 0.9);
    ctx.font = '500 26px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText('AFTERGLOW · 歌词胶囊', W - 90, H - 80);
    ctx.textAlign = 'left';
    return;
  }

  if (d.style === 'polaroid') {
    // 黑胶拍立得：深色桌面 + 白色相纸 + 黑胶一角
    const desk = ctx.createLinearGradient(0, 0, W, H);
    desk.addColorStop(0, '#2a211c');
    desk.addColorStop(1, '#120d0b');
    ctx.fillStyle = desk;
    ctx.fillRect(0, 0, W, H);
    // vinyl peeking
    ctx.save();
    ctx.translate(W * 0.66, 470);
    const vg = ctx.createRadialGradient(0, 0, 40, 0, 0, 380);
    vg.addColorStop(0, '#1a1a1a');
    vg.addColorStop(1, '#050505');
    ctx.fillStyle = vg;
    ctx.beginPath();
    ctx.arc(0, 0, 380, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.06)';
    ctx.lineWidth = 2;
    for (let r = 170; r < 370; r += 16) {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    drawCover(ctx, d.cover, -140, -140, 280, p);
    ctx.beginPath();
    ctx.arc(0, 0, 140, 0, Math.PI * 2);
    ctx.save();
    ctx.clip();
    if (d.cover) ctx.drawImage(d.cover, -140, -140, 280, 280);
    ctx.restore();
    ctx.fillStyle = '#e8dcc8';
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // paper
    ctx.save();
    ctx.translate(W / 2 - 20, H / 2 + 40);
    ctx.rotate(-0.045);
    ctx.shadowColor = 'rgba(0,0,0,.55)';
    ctx.shadowBlur = 60;
    ctx.shadowOffsetY = 30;
    ctx.fillStyle = '#fbf7ef';
    ctx.fillRect(-400, -560, 800, 1080);
    ctx.shadowColor = 'transparent';
    drawCover(ctx, d.cover, -280, -510, 560, p);
    // 自适应缩放：保证歌词 + 译文始终落在封面下方与落款之间
    const areaTop = 62;
    const areaBottom = 415;
    let scale = 1;
    let quoteLines: string[] = [];
    let transLines: string[] = [];
    let blockH = 0;
    for (let k = 0; k < 8; k += 1) {
      quoteLines = [];
      transLines = [];
      ctx.font = `500 ${Math.round(46 * scale)}px ${d.font}`;
      for (const line of d.lines) quoteLines.push(...wrap(ctx, line, 700));
      ctx.font = `400 ${Math.round(28 * scale)}px ${d.font}`;
      for (const t of d.translations) transLines.push(...wrap(ctx, t, 700));
      blockH = quoteLines.length * 64 * scale + (transLines.length ? 18 * scale + transLines.length * 40 * scale : 0);
      if (blockH <= areaBottom - areaTop) break;
      scale *= 0.88;
    }
    // 以实际测量的字形上下边界计算，避免不同字体的行高差异导致压到落款
    ctx.font = `500 ${Math.round(46 * scale)}px ${d.font}`;
    const qm = ctx.measureText(quoteLines[0] || '国');
    const qAsc = qm.actualBoundingBoxAscent || 46 * scale * 0.9;
    const qDesc = qm.actualBoundingBoxDescent || 46 * scale * 0.2;
    ctx.font = `400 ${Math.round(28 * scale)}px ${d.font}`;
    const tm = ctx.measureText(transLines[0] || 'Ag');
    const tAsc = tm.actualBoundingBoxAscent || 28 * scale * 0.9;
    const tDesc = tm.actualBoundingBoxDescent || 28 * scale * 0.25;
    const qStep = 64 * scale;
    const tStep = 40 * scale;
    const realH = qAsc + (quoteLines.length - 1) * qStep + qDesc + (transLines.length ? 18 * scale + tAsc + (transLines.length - 1) * tStep + tDesc : 0);
    let y = areaTop + Math.max(0, (areaBottom - areaTop - realH) / 2) + qAsc;
    ctx.fillStyle = '#2b2320';
    ctx.font = `500 ${Math.round(46 * scale)}px ${d.font}`;
    ctx.textAlign = 'left';
    for (const seg of quoteLines) {
      ctx.fillText(seg, -350, y);
      y += 64 * scale;
    }
    if (transLines.length) {
      y += 18 * scale;
      ctx.fillStyle = 'rgba(43,35,32,.6)';
      ctx.font = `400 ${Math.round(28 * scale)}px ${d.font}`;
      for (const seg of transLines) {
        ctx.fillText(seg, -350, y);
        y += 40 * scale;
      }
    }
    ctx.fillStyle = p.accent;
    ctx.font = `500 30px ${serif}`;
    ctx.fillText(`${d.title} · ${d.artist}`, -350, 480);
    ctx.restore();
    return;
  }

  // 玻璃极简：柔和渐变 + 磨砂玻璃卡
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, p.bg);
  g.addColorStop(0.55, rgba(p.accent, 0.55));
  g.addColorStop(1, rgba(p.aura2, 0.75));
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  if (d.cover) {
    ctx.save();
    ctx.filter = 'blur(80px) saturate(160%)';
    ctx.globalAlpha = 0.5;
    ctx.drawImage(d.cover, -100, 200, W + 200, H - 200);
    ctx.restore();
  }
  const cx = 90;
  const cy = 200;
  const cw = W - 180;
  const ch = H - 400;
  ctx.save();
  roundRect(ctx, cx, cy, cw, ch, 64);
  ctx.fillStyle = p.light ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.10)';
  ctx.fill();
  ctx.lineWidth = 3;
  const stroke = ctx.createLinearGradient(cx, cy, cx + cw, cy + ch);
  stroke.addColorStop(0, 'rgba(255,255,255,.75)');
  stroke.addColorStop(1, 'rgba(255,255,255,.12)');
  ctx.strokeStyle = stroke;
  ctx.stroke();
  ctx.restore();

  const ink = p.light ? '#1b1f2a' : '#ffffff';
  drawCover(ctx, d.cover, cx + 70, cy + 70, 150, p, 32);
  ctx.fillStyle = ink;
  ctx.textAlign = 'left';
  ctx.font = `600 40px ${d.font}`;
  ctx.fillText(d.title, cx + 250, cy + 135);
  ctx.fillStyle = rgba(ink, 0.66);
  ctx.font = `400 32px ${d.font}`;
  ctx.fillText(d.artist, cx + 250, cy + 185);

  ctx.fillStyle = ink;
  ctx.font = `600 64px ${d.font}`;
  let y = cy + 360;
  for (const line of d.lines) {
    for (const seg of wrap(ctx, line, cw - 140)) {
      ctx.fillText(seg, cx + 70, y);
      y += 98;
    }
    y += 8;
  }
  if (d.translations.length) {
    ctx.fillStyle = rgba(ink, 0.62);
    ctx.font = `400 36px ${d.font}`;
    y += 16;
    for (const t of d.translations) {
      for (const seg of wrap(ctx, t, cw - 140)) {
        ctx.fillText(seg, cx + 70, y);
        y += 54;
      }
    }
  }
  ctx.fillStyle = rgba(ink, 0.55);
  ctx.font = '500 26px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText('AFTERGLOW · LYRIC CAPSULE', cx + 70, cy + ch - 60);
}

export function LyricQuoteModal({
  open,
  onClose,
  title,
  artist,
  coverUrl,
  coverFallback,
  lyrics,
  initialIndex,
  trackKey,
  fontStyle,
}: Props) {
  const { addCapsule } = usePersonal();
  const [visibility] = useLyricVisibility();
  const showTranslation = visibility.translation;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const usable = useMemo(() => lyrics.map((l, i) => ({ i, text: clean(l.text), translation: (l.translation || '').trim(), time: l.time })).filter((l) => l.text), [lyrics]);
  const [start, setStart] = useState(0);
  const [count, setCount] = useState(2);
  const [style, setStyle] = useState<QuoteStyle>('serif');
  const [notice, setNotice] = useState('');
  const coverRef = useRef<HTMLImageElement | null>(null);
  const [coverReady, setCoverReady] = useState(0);

  useEffect(() => {
    if (!open) return;
    const pos = Math.max(0, usable.findIndex((l) => l.i >= initialIndex));
    setStart(pos);
    setCount(Math.min(2, Math.max(1, usable.length - pos)));
    setNotice('');
  }, [open, initialIndex, usable]);

  useEffect(() => {
    if (!open) return;
    let stop = false;
    coverRef.current = null;
    if (!coverFallback && coverUrl) {
      void loadImg(coverUrl).then((img) => {
        if (stop) return;
        coverRef.current = img;
        setCoverReady((n) => n + 1);
      });
    } else {
      setCoverReady((n) => n + 1);
    }
    return () => {
      stop = true;
    };
  }, [open, coverUrl, coverFallback]);

  const picked = usable.slice(start, start + count);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    let cancelled = false;
    const run = async () => {
      try {
        await (document as Document & { fonts?: FontFaceSet }).fonts?.ready;
      } catch {
        /* ignore */
      }
      if (cancelled || !canvasRef.current) return;
      drawQuoteCard(canvasRef.current, {
        style,
        lines: picked.map((l) => l.text),
        translations: showTranslation ? picked.map((l) => l.translation).filter(Boolean) : [],
        title,
        artist,
        cover: coverRef.current,
        palette: readPalette(),
        font: lyricFontFamily(fontStyle),
      });
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [open, style, start, count, picked, title, artist, fontStyle, coverReady, showTranslation]);

  if (!open) return null;

  const maxStart = Math.max(0, usable.length - 1);

  const save = () => {
    if (!picked.length) return;
    addCapsule({
      text: picked.map((l) => l.text).join(' / '),
      translation: picked.map((l) => l.translation).filter(Boolean).join(' / ') || undefined,
      trackTitle: title,
      trackArtist: artist,
      trackKey,
      time: picked[0]?.time,
      note: `金句卡 · ${STYLES.find((s) => s.id === style)?.label ?? ''}`,
    });
    setNotice('已收藏进「我的 → 歌词胶囊」');
  };

  const exportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `afterglow-金句卡-${title.replace(/[\\/:*?"<>|]/g, '_')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    setNotice('已导出高清 PNG（2x · 1080×1440）');
  };

  return createPortal(
    <div className="lq-backdrop" role="dialog" aria-modal="true" aria-label="歌词金句卡" onClick={onClose} data-lyric-quote="true">
      <div className="lq-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="lq-grab" aria-hidden="true" />
        <header className="lq-head">
          <div>
            <strong>歌词金句卡</strong>
            <small>选 1–4 句连续歌词，挑一种卡片风格</small>
          </div>
          <button type="button" className="lq-close" onClick={onClose} aria-label="关闭金句卡">✕</button>
        </header>

        <div className="lq-body">
          <div className="lq-preview">
            <canvas ref={canvasRef} className="lq-canvas" aria-label="金句卡预览" />
          </div>

          <div className="lq-controls">
            <div className="lq-styles" role="radiogroup" aria-label="卡片风格">
              {STYLES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={style === s.id}
                  data-quote-style={s.id}
                  className={style === s.id ? 'lq-style on' : 'lq-style'}
                  onClick={() => setStyle(s.id)}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className="lq-range">
              <div className="lq-range-row">
                <span>起始句</span>
                <button type="button" onClick={() => setStart((v) => Math.max(0, v - 1))} disabled={start <= 0} aria-label="上一句">‹</button>
                <em className="ag-tabular">{usable.length ? start + 1 : 0} / {usable.length}</em>
                <button
                  type="button"
                  aria-label="下一句"
                  disabled={start >= maxStart}
                  onClick={() => {
                    setStart((v) => Math.min(maxStart, v + 1));
                  }}
                >›</button>
              </div>
              <div className="lq-range-row">
                <span>句数</span>
                <div className="lq-counts" role="radiogroup" aria-label="选取句数">
                  {[1, 2, 3, 4].map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={count === n}
                      className={count === n ? 'lq-count on' : 'lq-count'}
                      disabled={start + n > usable.length}
                      onClick={() => setCount(n)}
                    >
                      {n} 句
                    </button>
                  ))}
                </div>
              </div>
              <ol className="lq-lines">
                {picked.map((l) => (
                  <li key={l.i}>{l.text}</li>
                ))}
              </ol>
            </div>

            <div className="lq-actions">
              <button type="button" className="lq-btn" data-quote-save="true" onClick={save}>收藏进歌词胶囊</button>
              <button type="button" className="lq-btn primary" data-quote-export="true" onClick={exportPng}>导出高清 PNG</button>
            </div>
            {notice && <p className="lq-notice" role="status">{notice}</p>}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
