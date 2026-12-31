import type { ImgHTMLAttributes } from 'react';
import { generatedCover, trackCoverSeed, useUnifiedCover } from '../covers/unified';

interface Props extends ImgHTMLAttributes<HTMLImageElement> {
  source: string;
  trackId: string;
  title: string;
  artist: string;
}

/** 列表和迷你条上的封面。所有位置共用同一套解析：真实封面优先，没有则用按歌名生成的渐变。 */
export function CoverImage({ source, trackId, title, artist, alt = '', onError, ...rest }: Props) {
  const art = useUnifiedCover({ source, trackId, title, artist });
  return (
    <img
      {...rest}
      src={art.url}
      alt={alt}
      data-cover-kind={art.fallback ? 'generated' : 'real'}
      data-cover-track={source + ':' + trackId}
      onError={(event) => {
        const fallback = generatedCover(trackCoverSeed({ source, trackId, title, artist }));
        if (event.currentTarget.getAttribute('src') !== fallback) {
          event.currentTarget.src = fallback;
          event.currentTarget.dataset.coverKind = 'generated';
        }
        onError?.(event);
      }}
    />
  );
}
