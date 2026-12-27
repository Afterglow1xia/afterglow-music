const KEY = 'feimao.liked.v1';

function read(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || '[]') as string[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function isLiked(id: string): boolean {
  return read().includes(id);
}

export function toggleLiked(id: string): boolean {
  const current = read();
  const next = current.includes(id) ? current.filter((item) => item !== id) : [id, ...current];
  localStorage.setItem(KEY, JSON.stringify(next));
  notifyFavoritesChanged(id, next.includes(id));
  return next.includes(id);
}

/** BIB-38 · 喜欢状态变更广播：灵动岛 / 纯享页 / 播放栏之间实时同步红心 */
export const FAVORITES_CHANGED_EVENT = 'afterglow:favorites-changed';

export function notifyFavoritesChanged(id?: string, liked?: boolean) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(FAVORITES_CHANGED_EVENT, { detail: { id, liked } }));
}
