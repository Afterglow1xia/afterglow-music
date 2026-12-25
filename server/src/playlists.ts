/** 歌单存在本机 SQLite，不绑定任何平台账号。 */

import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { PlaylistDetail, PlaylistSummary, PlaylistTrack } from '../../shared/types';
import { HttpError } from './errors';

export interface NewTrack {
  source: string;
  sourceTrackId: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
}

interface PlaylistRow {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  track_count: number;
}

interface TrackRow {
  id: string;
  playlist_id: string;
  source: string;
  source_track_id: string;
  title: string;
  artist: string;
  album: string;
  duration_ms: number;
  added_at: string;
}

function mapTrack(row: TrackRow): PlaylistTrack {
  return {
    id: row.id,
    playlistId: row.playlist_id,
    source: row.source,
    sourceTrackId: row.source_track_id,
    title: row.title,
    artist: row.artist,
    album: row.album,
    durationMs: Number(row.duration_ms) || 0,
    addedAt: row.added_at,
  };
}

function cleanName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new HttpError(400, '请填写歌单名称');
  if (trimmed.length > 30) throw new HttpError(400, '歌单名称请控制在 30 个字以内');
  return trimmed;
}

export function createPlaylistStore(db: DatabaseSync) {
  try {
    db.exec(`ALTER TABLE playlists ADD COLUMN sort_index INTEGER NOT NULL DEFAULT 0`);
  } catch {
    // 列已经存在。
  }
  try {
    db.exec(`ALTER TABLE playlist_tracks ADD COLUMN position INTEGER NOT NULL DEFAULT 0`);
  } catch {
    // 列已经存在。
  }

  const undoBin = new Map<string, { playlist: PlaylistDetail; expires: number }>();

  function requirePlaylist(id: string): PlaylistRow {
    const row = db
      .prepare(
        `SELECT p.id, p.name, p.created_at, p.updated_at,
                (SELECT COUNT(*) FROM playlist_tracks t WHERE t.playlist_id = p.id) AS track_count
         FROM playlists p WHERE p.id = ?`,
      )
      .get(id) as PlaylistRow | undefined;
    if (!row) throw new HttpError(404, '没有这个歌单');
    return row;
  }

  function toSummary(row: PlaylistRow): PlaylistSummary {
    return {
      id: row.id,
      name: row.name,
      trackCount: Number(row.track_count) || 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function detail(id: string): PlaylistDetail {
    const playlist = requirePlaylist(id);
    const tracks = db
      .prepare(
        `SELECT id, playlist_id, source, source_track_id, title, artist, album, duration_ms, added_at
         FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC, added_at ASC, rowid ASC`,
      )
      .all(id) as unknown as TrackRow[];
    return { ...toSummary(playlist), tracks: tracks.map(mapTrack) };
  }

  return {
    list(): PlaylistSummary[] {
      const rows = db
        .prepare(
          `SELECT p.id, p.name, p.created_at, p.updated_at,
                  (SELECT COUNT(*) FROM playlist_tracks t WHERE t.playlist_id = p.id) AS track_count
           FROM playlists p ORDER BY p.sort_index ASC, p.updated_at DESC`,
        )
        .all() as unknown as PlaylistRow[];
      return rows.map(toSummary);
    },
    create(name: string): PlaylistDetail {
      const id = randomUUID();
      const now = new Date().toISOString();
      db.prepare('INSERT INTO playlists (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run(
        id,
        cleanName(name),
        now,
        now,
      );
      return detail(id);
    },
    rename(id: string, name: string): PlaylistDetail {
      requirePlaylist(id);
      db.prepare('UPDATE playlists SET name = ?, updated_at = ? WHERE id = ?').run(
        cleanName(name),
        new Date().toISOString(),
        id,
      );
      return detail(id);
    },
    remove(id: string): void {
      requirePlaylist(id);
      db.prepare('DELETE FROM playlists WHERE id = ?').run(id);
    },
    get: detail,
    addTrack(id: string, input: NewTrack): { track: PlaylistTrack; duplicate: boolean } {
      requirePlaylist(id);
      if (!/^[a-z0-9-]{1,32}$/.test(input.source)) throw new HttpError(400, '音源编号无效');
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(input.sourceTrackId)) throw new HttpError(400, '曲目编号无效');
      const title = input.title.trim();
      if (!title) throw new HttpError(400, '缺少歌曲名称');
      const existing = db
        .prepare(
          `SELECT id, playlist_id, source, source_track_id, title, artist, album, duration_ms, added_at
           FROM playlist_tracks WHERE playlist_id = ? AND source = ? AND source_track_id = ?`,
        )
        .get(id, input.source, input.sourceTrackId) as TrackRow | undefined;
      if (existing) return { track: mapTrack(existing), duplicate: true };
      const count = db.prepare('SELECT COUNT(*) AS c FROM playlist_tracks WHERE playlist_id = ?').get(id) as {
        c: number;
      };
      if (Number(count.c) >= 500) throw new HttpError(400, '一个歌单最多 500 首');
      const now = new Date().toISOString();
      const trackId = randomUUID();
      const maxPosition = db.prepare('SELECT COALESCE(MAX(position), 0) AS p FROM playlist_tracks WHERE playlist_id = ?').get(id) as {
        p: number;
      };
      db.prepare(
        `INSERT INTO playlist_tracks
          (id, playlist_id, source, source_track_id, title, artist, album, duration_ms, added_at, position)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        trackId,
        id,
        input.source,
        input.sourceTrackId,
        title.slice(0, 200),
        (input.artist.trim() || '未知歌手').slice(0, 200),
        input.album.trim().slice(0, 200),
        Number.isFinite(input.durationMs) ? Math.max(0, Math.floor(input.durationMs)) : 0,
        now,
        Number(maxPosition.p) + 1,
      );
      db.prepare('UPDATE playlists SET updated_at = ? WHERE id = ?').run(now, id);
      const created = db
        .prepare(
          `SELECT id, playlist_id, source, source_track_id, title, artist, album, duration_ms, added_at
           FROM playlist_tracks WHERE id = ?`,
        )
        .get(trackId) as unknown as TrackRow;
      return { track: mapTrack(created), duplicate: false };
    },
    removeTrack(playlistId: string, itemId: string): void {
      requirePlaylist(playlistId);
      const result = db.prepare('DELETE FROM playlist_tracks WHERE playlist_id = ? AND id = ?').run(playlistId, itemId);
      if (Number(result.changes) === 0) throw new HttpError(404, '歌单里没有这首歌');
      db.prepare('UPDATE playlists SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), playlistId);
    },
    reorder(ids: string[]): PlaylistSummary[] {
      ids.forEach((id, index) => {
        db.prepare('UPDATE playlists SET sort_index = ? WHERE id = ?').run(index, id);
      });
      return this.list();
    },
    reorderTracks(playlistId: string, ids: string[]): PlaylistDetail {
      requirePlaylist(playlistId);
      ids.forEach((id, index) => {
        db.prepare('UPDATE playlist_tracks SET position = ? WHERE playlist_id = ? AND id = ?').run(index + 1, playlistId, id);
      });
      return detail(playlistId);
    },
    removeTracks(playlistId: string, ids: string[]): PlaylistDetail {
      requirePlaylist(playlistId);
      for (const id of ids) db.prepare('DELETE FROM playlist_tracks WHERE playlist_id = ? AND id = ?').run(playlistId, id);
      db.prepare('UPDATE playlists SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), playlistId);
      return detail(playlistId);
    },
    removeWithUndo(id: string): { until: number } {
      const playlist = detail(id);
      this.remove(id);
      const until = Date.now() + 5000;
      undoBin.set(id, { playlist, expires: until });
      return { until };
    },
    undoRemove(id: string): PlaylistDetail {
      const saved = undoBin.get(id);
      if (!saved || saved.expires < Date.now()) throw new HttpError(410, '撤销时间已过');
      undoBin.delete(id);
      const playlist = saved.playlist;
      db.prepare('INSERT INTO playlists (id, name, created_at, updated_at, sort_index) VALUES (?, ?, ?, ?, 0)').run(
        playlist.id,
        playlist.name,
        playlist.createdAt,
        new Date().toISOString(),
      );
      for (const [index, track] of playlist.tracks.entries()) {
        db.prepare(
          `INSERT INTO playlist_tracks
            (id, playlist_id, source, source_track_id, title, artist, album, duration_ms, added_at, position)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          track.id,
          playlist.id,
          track.source,
          track.sourceTrackId,
          track.title,
          track.artist,
          track.album,
          track.durationMs,
          track.addedAt,
          index + 1,
        );
      }
      return detail(id);
    },
  };
}

export type PlaylistStore = ReturnType<typeof createPlaylistStore>;
