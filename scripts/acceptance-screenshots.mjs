// Starts an isolated server with a generated test library and captures acceptance screenshots.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import net from 'node:net';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
fs.mkdirSync(path.join(root, 'artifacts'), { recursive: true });
const work = fs.mkdtempSync(path.join(root, 'artifacts', 'acceptance-'));
const music = path.join(work, 'music');
fs.mkdirSync(music, { recursive: true });
const children = [];

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}
async function start(name) {
  const port = await freePort();
  const data = path.join(work, name);
  fs.mkdirSync(data, { recursive: true });
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', path.join(root, 'node_modules/tsx/dist/loader.mjs'), path.join(root, 'server/src/index.ts')], {
    cwd: root,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: data, FEIMAO_CLIENT_DIST: path.join(root, 'client/dist') },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  children.push(child);
  const base = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(base + '/api/health');
      if (r.ok) return base;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Server did not start');
}
async function api(base, route, body) {
  const r = await fetch(base + route, body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(route + ': ' + r.status + ' ' + await r.text());
  return r.json();
}

let exitCode = 1;
try {
  const songs = [
    ['晚风写信', '林间电台', '夜航'],
    ['海边的旧唱片', '苏黎', '潮汐'],
    ['雨落青石巷', '陈默', '雨巷'],
    ['北岛来信', '白露', '远方'],
    ['凌晨三点的便利店', '阿岚', '城市'],
    ['山雾', '南枝', '山间'],
    ['夏日终曲', '林间电台', '夜航'],
    ['纸飞机', '苏黎', '潮汐'],
    ['在很长很长的夜里写给远方的一封没有寄出的信', '林间电台', '夜航'],
  ];
  songs.forEach(([title, artist, album], i) => {
    const stem = path.join(music, String(i + 1).padStart(2, '0') + ' ' + title);
    const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=' + (220 + i * 30) + ':duration=70', '-ac', '1', '-ar', '22050', '-b:a', '32k', '-metadata', 'title=' + title, '-metadata', 'artist=' + artist, '-metadata', 'album=' + album, '-id3v2_version', '3', stem + '.mp3'], { stdio: 'inherit' });
    if (result.status !== 0) throw new Error('ffmpeg could not generate test audio');
    const lines = ['便利店的灯还亮着', '玻璃门外下着小雨', '关东煮冒着热气', '收音机放着旧歌', '有人推门进来躲雨', title, '夜里的风慢慢吹过', '街灯照着回家的路'];
    fs.writeFileSync(stem + '.lrc', lines.map((line, n) => '[00:' + String(n * 6).padStart(2, '0') + '.00]' + line).join('\n') + '\n');
  });
  const base = await start('data');
  const empty = await start('empty');
  await api(base, '/api/local/scan', { path: music });
  const { tracks } = await api(base, '/api/local/tracks');
  if (tracks.length !== songs.length) throw new Error('Expected ' + songs.length + ' tracks, got ' + tracks.length);
  for (const [name, indices] of [['夜晚散步', [0, 1, 6, 2]], ['深夜书桌', [2, 3, 4]], ['清晨通勤', [5, 7]]]) {
    const { playlist } = await api(base, '/api/playlists', { name });
    for (const i of indices) {
      const t = tracks.find((item) => item.title === songs[i][0]);
      if (!t) throw new Error('Missing track ' + songs[i][0]);
      await api(base, '/api/playlists/' + playlist.id + '/tracks', { source: 'local', sourceTrackId: t.id, title: t.title, artist: t.artist, album: t.album, durationMs: t.durationMs });
    }
  }
  const child = spawn(process.execPath, [path.join(root, 'scripts/capture-screenshots.mjs'), '--base', base, '--empty', empty, ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' });
  children.push(child);
  exitCode = await new Promise((resolve) => child.on('exit', (code) => resolve(code ?? 1)));
} finally {
  for (const child of children) if (child.exitCode === null) child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 300));
  fs.rmSync(work, { recursive: true, force: true });
}
process.exit(exitCode);
