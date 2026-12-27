import { useState } from 'react';
import { CoverImage } from '../components/CoverImage';
import { useOpenPure } from '../pure/context';
import { usePlayer } from '../player';

export function WaveBars({ active }: { active: boolean }) {
  return (
    <span className={active ? 'island-wave on' : 'island-wave'} aria-hidden="true">
      <i /><i /><i /><i />
    </span>
  );
}

export function DynamicIsland({ compact = false }: { compact?: boolean }) {
  const player = usePlayer();
  const openPure = useOpenPure();
  const [open, setOpen] = useState(false);
  const playing = player.status === 'playing';
  const item = player.item;
  if (!item || !playing) return null;

  return (
    <div className={open ? 'dyn-island open' : 'dyn-island'} role="status" aria-label="正在播放">
      <button type="button" className="dyn-island-main" onClick={() => setOpen((value) => !value)}>
        <CoverImage source={item.source} trackId={item.sourceTrackId} title={item.title} artist={item.artist} alt="" />
        <WaveBars active={playing} />
        <strong>{item.title}</strong>
      </button>
      {open && (
        <div className="dyn-island-actions">
          <button type="button" aria-label="上一首" onClick={player.prev}>上一首</button>
          <button type="button" aria-label="暂停" onClick={player.toggle}>暂停</button>
          <button type="button" aria-label="下一首" onClick={player.next}>下一首</button>
          {!compact && <button type="button" onClick={openPure}>纯享</button>}
          {compact && <button type="button" onClick={openPure}>纯享</button>}
        </div>
      )}
    </div>
  );
}
