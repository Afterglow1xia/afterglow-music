#!/usr/bin/env node
// Real running-app screenshots for Afterglow, captured with Playwright (Chromium browser emulation).
// Usage:
//   node scripts/capture-screenshots.mjs --base http://127.0.0.1:3791 --out artifacts/screenshots [--before http://127.0.0.1:3792] [--empty http://127.0.0.1:3793]
// The server must already hold the test library (generated tones imported through /api/local/scan and
// playlists created through /api/playlists). Nothing is mocked: every image is a viewport capture of the live UI.
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let chromium;
if (process.env.PLAYWRIGHT_CORE) {
  ({ chromium } = await import(pathToFileURL(path.resolve(process.env.PLAYWRIGHT_CORE)).href));
}
for (const name of chromium ? [] : ['playwright-core', 'playwright']) {
  try {
    ({ chromium } = await import(pathToFileURL(require.resolve(name)).href));
    if (chromium) break;
  } catch {}
}
if (!chromium) {
  const fallback = process.env.PLAYWRIGHT_CORE || '/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core/index.mjs';
  ({ chromium } = await import(fallback.startsWith('/') ? pathToFileURL(fallback).href : fallback));
}
void require;

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true']);
  return acc;
}, []));
const BASE = args.base || 'http://127.0.0.1:3791';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = args.out ? path.resolve(args.out) : path.join(ROOT, 'artifacts', 'screenshots');
const BEFORE = args.before;
const EMPTY = args.empty;
const BEFORE_OUT = args['before-out'] ? path.resolve(args['before-out']) : null;
const CHROME = process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((file) => fs.existsSync(file));

const DEVICES = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
const THEMES = { light: 'daylight', dark: 'afterglow' };
const PLAY_TITLE = '雨落青石巷';
const RECENT_TITLES = ['晚风写信', '海边的旧唱片', '北岛来信', '夏日终曲', '雨落青石巷'];
const LONG_TITLE = '在很长很长的夜里写给远方的一封没有寄出的信';

const log = [];
const browser = await chromium.launch({ ...(CHROME ? { executablePath: CHROME } : {}), args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });

async function open(base, device, theme, { stage } = {}) {
  const ctx = await browser.newContext(DEVICES[device]);
  await ctx.addInitScript(([preset, stageMode]) => {
    // App's own settings: theme preset (经典白 = light, 暗夜黑 = dark) and cover auto-fill off,
    // so no third-party artwork is pulled in for the generated test tones.
    localStorage.setItem('feimao.cover.itunes', '0');
    localStorage.setItem('afterglow:theme:v1', JSON.stringify({ presetId: preset, customAccent: null, bgImage: null, bgBlur: 14, glowIntensity: 72, grainOpacity: 3 }));
    if (stageMode) {
      const cfg = JSON.parse(localStorage.getItem('afterglow.uiConfig.v1') || '{}');
      cfg.stageMode = stageMode;
      localStorage.setItem('afterglow.uiConfig.v1', JSON.stringify(cfg));
    }
  }, [THEMES[theme], stage || null]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 160)); });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  return { ctx, page, errors };
}

async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => { i.onload = i.onerror = r; })));
  });
  await page.waitForTimeout(900);
}

async function shot(page, file, errors, note) {
  await settle(page);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await page.mouse.move(1, 1);
  await page.waitForTimeout(300);
  await page.screenshot({ path: file });
  const mode = await page.evaluate(() => document.documentElement.style.colorScheme || getComputedStyle(document.documentElement).colorScheme);
  log.push({ file: path.relative(OUT, file), colorScheme: mode, note: note || '', errors: [...errors] });
  console.log('saved', path.relative(OUT, file), 'scheme=' + mode, errors.length ? 'errors=' + errors.length : '');
}

const SEEK = 30;
async function freeze(page) {
  // Same playback position for every shot: pause and seek the media element to 0:30.
  await page.evaluate((t) => { for (const a of document.querySelectorAll('audio')) { a.pause(); try { a.currentTime = t; } catch {} } }, SEEK);
  await page.waitForTimeout(700);
}

async function scrollTop(page) {
  await page.evaluate(() => { window.scrollTo(0, 0); document.querySelectorAll('*').forEach((e) => { if (e.scrollTop) e.scrollTop = 0; }); });
  await page.waitForTimeout(400);
}

async function clickSong(page, title) {
  if (!(await page.locator('.song-row', { hasText: title }).first().isVisible().catch(() => false))) await openLocal(page, DEVICE);
  const row = page.locator('.song-row', { hasText: title }).first();
  await row.scrollIntoViewIfNeeded();
  await row.click();
  await page.waitForTimeout(1800);
}

async function openLocal(page, device) {
  if (device === 'mobile') await page.locator('.ag-quick5-item', { hasText: '本地音乐' }).first().click();
  else await page.locator('.ag-nav-item, .ag-nav button', { hasText: '本地音乐' }).first().click();
  await page.waitForTimeout(1200);
}
let DEVICE = 'desktop';
async function playHistory(page) {
  await openLocal(page, DEVICE);
  for (const t of RECENT_TITLES) await clickSong(page, t);
}

async function goHome(page, device) {
  if (device === 'desktop') await page.locator('button.ag-brand').click();
  else await page.locator('.m-tabs button', { hasText: /发现|资料库/ }).click();
  await page.waitForTimeout(800);
  await scrollTop(page);
}

async function openPlayer(page, device) {
  // Desktop: clicking the play bar's cover/title opens the full now-playing panel.
  // Mobile: tapping the mini player opens the normal now-playing view (with an entry to Pure Mode).
  await page.locator('button.play-now').first().click();
  await page.waitForTimeout(2200);
}

async function openPure(page, device) {
  if (device === 'desktop') {
    if (!(await page.locator('.pure.is-open').count())) await page.locator('button[aria-label="纯享模式"]').click();
  } else if (!(await page.locator('.pure.is-open').count())) {
    await page.locator('button.play-now').first().click();
  }
  await page.waitForTimeout(2500);
}

async function playShowcase(page) {
  const row = page.locator('button.ag-taste-row').first();
  await row.scrollIntoViewIfNeeded();
  await row.click();
  await page.waitForTimeout(2500);
}

async function openSearch(page, device, query) {
  if (device === 'desktop') await page.locator('.ag-nav button', { hasText: '搜索' }).click();
  else await page.locator('.m-tabs button', { hasText: '搜索' }).click();
  await page.waitForTimeout(800);
  const input = page.locator('input[placeholder*="搜索"]').first();
  await input.fill(query);
  await input.press('Enter');
  await page.waitForTimeout(1600);
}

async function openPlaylist(page, device, name) {
  await goHome(page, device);
  await page.getByRole('button', { name: '打开歌单 ' + name }).first().click();
  await page.waitForTimeout(1400);
  await scrollTop(page);
}

async function openSettings(page, device) {
  if (device === 'mobile') {
    await page.locator('.ag-disc-gear').click();
  } else {
    await page.getByTitle('更多设置（布局 / 封面补图 / 示例曲 / 后台）').click();
    await page.waitForTimeout(500);
    await page.locator('.ag-workbench-popover').getByText('界面自定义').click();
  }
  await page.waitForTimeout(1400);
}

fs.mkdirSync(OUT, { recursive: true });

for (const device of ['desktop', 'mobile']) {
  DEVICE = device;
  for (const theme of ['light', 'dark']) {
    const name = (page) => path.join(OUT, device + '-' + page + '-' + theme + '.png');

    // home (with listening history so 继续播放 / 最近播放 show)
    {
      const { ctx, page, errors } = await open(BASE, device, theme);
      await playHistory(page);
      await clickSong(page, '凌晨三点的便利店');
      await freeze(page);
      await goHome(page, device);
      await shot(page, name('home'), errors, 'home, 凌晨三点的便利店 @0:30');
      await ctx.close();
    }
    // player: built-in sample track in Pure Mode with the vinyl stage (the app's own 舞台布局 setting).
    // On phones tapping the mini player opens the normal now-playing view (with an entry to Pure Mode); on desktop it opens the expanded panel.
    {
      const { ctx, page, errors } = await open(BASE, device, theme, { stage: 'vinyl' });
      await clickSong(page, '凌晨三点的便利店');
      await freeze(page);
      await openPlayer(page, device);
      await freeze(page);
      await shot(page, name('player'), errors, 'now playing (mobile normal now-playing / desktop expanded panel), 凌晨三点的便利店 @0:30');
      await ctx.close();
    }
    // lyrics: built-in sample track (has built-in synced lyrics), Pure Mode lyrics stage
    {
      const { ctx, page, errors } = await open(BASE, device, theme);
      await clickSong(page, '凌晨三点的便利店');
      await freeze(page);
      await openPlayer(page, device);
      if (device === 'mobile') await page.locator('.m-now [aria-label*="纯享"], [aria-label="纯享模式"]').first().click();
      else await page.locator('button[aria-label="纯享模式"]').evaluate((b) => b.click());
      await page.waitForTimeout(2500);
      await freeze(page);
      await shot(page, name('lyrics'), errors, 'pure mode lyrics, 凌晨三点的便利店 @0:30');
      await ctx.close();
    }
    // search with results, using the same active track as the other main screens
    {
      const { ctx, page, errors } = await open(BASE, device, theme);
      await clickSong(page, '凌晨三点的便利店');
      await freeze(page);
      await goHome(page, device);
      await openSearch(page, device, '夜');
      await shot(page, name('search'), errors, 'search 夜, 凌晨三点的便利店 @0:30');
      await ctx.close();
    }
    // settings
    {
      const { ctx, page, errors } = await open(BASE, device, theme);
      await clickSong(page, '凌晨三点的便利店');
      await freeze(page);
      if (device === 'mobile') await goHome(page, device);
      await openSettings(page, device);
      await shot(page, name('settings'), errors, 'settings');
      await ctx.close();
    }
    // playlist detail
    {
      const { ctx, page, errors } = await open(BASE, device, theme);
      await playHistory(page);
      await clickSong(page, '凌晨三点的便利店');
      await freeze(page);
      await openPlaylist(page, device, '夜晚散步');
      await shot(page, name('playlist'), errors, 'playlist 夜晚散步');
      await ctx.close();
    }
  }
}

// before: v0.5.10 (91a07bb) with the same data, viewport, track and playback time
if (BEFORE) {
  for (const device of ['desktop', 'mobile']) { DEVICE = device;
    for (const theme of ['light', 'dark']) {
      for (const pg of ['home', 'player', 'playlist', 'settings']) {
        const { ctx, page, errors } = await open(BEFORE, device, theme, pg === 'player' ? { stage: 'vinyl' } : {});
        await playHistory(page);
        await clickSong(page, '凌晨三点的便利店');
        await freeze(page);
        if (pg === 'player') await openPlayer(page, device);
        else if (pg === 'playlist') await openPlaylist(page, device, '夜晚散步');
        else if (pg === 'settings') { if (device === 'mobile') await goHome(page, device); await openSettings(page, device); }
        else await goHome(page, device);
        await freeze(page);
        await shot(page, path.join(OUT, 'before', device + '-' + pg + '-' + theme + '-before.png'), errors, 'before v0.5.10 91a07bb, 凌晨三点的便利店 @0:30');
        if (BEFORE_OUT) {
          const f = path.join(BEFORE_OUT, 'before', device + '-' + pg + '-' + theme + '-before.png');
          fs.mkdirSync(path.dirname(f), { recursive: true });
          fs.copyFileSync(path.join(OUT, 'before', device + '-' + pg + '-' + theme + '-before.png'), f);
        }
        await ctx.close();
      }
    }
  }
}

// extra states
{
  const S = path.join(OUT, 'states');
  if (EMPTY) {
    for (const device of ['desktop', 'mobile']) { DEVICE = device;
      const { ctx, page, errors } = await open(EMPTY, device, 'light');
      await shot(page, path.join(S, device + '-home-empty-light.png'), errors, 'empty library');
      await ctx.close();
    }
  }
  for (const device of ['desktop', 'mobile']) { DEVICE = device;
    const { ctx, page, errors } = await open(BASE, device, 'light');
    await clickSong(page, '凌晨三点的便利店');
    await freeze(page);
    await goHome(page, device);
    await openSearch(page, device, '不存在的歌xyz');
    await shot(page, path.join(S, device + '-search-no-results-light.png'), errors, 'no results');
    await ctx.close();
  }
  {
    const device = 'mobile';
    const { ctx, page, errors } = await open(BASE, device, 'light');
    await playHistory(page);
    await clickSong(page, LONG_TITLE);
    await goHome(page, device);
    // scroll the home list to its end
    await page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight);
      document.querySelectorAll('*').forEach((e) => { if (e.scrollHeight > e.clientHeight + 4) e.scrollTop = e.scrollHeight; });
    });
    await page.waitForTimeout(800);
    await shot(page, path.join(S, 'mobile-long-title-bottom-light.png'), errors, 'long title + mini player, scrolled to bottom');
    await ctx.close();
  }
}


  // import failure state (mobile local music picker with corrupted non-audio file)
  {
    const S = path.join(OUT, 'states');
    const device = 'mobile'; DEVICE = device;
    const { ctx, page, errors } = await open(BASE, device, 'light');
    await openLocal(page, device);
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles({ name: 'corrupt-sample.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('NOT_AN_AUDIO_FILE_HEADER_CORRUPT_DATA') });
    await page.waitForTimeout(1400);
    await shot(page, path.join(S, 'mobile-import-failure-light.png'), errors, 'import failure: corrupt mp3 rejected with clear message');
    await ctx.close();
  }
  // 320px narrow screen state
  {
    const S = path.join(OUT, 'states');
    DEVICE = 'mobile';
    const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx.addInitScript(([preset]) => {
      localStorage.setItem('feimao.cover.itunes', '0');
      localStorage.setItem('afterglow:theme:v1', JSON.stringify({ presetId: preset, customAccent: null, bgImage: null, bgBlur: 14, glowIntensity: 72, grainOpacity: 3 }));
    }, [THEMES.light]);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
    await playHistory(page);
    await clickSong(page, '凌晨三点的便利店');
    await freeze(page);
    await goHome(page, 'mobile');
    await shot(page, path.join(S, 'mobile-narrow-320-light.png'), errors, '320x568 narrow screen home, 凌晨三点的便利店 @0:30');
    await ctx.close();
  }

fs.writeFileSync(path.join(OUT, 'capture-log.json'), JSON.stringify(log, null, 2));
await browser.close();
