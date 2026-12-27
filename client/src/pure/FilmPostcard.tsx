import { useEffect, useMemo, useRef, useState } from 'react';
import type { LyricLine } from '../../../shared/types';
import type { LyricFontStyle } from '../personal/themeStore';

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  artist: string;
  coverUrl: string;
  coverFallback: boolean;
  lyrics: LyricLine[];
  activeIndex: number;
  fontStyle: LyricFontStyle;
}

function parseColorToRgba(color: string, alpha: number): string {
  const rgbMatch = color.match(/rgba?\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${alpha})`;
  }
  const raw = color.replace('#', '').trim();
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const n = Number.parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(n)) return `rgba(244, 162, 97, ${alpha})`;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function fontFamilyFor(style: LyricFontStyle): string {
  switch (style) {
    case 'serif':
      return '"Noto Serif SC", "Songti SC", Georgia, serif';
    case 'calligraphy':
      return '"Kaiti SC", "STKaiti", "Noto Serif SC", serif';
    case 'typewriter':
      return '"JetBrains Mono", "SF Mono", ui-monospace, monospace';
    case 'cinema':
    case 'neon':
    case 'gilded':
    default:
      return '"PingFang SC", "Noto Sans SC", -apple-system, sans-serif';
  }
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const chars = Array.from(text);
  const lines: string[] = [];
  let line = '';
  for (const ch of chars) {
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = ch;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function FilmPostcard({
  open,
  onClose,
  title,
  artist,
  coverUrl,
  coverFallback,
  lyrics,
  activeIndex,
  fontStyle,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [toast, setToast] = useState('');

  const availableLines = useMemo(() => {
    if (lyrics.length > 0) return lyrics;
    return [
      { time: 0, text: '此刻无需喧哗，只留声音与余晖' },
      { time: 5, text: '让这一瞬的温度留在暗房胶片里' },
    ];
  }, [lyrics]);

  useEffect(() => {
    if (!open) return;
    const baseIdx = Math.max(0, Math.min(availableLines.length - 1, activeIndex >= 0 ? activeIndex : 0));
    const init = [baseIdx];
    if (baseIdx + 1 < availableLines.length) init.push(baseIdx + 1);
    setSelected(init);
  }, [open, activeIndex, availableLines.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const chosenTexts = useMemo(
    () =>
      selected
        .slice()
        .sort((a, b) => a - b)
        .map((i) => availableLines[i]?.text?.trim() || '')
        .filter(Boolean),
    [selected, availableLines],
  );

  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;
    const W = 1080;
    const H = 1440;
    canvas.width = W;
    canvas.height = H;

    const styles = getComputedStyle(document.documentElement);
    const aura1 = styles.getPropertyValue('--ag-aura-1').trim() || '#f4a261';
    const aura2 = styles.getPropertyValue('--ag-aura-2').trim() || '#e76f51';

    const render = (img: HTMLImageElement | null) => {
      if (cancelled) return;
      // 1. Deep Obsidian Dusk Base
      ctx.fillStyle = '#0B0A10';
      ctx.fillRect(0, 0, W, H);

      // 2. Live Horizon Sunset Aura Gradients
      const g1 = ctx.createRadialGradient(W * 0.28, H * 0.22, 40, W * 0.28, H * 0.22, 680);
      g1.addColorStop(0, parseColorToRgba(aura1, 0.34));
      g1.addColorStop(0.55, parseColorToRgba(aura2, 0.15));
      g1.addColorStop(1, 'rgba(11,10,16,0)');
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, W, H);

      const g2 = ctx.createRadialGradient(W * 0.78, H * 0.74, 30, W * 0.78, H * 0.74, 620);
      g2.addColorStop(0, parseColorToRgba(aura2, 0.25));
      g2.addColorStop(0.6, 'rgba(92,68,148,0.16)');
      g2.addColorStop(1, 'rgba(11,10,16,0)');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, W, H);

      // 3. Subtle Darkroom Frame Border
      ctx.strokeStyle = 'rgba(255, 232, 212, 0.14)';
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, 48, 48, W - 96, H - 96, 28);
      ctx.stroke();

      // 4. Upper Album Cover / Afterglow Eclipse Emblem
      const coverSize = 520;
      const cx = (W - coverSize) / 2;
      const cy = 148;

      // Soft warm backlight behind cover
      const backGlow = ctx.createRadialGradient(W / 2, cy + coverSize / 2, 80, W / 2, cy + coverSize / 2, 360);
      backGlow.addColorStop(0, parseColorToRgba(aura1, 0.27));
      backGlow.addColorStop(1, 'rgba(11,10,16,0)');
      ctx.fillStyle = backGlow;
      ctx.fillRect(cx - 120, cy - 120, coverSize + 240, coverSize + 240);

      ctx.save();
      drawRoundedRect(ctx, cx, cy, coverSize, coverSize, 32);
      ctx.clip();
      // Deep obsidian darkroom backing so translucent artwork (e.g. Afterglow halo) glows richly
      const cardBg = ctx.createRadialGradient(W / 2, cy + coverSize / 2, 24, W / 2, cy + coverSize / 2, coverSize * 0.62);
      cardBg.addColorStop(0, '#1c1524');
      cardBg.addColorStop(0.65, '#120e19');
      cardBg.addColorStop(1, '#0b0a10');
      ctx.fillStyle = cardBg;
      ctx.fillRect(cx, cy, coverSize, coverSize);
      if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const isHaloFallback = img.src.includes('/icons/icon-512.png');
        if (isHaloFallback) {
          const pad = 34;
          const drawSize = coverSize - pad * 2;
          ctx.drawImage(img, cx + pad, cy + pad, drawSize, drawSize);
        } else {
          const scale = Math.max(coverSize / img.naturalWidth, coverSize / img.naturalHeight);
          const dw = img.naturalWidth * scale;
          const dh = img.naturalHeight * scale;
          ctx.drawImage(img, cx + (coverSize - dw) / 2, cy + (coverSize - dh) / 2, dw, dh);
        }
      } else {
        // Afterglow twilight halo emblem
        const emb = ctx.createRadialGradient(W / 2, cy + coverSize / 2, 30, W / 2, cy + coverSize / 2, coverSize * 0.56);
        emb.addColorStop(0, '#18141f');
        emb.addColorStop(0.55, '#120f19');
        emb.addColorStop(1, '#0b0a10');
        ctx.fillStyle = emb;
        ctx.fillRect(cx, cy, coverSize, coverSize);

        const ring = ctx.createLinearGradient(cx, cy, cx + coverSize, cy + coverSize);
        ring.addColorStop(0, aura1);
        ring.addColorStop(0.6, aura2);
        ring.addColorStop(1, '#ffe6cc');
        ctx.strokeStyle = ring;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(W / 2, cy + coverSize / 2, 138, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#fff5eb';
        ctx.font = '300 32px "Noto Serif SC", Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillText('AFTERGLOW', W / 2, cy + coverSize / 2 + 10);
      }
      ctx.restore();

      ctx.strokeStyle = 'rgba(255, 236, 218, 0.22)';
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, cx, cy, coverSize, coverSize, 32);
      ctx.stroke();

      // 5. Middle Artistic Lyric Lines
      const fontFam = fontFamilyFor(fontStyle);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFF6EE';
      ctx.font = `500 44px ${fontFam}`;

      const renderedLines: string[] = [];
      for (const text of chosenTexts.slice(0, 3)) {
        renderedLines.push(...wrapText(ctx, text, W - 200));
      }
      const lineHeight = 72;
      const totalH = renderedLines.length * lineHeight;
      let startY = 780 + Math.max(0, (360 - totalH) / 2);
      for (const line of renderedLines.slice(0, 5)) {
        ctx.shadowColor = parseColorToRgba(aura1, 0.32);
        ctx.shadowBlur = 18;
        ctx.fillText(line, W / 2, startY);
        startY += lineHeight;
      }
      ctx.shadowBlur = 0;

      // 6. Hairline divider + Monospace Film Stamp Footer
      ctx.strokeStyle = 'rgba(255, 224, 198, 0.16)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(120, H - 196);
      ctx.lineTo(W - 120, H - 196);
      ctx.stroke();

      const now = new Date();
      const dateStr = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`;
      const cleanTitle = title.replace(/\s*\(Live Synth\)\s*/gi, '').trim() || 'Afterglow';
      const stamp = `AFTERGLOW · ${cleanTitle} · ${dateStr}`;
      ctx.fillStyle = 'rgba(242, 232, 223, 0.76)';
      const maxStampW = W - 200;
      let stampSize = 22;
      while (stampSize > 15) {
        ctx.font = `400 ${stampSize}px "JetBrains Mono", "SF Mono", ui-monospace, monospace`;
        if (ctx.measureText(stamp).width <= maxStampW) break;
        stampSize -= 1;
      }
      ctx.fillText(stamp, W / 2, H - 128);

      // 7. Procedural 3% Film Grain overlay
      const grainCanvas = document.createElement('canvas');
      grainCanvas.width = 180;
      grainCanvas.height = 240;
      const gctx = grainCanvas.getContext('2d');
      if (gctx) {
        const imgData = gctx.createImageData(180, 240);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          const v = Math.floor(Math.random() * 255);
          d[i] = v;
          d[i + 1] = v;
          d[i + 2] = v;
          d[i + 3] = 10; // ~3.9% subtle grain
        }
        gctx.putImageData(imgData, 0, 0);
        ctx.drawImage(grainCanvas, 0, 0, W, H);
      }
    };

    const loadHaloFallback = () => {
      const halo = new Image();
      halo.crossOrigin = 'anonymous';
      halo.onload = () => render(halo);
      halo.onerror = () => render(null);
      halo.src = '/icons/icon-512.png';
    };

    if (!coverFallback && coverUrl) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => render(img);
      img.onerror = () => loadHaloFallback();
      img.src = coverUrl;
    } else {
      loadHaloFallback();
    }

    return () => {
      cancelled = true;
    };
  }, [open, title, artist, coverUrl, coverFallback, chosenTexts, fontStyle]);

  function toggleLine(idx: number) {
    setSelected((prev) => {
      if (prev.includes(idx)) {
        if (prev.length <= 1) return prev;
        return prev.filter((i) => i !== idx);
      }
      if (prev.length >= 3) return [...prev.slice(1), idx];
      return [...prev, idx];
    });
  }

  function downloadPng() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `afterglow-${title.replace(/[\\/:*?"<>|]/g, '_')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    setToast('已保存 1080×1440 胶片明信片');
    window.setTimeout(() => setToast(''), 2200);
  }

  async function copyPng() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (blob && navigator.clipboard && 'ClipboardItem' in window) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setToast('已复制明信片图片到剪贴板');
      } else {
        downloadPng();
        return;
      }
    } catch {
      downloadPng();
      return;
    }
    window.setTimeout(() => setToast(''), 2200);
  }

  if (!open) return null;

  return (
    <div className="ag-postcard-backdrop" role="dialog" aria-modal="true" aria-label="胶片明信片" onClick={onClose}>
      <div className="ag-postcard-modal" onClick={(e) => e.stopPropagation()}>
        <header className="ag-postcard-head">
          <div>
            <p className="ag-eyebrow">DARKROOM FILM · 3:4</p>
            <h3>胶片明信片</h3>
          </div>
          <button type="button" className="ag-console-close" aria-label="关闭明信片" onClick={onClose}>
            ×
          </button>
        </header>

        <div className="ag-postcard-body">
          <div className="ag-postcard-preview">
            <canvas ref={canvasRef} />
          </div>
          <div className="ag-postcard-picker">
            <p className="ag-postcard-hint">点选 1–3 句歌词印入胶片</p>
            <div className="ag-postcard-lines">
              {availableLines.slice(0, 18).map((line, idx) => {
                const on = selected.includes(idx);
                return (
                  <button
                    key={`${line.time}-${idx}`}
                    type="button"
                    className={on ? 'ag-postcard-line on' : 'ag-postcard-line'}
                    onClick={() => toggleLine(idx)}
                  >
                    {line.text}
                  </button>
                );
              })}
            </div>
            <div className="ag-postcard-actions">
              <button type="button" className="primary-button" onClick={downloadPng}>
                下载 PNG
              </button>
              <button type="button" className="ghost-button" onClick={() => void copyPng()}>
                复制图片
              </button>
            </div>
            {toast && <p className="ag-postcard-toast" role="status">{toast}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
