import { useEffect, useState } from 'react';
import { getPlaylist } from '../api';
import { generatedCover, getCover, type UnifiedCover } from '../covers/unified';

type Track = { source: string; sourceTrackId: string; title: string; artist: string };
export type CoverInfo = { source: string; trackId: string; title: string; artist: string } | undefined;

/** 有至少 4 首真实封面时拼成 2×2；其余情况显示一张完整封面。 */
export function PlaylistCover({ id, trackCount, first, className = 'ag-hpl-cover', initialTracks }: {
  id: string;
  trackCount: number;
  first?: CoverInfo;
  className?: string;
  initialTracks?: Track[];
}) {
  const [state, setState] = useState<{ id: string; covers: UnifiedCover[] } | null>(null);
  const firstKey = first ? JSON.stringify(first) : '';
  const tracksKey = initialTracks ? JSON.stringify(initialTracks.slice(0, 4)) : '';
  useEffect(() => {
    let stop = false;
    const load = async () => {
      let list: Track[] = [];
      if (tracksKey) list = JSON.parse(tracksKey) as Track[];
      else if (trackCount > 0) {
        try { list = (await getPlaylist(id)).playlist.tracks.slice(0, 4); } catch { /* use first cover below */ }
      }
      if (list.length === 0 && firstKey) {
        const f = JSON.parse(firstKey) as NonNullable<CoverInfo>;
        list = [{ source: f.source, sourceTrackId: f.trackId, title: f.title, artist: f.artist }];
      }
      const covers: UnifiedCover[] = list.length > 0
        ? await Promise.all(list.slice(0, 4).map((t) => getCover(t)))
        : [{ url: generatedCover('playlist:' + id), fallback: true }];
      if (!stop) setState({ id, covers });
    };
    void load();
    return () => { stop = true; };
  }, [id, trackCount, firstKey, tracksKey]);

  const covers = state?.id === id ? state.covers : [{ url: generatedCover('playlist:' + id), fallback: true }];
  const mosaic = trackCount >= 4 && covers.length === 4 && covers.some((c) => !c.fallback);
  if (mosaic) {
    return (
      <span className={className + ' ag-pl-mosaic'} aria-hidden="true">
        {covers.map((c, i) => <img key={i} src={c.url} alt="" data-cover-kind={c.fallback ? 'generated' : 'real'} />)}
      </span>
    );
  }
  return <img className={className} src={covers[0].url} alt="" data-cover-kind={covers[0].fallback ? 'generated' : 'real'} aria-hidden="true" />;
}
