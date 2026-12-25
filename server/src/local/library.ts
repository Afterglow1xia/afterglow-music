/** 扫描本机音频文件，读标签和同名歌词，当作「本地」音源。 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { parseFile } from 'music-metadata';
import { enrichLyricLines, mergeLyricLines } from '../../../shared/lyrics';
import type { LyricLine } from '../../../shared/types';
import { writeMp3Tags } from '../admin/id3';
import { HttpError } from '../errors';
import { parseLrc } from '../plugins/lrc';
import type { SourcePlugin, SourceTrack } from '../plugins/types';

const AUDIO = new Set(['.mp3', '.flac', '.m4a', '.ogg', '.wav']);

export interface LocalTrack {
  id: string;
  filePath: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  hasCover: boolean;
}

let database: DatabaseSync | null = null;
let coverDir = '';
let dataDirectory = '';

export function initLocalLibrary(db: DatabaseSync, dataDir: string): void {
  database = db;
  dataDirectory = dataDir;
  coverDir = path.join(dataDir, 'covers');
  fs.mkdirSync(coverDir, { recursive: true });
  db.exec(`
    CREATE TABLE IF NOT EXISTS local_tracks (
      id TEXT PRIMARY KEY,
      file_path TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      artist TEXT NOT NULL,
      album TEXT NOT NULL DEFAULT '',
      duration_ms INTEGER NOT NULL DEFAULT 0,
      has_cover INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS local_roots (
      path TEXT PRIMARY KEY,
      added_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS scan_failures (
      file_path TEXT PRIMARY KEY,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  for (const statement of [
    `ALTER TABLE local_tracks ADD COLUMN file_hash TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE local_tracks ADD COLUMN file_size INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE local_tracks ADD COLUMN file_mtime INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE local_tracks ADD COLUMN ignored INTEGER NOT NULL DEFAULT 0`,
  ]) {
    try {
      db.exec(statement);
    } catch {
      // 列已经存在。
    }
  }
}

function db(): DatabaseSync {
  if (!database) throw new HttpError(500, '本地曲库还没有准备好');
  return database;
}

function trackId(filePath: string): string {
  return `l${createHash('sha1').update(filePath).digest('hex').slice(0, 16)}`;
}

function walk(dir: string, acc: string[], limit: number): void {
  if (acc.length >= limit) return;
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (acc.length >= limit) return;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc, limit);
    else if (AUDIO.has(path.extname(entry.name).toLowerCase())) acc.push(full);
  }
}

function sidecar(filePath: string, suffix: string): string {
  const parsed = path.parse(filePath);
  const candidate = path.join(parsed.dir, `${parsed.name}${suffix}`);
  return fs.existsSync(candidate) ? candidate : '';
}

function readLrc(filePath: string): LyricLine[] {
  if (!filePath) return [];
  try {
    return parseLrc(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return [];
  }
}

export interface ScanProgress {
  running: boolean;
  scanned: number;
  added: number;
  failed: number;
  total: number;
}

const scanProgress: ScanProgress = { running: false, scanned: 0, added: 0, failed: 0, total: 0 };

export function getScanProgress(): ScanProgress {
  return { ...scanProgress };
}

function rememberRoot(resolved: string): void {
  db()
    .prepare(`INSERT INTO local_roots (path, added_at) VALUES (?, ?) ON CONFLICT(path) DO NOTHING`)
    .run(resolved, new Date().toISOString());
}

export function listLibraryRoots(): string[] {
  const rows = db().prepare('SELECT path FROM local_roots ORDER BY added_at').all() as unknown as { path: string }[];
  return rows.map((row) => row.path);
}

function insideRoot(filePath: string, root: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(filePath));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

export function assertChosenRoot(folder: string): string {
  const resolved = path.resolve(folder);
  if (!listLibraryRoots().includes(resolved)) throw new HttpError(400, '只能扫描你选过的文件夹');
  return resolved;
}

async function hashFile(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function recordFailure(filePath: string, reason: string): void {
  db()
    .prepare(
      `INSERT INTO scan_failures (file_path, reason, created_at) VALUES (?, ?, ?)
       ON CONFLICT(file_path) DO UPDATE SET reason = excluded.reason, created_at = excluded.created_at`,
    )
    .run(filePath, reason.slice(0, 200), new Date().toISOString());
}

async function ingestFile(filePath: string): Promise<'added' | 'kept' | 'failed'> {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch {
    recordFailure(filePath, '读不到这个文件');
    return 'failed';
  }
  const existing = db()
    .prepare('SELECT id, file_size, file_mtime FROM local_tracks WHERE file_path = ?')
    .get(filePath) as { id: string; file_size: number; file_mtime: number } | undefined;
  const mtime = Math.round(stat.mtimeMs);
  if (existing && Number(existing.file_size) === stat.size && Number(existing.file_mtime) === mtime) {
    scanProgress.scanned += 1;
    return 'kept';
  }
  let title = path.parse(filePath).name;
  let artist = '未知歌手';
  let album = '';
  let durationMs = 0;
  let hasCover = 0;
  let failed = false;
  try {
    const metadata = await parseFile(filePath, { duration: true });
    title = metadata.common.title?.trim() || title;
    artist = metadata.common.artist?.trim() || metadata.common.artists?.[0] || artist;
    album = metadata.common.album?.trim() || '';
    durationMs = Math.round((metadata.format.duration || 0) * 1000);
    const picture = metadata.common.picture?.[0];
    const id = trackId(filePath);
    const folderArt = picture ? null : folderCover(filePath);
    const bytes = picture ? Buffer.from(picture.data) : folderArt;
    const dest = path.join(coverDir, `${id}.img`);
    if (bytes && bytes.length > 32) {
      fs.writeFileSync(dest, bytes);
      hasCover = 1;
    } else if (fs.existsSync(dest)) {
      fs.unlinkSync(dest);
    }
  } catch {
    failed = true;
    recordFailure(filePath, '读不到标签，已用文件名收入曲库');
    const folderArt = folderCover(filePath);
    if (folderArt) {
      fs.writeFileSync(path.join(coverDir, `${trackId(filePath)}.img`), folderArt);
      hasCover = 1;
    }
  }
  let fileHash = '';
  try {
    fileHash = await hashFile(filePath);
  } catch {
    recordFailure(filePath, '没能计算文件哈希');
    failed = true;
  }
  const now = new Date().toISOString();
  const inserted = db()
    .prepare(
      `INSERT INTO local_tracks
        (id, file_path, title, artist, album, duration_ms, has_cover, updated_at, file_hash, file_size, file_mtime)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(file_path) DO UPDATE SET
         title = excluded.title,
         artist = excluded.artist,
         album = excluded.album,
         duration_ms = excluded.duration_ms,
         has_cover = excluded.has_cover,
         updated_at = excluded.updated_at,
         file_hash = excluded.file_hash,
         file_size = excluded.file_size,
         file_mtime = excluded.file_mtime`,
    )
    .run(
      trackId(filePath),
      filePath,
      title.slice(0, 200),
      artist.slice(0, 200),
      album.slice(0, 200),
      durationMs,
      hasCover,
      now,
      fileHash,
      stat.size,
      mtime,
    );
  scanProgress.scanned += 1;
  const isNew = Number(inserted.changes) > 0 && !existing;
  if (isNew) scanProgress.added += 1;
  if (failed) scanProgress.failed += 1;
  return isNew ? 'added' : 'kept';
}

export async function scanLocalFolder(folder: string): Promise<{ added: number; folder: string }> {
  const resolved = path.resolve(folder);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new HttpError(400, '这个文件夹不存在，请重新选择');
  }
  rememberRoot(resolved);
  const files: string[] = [];
  walk(resolved, files, 10000);
  const before = scanProgress.added;
  for (const filePath of files) await ingestFile(filePath);
  return { added: scanProgress.added - before, folder: resolved };
}

export async function scanChosenRoots(folder?: string): Promise<ScanProgress> {
  if (scanProgress.running) return getScanProgress();
  const roots = folder ? [assertChosenRoot(folder)] : listLibraryRoots();
  const files: string[] = [];
  for (const root of roots) walk(root, files, 10000);
  scanProgress.running = true;
  scanProgress.scanned = 0;
  scanProgress.added = 0;
  scanProgress.failed = 0;
  scanProgress.total = files.length;
  if (folder) {
    db().prepare('DELETE FROM scan_failures WHERE file_path = ? OR file_path LIKE ?').run(folder, `${folder}${path.sep}%`);
  } else {
    db().prepare('DELETE FROM scan_failures').run();
  }
  void (async () => {
    try {
      for (const filePath of files) await ingestFile(filePath);
    } finally {
      scanProgress.running = false;
    }
  })();
  return getScanProgress();
}

export interface LibraryRow {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  hasCover: boolean;
  fileHash: string;
  ignored: boolean;
}

function mapLibrary(row: {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration_ms: number;
  has_cover: number;
  file_hash: string;
  ignored: number;
}): LibraryRow {
  return {
    id: row.id,
    title: row.title,
    artist: row.artist,
    album: row.album,
    durationMs: Number(row.duration_ms) || 0,
    hasCover: Number(row.has_cover) === 1,
    fileHash: row.file_hash || '',
    ignored: Number(row.ignored) === 1,
  };
}

export function queryLibrary(q: string, offset: number, limit: number): { total: number; tracks: LibraryRow[] } {
  const needle = `%${q.trim().toLowerCase()}%`;
  const where = q.trim() ? `WHERE lower(title || ' ' || artist || ' ' || album) LIKE ?` : '';
  const params = q.trim() ? [needle] : [];
  const total = db().prepare(`SELECT COUNT(*) AS c FROM local_tracks ${where}`).get(...params) as { c: number };
  const rows = db()
    .prepare(
      `SELECT id, title, artist, album, duration_ms, has_cover, file_hash, ignored
       FROM local_tracks ${where} ORDER BY title LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as unknown as Parameters<typeof mapLibrary>[0][];
  return { total: Number(total.c) || 0, tracks: rows.map(mapLibrary) };
}

interface RemovedTrack {
  id: string;
  file_path: string;
  title: string;
  artist: string;
  album: string;
  duration_ms: number;
  has_cover: number;
  updated_at: string;
  file_hash: string;
  file_size: number;
  file_mtime: number;
  ignored: number;
  cover: Buffer | null;
}

let removedUndo: { rows: RemovedTrack[]; until: number } | null = null;

export function removeFromLibrary(ids: string[]): { removed: number; until: number } {
  const rows: RemovedTrack[] = [];
  for (const id of ids) {
    const row = db()
      .prepare(
        `SELECT id, file_path, title, artist, album, duration_ms, has_cover, updated_at, file_hash, file_size, file_mtime, ignored
         FROM local_tracks WHERE id = ?`,
      )
      .get(id) as Omit<RemovedTrack, 'cover'> | undefined;
    if (!row) continue;
    const coverPath = path.join(coverDir, `${id}.img`);
    const cover = fs.existsSync(coverPath) ? fs.readFileSync(coverPath) : null;
    rows.push({ ...row, cover });
    db().prepare('DELETE FROM local_tracks WHERE id = ?').run(id);
    if (cover) fs.unlinkSync(coverPath);
  }
  const until = Date.now() + 5000;
  removedUndo = rows.length ? { rows, until } : null;
  return { removed: rows.length, until };
}

export function undoLibraryRemove(): number {
  if (!removedUndo || removedUndo.until < Date.now()) throw new HttpError(410, '撤销时间已过');
  for (const row of removedUndo.rows) {
    db()
      .prepare(
        `INSERT INTO local_tracks
          (id, file_path, title, artist, album, duration_ms, has_cover, updated_at, file_hash, file_size, file_mtime, ignored)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        row.id,
        row.file_path,
        row.title,
        row.artist,
        row.album,
        row.duration_ms,
        row.has_cover,
        row.updated_at,
        row.file_hash,
        row.file_size,
        row.file_mtime,
        row.ignored,
      );
    if (row.cover) fs.writeFileSync(path.join(coverDir, `${row.id}.img`), row.cover);
  }
  const count = removedUndo.rows.length;
  removedUndo = null;
  return count;
}

export async function updateLibraryTrack(
  id: string,
  input: { title: string; artist: string; album: string; writeTags: boolean; cover?: Buffer | null; restoreCover?: boolean },
): Promise<{ track: LibraryRow; tags: { written: boolean; reason?: string } }> {
  const row = db().prepare('SELECT file_path FROM local_tracks WHERE id = ?').get(id) as { file_path: string } | undefined;
  if (!row) throw new HttpError(404, '曲库里没有这首歌');
  const title = input.title.trim().slice(0, 200);
  const artist = (input.artist.trim() || '未知歌手').slice(0, 200);
  const album = input.album.trim().slice(0, 200);
  if (!title) throw new HttpError(400, '请填写歌名');
  let hasCover = 0;
  const existingCover = fs.existsSync(path.join(coverDir, `${id}.img`));
  const dest = path.join(coverDir, `${id}.img`);
  const orig = path.join(coverDir, `${id}.orig`);
  if (input.cover && input.cover.length > 32) {
    if (fs.existsSync(dest) && !fs.existsSync(orig)) fs.copyFileSync(dest, orig);
    fs.writeFileSync(dest, input.cover);
    hasCover = 1;
  }
  if (input.restoreCover) {
    if (fs.existsSync(orig)) {
      fs.copyFileSync(orig, dest);
      hasCover = 1;
    } else {
      try {
        const metadata = await parseFile(row.file_path, { duration: false });
        const picture = metadata.common.picture?.[0];
        if (picture && picture.data.length > 32) {
          fs.writeFileSync(dest, Buffer.from(picture.data));
          hasCover = 1;
        } else if (fs.existsSync(dest)) {
          fs.unlinkSync(dest);
          hasCover = -1;
        }
      } catch {
        hasCover = 0;
      }
    }
  }
  db()
    .prepare(
      `UPDATE local_tracks SET title = ?, artist = ?, album = ?, has_cover = CASE WHEN ? = 1 THEN 1 WHEN ? = -1 THEN 0 ELSE has_cover END, updated_at = ? WHERE id = ?`,
    )
    .run(title, artist, album, hasCover, hasCover, new Date().toISOString(), id);
  let tags: { written: boolean; reason?: string } = { written: false };
  if (input.writeTags) {
    if (!fs.existsSync(row.file_path)) tags = { written: false, reason: '原文件已经不在，只改了数据库' };
    else tags = writeMp3Tags(row.file_path, { title, artist, album, cover: input.cover });
  }
  const saved = db()
    .prepare('SELECT id, title, artist, album, duration_ms, has_cover, file_hash, ignored FROM local_tracks WHERE id = ?')
    .get(id) as Parameters<typeof mapLibrary>[0];
  if (!saved.has_cover && existingCover) saved.has_cover = 1;
  return { track: mapLibrary(saved), tags };
}

export interface DuplicateTrack extends LibraryRow {
  filePath: string;
  fileSize: number;
  bitrate: number | null;
}

export interface DuplicateGroup {
  kind: 'confirmed' | 'suspected';
  tracks: DuplicateTrack[];
}

export function listDuplicates(): DuplicateGroup[] {
  const rows = db()
    .prepare(
      `SELECT id, title, artist, album, duration_ms, has_cover, file_hash, ignored, file_path, file_size
       FROM local_tracks WHERE ignored = 0`,
    )
    .all() as unknown as (Parameters<typeof mapLibrary>[0] & { file_path: string; file_size: number })[];
  const tracks: DuplicateTrack[] = rows.map((row) => ({
    ...mapLibrary(row),
    filePath: row.file_path || '',
    fileSize: Number(row.file_size) || 0,
    bitrate: null,
  }));
  const groups: DuplicateGroup[] = [];
  const byHash = new Map<string, DuplicateTrack[]>();
  for (const track of tracks) {
    if (!track.fileHash) continue;
    const list = byHash.get(track.fileHash) ?? [];
    list.push(track);
    byHash.set(track.fileHash, list);
  }
  const confirmed = new Set<string>();
  for (const list of byHash.values()) {
    if (list.length < 2) continue;
    groups.push({ kind: 'confirmed', tracks: list });
    for (const track of list) confirmed.add(track.id);
  }
  const byName = new Map<string, DuplicateTrack[]>();
  for (const track of tracks) {
    if (confirmed.has(track.id)) continue;
    const key = `${track.title.trim().toLowerCase()}|${track.artist.trim().toLowerCase()}`;
    const list = byName.get(key) ?? [];
    list.push(track);
    byName.set(key, list);
  }
  for (const list of byName.values()) {
    const clustered: DuplicateTrack[][] = [];
    for (const track of list) {
      const found = clustered.find((group) => group.some((item) => Math.abs(item.durationMs - track.durationMs) <= 2000));
      if (found) found.push(track);
      else clustered.push([track]);
    }
    for (const group of clustered) {
      if (group.length >= 2) groups.push({ kind: 'suspected', tracks: group });
    }
  }
  return groups;
}

export async function describeDuplicateFile(filePath: string, fileSize: number): Promise<{ fileSize: number; bitrate: number | null }> {
  let size = Number(fileSize) || 0;
  if (size <= 0 && filePath && fs.existsSync(filePath)) {
    try {
      size = fs.statSync(filePath).size;
    } catch {
      size = 0;
    }
  }
  let bitrate: number | null = null;
  if (filePath && fs.existsSync(filePath)) {
    try {
      const metadata = await parseFile(filePath, { duration: false });
      const raw = metadata.format.bitrate;
      if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
        const kbps = Math.round(raw / 1000);
        if (kbps > 0) bitrate = kbps;
      }
    } catch {
      bitrate = null;
    }
  }
  return { fileSize: size, bitrate };
}

export function resolveDuplicates(action: 'keep' | 'merge' | 'ignore', ids: string[], keepId: string): void {
  const unique = [...new Set(ids)];
  if (action === 'ignore') {
    for (const id of unique) db().prepare('UPDATE local_tracks SET ignored = 1 WHERE id = ?').run(id);
    return;
  }
  if (!unique.includes(keepId)) throw new HttpError(400, '请选择要保留的一首');
  const drop = unique.filter((id) => id !== keepId);
  if (action === 'merge') {
    for (const id of drop) {
      db()
        .prepare(`UPDATE playlist_tracks SET source_track_id = ? WHERE source = 'local' AND source_track_id = ?`)
        .run(keepId, id);
    }
  }
  removeFromLibrary(drop);
}

export function listScanFailures(): { filePath: string; reason: string }[] {
  const rows = db().prepare('SELECT file_path, reason FROM scan_failures ORDER BY created_at DESC').all() as unknown as {
    file_path: string;
    reason: string;
  }[];
  return rows.map((row) => ({ filePath: row.file_path, reason: row.reason }));
}

export function removeLibraryRoot(folder: string): number {
  const resolved = assertChosenRoot(folder);
  const rows = db().prepare('SELECT id, file_path FROM local_tracks').all() as unknown as { id: string; file_path: string }[];
  const ids = rows.filter((row) => insideRoot(row.file_path, resolved)).map((row) => row.id);
  const removed = removeFromLibrary(ids).removed;
  db().prepare('DELETE FROM local_roots WHERE path = ?').run(resolved);
  return removed;
}

export function cacheBreakdown(): { cover: number; lyric: number; audio: number } {
  return {
    cover: directorySize(path.join(dataDirectory, 'covers')),
    lyric: directorySize(path.join(dataDirectory, 'lyric-cache')),
    audio: directorySize(path.join(dataDirectory, 'audio-cache')),
  };
}

export function clearCache(kinds: Array<'cover' | 'lyric' | 'audio'>): number {
  const names = { cover: 'covers', lyric: 'lyric-cache', audio: 'audio-cache' };
  let freed = 0;
  for (const kind of kinds) {
    const dir = path.join(dataDirectory, names[kind]);
    freed += directorySize(dir);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  }
  return freed;
}

function directorySize(dir: string): number {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) total += directorySize(full);
    else total += stat.size;
  }
  return total;
}

export function listLocalTracks(): LocalTrack[] {
  const rows = db().prepare('SELECT id, file_path, title, artist, album, duration_ms, has_cover FROM local_tracks ORDER BY title').all() as unknown as Array<{
    id: string;
    file_path: string;
    title: string;
    artist: string;
    album: string;
    duration_ms: number;
    has_cover: number;
  }>;
  return rows.map((row) => ({
    id: row.id,
    filePath: row.file_path,
    title: row.title,
    artist: row.artist,
    album: row.album,
    durationMs: Number(row.duration_ms) || 0,
    hasCover: Number(row.has_cover) === 1,
  }));
}

export function localFilePath(id: string): string | null {
  const row = db().prepare('SELECT file_path FROM local_tracks WHERE id = ?').get(id) as { file_path: string } | undefined;
  if (!row || !fs.existsSync(row.file_path)) return null;
  return row.file_path;
}

const FOLDER_COVERS = ['cover.jpg', 'cover.jpeg', 'cover.png', 'folder.jpg', 'folder.jpeg', 'folder.png', 'Cover.jpg', 'Folder.jpg'];

function folderCover(filePath: string): Buffer | null {
  const dir = path.dirname(filePath);
  for (const name of FOLDER_COVERS) {
    const candidate = path.join(dir, name);
    try {
      const stat = fs.statSync(candidate);
      if (stat.isFile() && stat.size > 32 && stat.size < 2_000_000) return fs.readFileSync(candidate);
    } catch {
      // 这个名字不存在就试下一个。
    }
  }
  return null;
}

export function localCoverBytes(id: string): Buffer | null {
  const file = path.join(coverDir, `${id}.img`);
  if (!fs.existsSync(file)) return null;
  return fs.readFileSync(file);
}

export async function localLyrics(id: string): Promise<LyricLine[]> {
  const filePath = localFilePath(id);
  if (!filePath) return [];
  const original = readLrc(sidecar(filePath, '.lrc'));
  const translated = readLrc(sidecar(filePath, '.tr.lrc'));
  const romanized = readLrc(sidecar(filePath, '.roma.lrc'));
  return enrichLyricLines(mergeLyricLines(original, translated, romanized));
}

export function createLocalPlugin(): SourcePlugin {
  return {
    meta: {
      id: 'local',
      name: '本地',
      stability: 'demo',
      configured: true,
      defaultEnabled: true,
      description: '这台设备上选择的音乐文件夹。',
      stabilityNote: '文件在你自己的电脑或手机里，不经过其他平台。',
    },
    async search(query) {
      const needle = query.trim().toLowerCase();
      return listLocalTracks()
        .filter((track) => `${track.title} ${track.artist} ${track.album}`.toLowerCase().includes(needle))
        .map((track) => ({
          sourceTrackId: track.id,
          title: track.title,
          artist: track.artist,
          album: track.album,
          durationMs: track.durationMs,
          playable: true,
        }) satisfies SourceTrack);
    },
    async getPlayUrl(trackId) {
      if (!localFilePath(trackId)) return { playable: false, reason: '找不到这个本地文件，请重新扫描' };
      return { playable: true, url: `internal://local/${trackId}` };
    },
    async getLyric(trackId) {
      return localLyrics(trackId);
    },
    async getCover() {
      return null;
    },
    async getPlaylist() {
      return null;
    },
  };
}
