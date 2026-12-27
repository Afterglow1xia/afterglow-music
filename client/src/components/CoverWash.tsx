import { useState } from 'react';

interface Props {
  src: string;
}

function sampleDusk(img: HTMLImageElement): string {
  const canvas = document.createElement('canvas');
  canvas.width = 12;
  canvas.height = 12;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 'rgb(34, 22, 38)';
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
  if (!n) return 'rgb(34, 22, 38)';
  r = Math.round((r / n) * 0.24 + 14);
  g = Math.round((g / n) * 0.2 + 11);
  b = Math.round((b / n) * 0.24 + 20);
  return `rgb(${r}, ${g}, ${b})`;
}

/** 封面铺满暗房底层并压暗柔化，叠一层曜石余晖渐隐，让暖象牙文字始终清晰。 */
export function CoverWash({ src }: Props) {
  const [tint, setTint] = useState('rgb(34, 22, 38)');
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
            setTint(sampleDusk(event.currentTarget));
          } catch {
            setTint('rgb(34, 22, 38)');
          }
        }}
      />
      <div
        className="cover-wash-shade"
        style={{
          background: `linear-gradient(180deg, color-mix(in srgb, ${tint} 62%, rgba(11,10,16,0.68)) 0%, rgba(14,11,20,0.78) 48%, rgba(11,10,16,0.92) 100%)`,
        }}
      />
    </div>
  );
}
