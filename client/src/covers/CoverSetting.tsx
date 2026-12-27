import { useEffect, useState } from 'react';
import { itunesCoverEnabled, setItunesCoverEnabled } from './itunes';

/** 没有内嵌封面时，是否按歌名向 iTunes 只要一张图。默认开。 */
export function CoverSetting() {
  const [on, setOn] = useState(itunesCoverEnabled);
  useEffect(() => {
    const sync = () => setOn(itunesCoverEnabled());
    window.addEventListener('feimao-cover-setting', sync);
    return () => window.removeEventListener('feimao-cover-setting', sync);
  }, []);
  return (
    <button
      type="button"
      className={on ? 'rail-foot-btn rail-tool on' : 'rail-foot-btn rail-tool'}
      aria-pressed={on}
      aria-label="网上补封面"
      onClick={() => setItunesCoverEnabled(!on)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="3" fill="none" stroke="currentColor" strokeWidth="1.6"/><circle cx="9" cy="10" r="1.6" fill="currentColor"/><path d="m5.5 17 4.5-4.5 3 3 2.5-2.5 3 3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
      <span>补图 · {on ? '开' : '关'}</span>
    </button>
  );
}
