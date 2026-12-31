/** 手机导入的歌词：按本地歌曲 id 存在本机。 */

import type { LyricLine } from '../../../shared/types';
import { parseLrcText } from './phone-sources';

const KEY = 'feimao.local.lyrics';

function readAll(): Record<string, string> {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, string>;
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

export function savePhoneLyrics(trackId: string, lrc: string): void {
  const all = readAll();
  all[trackId] = lrc;
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function phoneLyrics(trackId: string): LyricLine[] {
  const text = readAll()[trackId];
  return text ? parseLrcText(text) : [];
}

export function hasPhoneLyrics(trackId: string): boolean {
  return Boolean(readAll()[trackId]);
}

/** 用 audio 元素读时长。读不出或超时返回 0。 */
export function readDurationWithElement(file: Blob, timeoutMs = 6000): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    let done = false;
    const finish = (ms: number) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      audio.removeAttribute('src');
      URL.revokeObjectURL(url);
      resolve(ms);
    };
    const timer = setTimeout(() => finish(0), timeoutMs);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const seconds = audio.duration;
      if (Number.isFinite(seconds) && seconds > 0) finish(Math.round(seconds * 1000));
      else if (seconds === Infinity) {
        // 某些流没有时长头，跳到末尾逼浏览器算出时长
        audio.ontimeupdate = () => {
          audio.ontimeupdate = null;
          finish(Number.isFinite(audio.duration) ? Math.round(audio.duration * 1000) : 0);
        };
        try { audio.currentTime = 1e7; } catch { finish(0); }
      } else finish(0);
    };
    audio.onerror = () => finish(0);
    audio.src = url;
  });
}

/** 读 .lrc 文本。常见 UTF-8，失败时按 GBK 读。 */
export async function readLyricFile(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      text = new TextDecoder('gbk').decode(bytes);
    } catch {
      text = new TextDecoder('utf-8').decode(bytes);
    }
  }
  return text.replace(/^\uFEFF/, '');
}
