import { useEffect, useState } from 'react';

/** 歌词音译开关：全站唯一数据源（调音台播放设置、纯享设置、歌词「音」快捷键共用）。 */
export const SHOW_ROMA_KEY = 'afterglow.showRoma.v1';
const EVENT = 'afterglow-show-roma';

export function readShowRoma(): boolean {
  try {
    return localStorage.getItem(SHOW_ROMA_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeShowRoma(on: boolean): void {
  try {
    localStorage.setItem(SHOW_ROMA_KEY, on ? '1' : '0');
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useShowRoma(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState<boolean>(readShowRoma);
  useEffect(() => {
    const sync = () => setOn(readShowRoma());
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  function update(next: boolean) {
    writeShowRoma(next);
    setOn(next);
  }
  return [on, update];
}
