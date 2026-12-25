import { useState } from 'react';

interface Props {
  src: string;
}

function sampleLight(img: HTMLImageElement): string {
  const canvas = document.createElement('canvas');
  canvas.width = 12;
  canvas.height = 12;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 'rgb(214, 236, 232)';
  ctx.drawImage(img, 0, 0, 12, 12);
  const data = ctx.getImageData(0, 0, 12, 12).data;
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 24) continue;
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
    n += 1;
  }
  if (!n) return 'rgb(214, 236, 232)';
  r = Math.round(r / n * 0.28 + 196);
  g = Math.round(g / n * 0.28 + 214);
  b = Math.round(b / n * 0.28 + 210);
  return `rgb(${r}, ${g}, ${b})`;
}

/** 封面铺满底层并提亮，再叠一层浅青白渐变，保证浅色界面上的字能看清。 */
export function CoverWash({ src }: Props) {
  const [tint, setTint] = useState('rgb(214, 236, 232)');
  return (
    <div className="cover-wash" aria-hidden="true">
      <img
        src={src}
        alt=""
        onError={(event) => {
          if (!event.currentTarget.src.endsWith('/icons/cover-fallback.png')) {
            event.currentTarget.src = '/icons/cover-fallback.png';
          }
        }}
        onLoad={(event) => {
          try {
            setTint(sampleLight(event.currentTarget));
          } catch {
            setTint('rgb(214, 236, 232)');
          }
        }}
      />
      <div
        className="cover-wash-shade"
        style={{
          background: `linear-gradient(180deg, color-mix(in srgb, ${tint} 42%, rgba(224,249,246,0.42)) 0%, rgba(232,247,245,0.62) 46%, rgba(244,251,250,0.78) 100%)`,
        }}
      />
    </div>
  );
}
