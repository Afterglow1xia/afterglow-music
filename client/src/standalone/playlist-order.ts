/**
 * 按给定的 id 顺序重排歌单曲目。
 * 列出的 id 按顺序排在前面；没列出的曲目保持原有相对顺序接在后面；未知或重复的 id 忽略。
 */
export function reorderPlaylistTrackList<T extends { id: string }>(tracks: T[], ids: string[]): T[] {
  const byId = new Map(tracks.map((track) => [track.id, track]));
  const next: T[] = [];
  const used = new Set<string>();
  for (const id of ids) {
    const track = byId.get(id);
    if (!track || used.has(id)) continue;
    used.add(id);
    next.push(track);
  }
  for (const track of tracks) {
    if (!used.has(track.id)) next.push(track);
  }
  return next;
}
