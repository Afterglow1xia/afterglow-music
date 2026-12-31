#!/usr/bin/env node
// Real running-app screenshots for Afterglow, captured with Playwright (Chromium browser emulation).
// Usage:
//   node scripts/capture-screenshots.mjs --base http://127.0.0.1:3791 --out docs/screenshots/latest [--before http://127.0.0.1:3792] [--empty http://127.0.0.1:3793]
// The server must already hold the test library (generated tones imported through /api/local/scan and
// playlists created through /api/playlists). Nothing is mocked: every image is a viewport capture of the live UI.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = await import('playwright-core'));
} catch {
  ({ chromium } = await import(process.env.PLAYWRIGHT_CORE || '/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core/index.mjs'));
}
void require;

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true']);
  return acc;
}, []));
const BASE = args.base || 'http://127.0.0.1:3791';
const OUT = path.resolve(args.out || 'docs/screenshots/latest');
const BEFORE = args.before;
const EMPTY = args.empty;
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';

const DEVICES = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
const THEMES = { light: 'daylight', dark: 'afterglow' };
const PLAY_TITLE = '雨落青石巷';
const RECENT_TITLES = ['晚风写信', '海边的旧唱片', '北岛来信', '夏日终曲', '雨落青石巷'];
const LONG_TITLE = '在很长很长的夜里写给远方的一封没有寄出的信';

const log = [];
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });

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

async function scrollTop(page) {
  await page.evaluate(() => { window.scrollTo(0, 0); document.querySelectorAll('*').forEach((e) => { if (e.scrollTop) e.scrollTop = 0; }); });
  await page.waitForTimeout(400);
}

async function clickSong(page, title) {
  const row = page.locator('button.song-row', { hasText: title }).first();
  await row.scrollIntoViewIfNeeded();
  await row.click();
  await page.waitForTimeout(1800);
}

async function playHistory(page) {
  for (const t of RECENT_TITLES) await clickSong(page, t);
}

async function goHome(page, device) {
  if (device === 'desktop') await page.locator('button.ag-brand').click();
  else await page.locator('.m-tabs button', { hasText: '发现' }).click();
  await page.waitForTimeout(800);
  await scrollTop(page);
}

async function openPlayer(page, device) {
  // Desktop: clicking the play bar's cover/title opens the full now-playing panel.
  // Mobile: tapping the mini player opens Pure Mode, which is the phone's full-screen player.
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
  if (device === 'mobile') await goHome(page, device);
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
  for (const theme of ['light', 'dark']) {
    const name = (page) => path.join(OUT, device + '-' + page + '-' + theme + '.png');

    // home (with listening history so 继续播放 / 最近播放 show)
    {
      const { ctx, page, errors } = await open(BASE, device, theme);
      await playHistory(page);
      await goHome(page, device);
      await shot(page, name('home'), errors, 'home');
      await ctx.close();
    }
    // player: built-in sample track in Pure Mode with the vinyl stage (the app's own 舞台布局 setting).
    // On phones tapping the mini player opens Pure Mode; the desktop expanded panel is kept as an extra state.
    {
      const { ctx, page, errors } = await open(BASE, device, theme, { stage: 'vinyl' });
      await playShowcase(page);
      await openPure(page, device);
      await shot(page, name('player'), errors, 'pure mode vinyl stage');
      await ctx.close();
    }
    // lyrics: built-in sample track (has built-in synced lyrics), Pure Mode lyrics stage
    {
      const { ctx, page, errors } = await open(BASE, device, theme);
      await playShowcase(page);
      await openPure(page, device);
      await shot(page, name('lyrics'), errors, 'pure mode lyrics');
      await ctx.close();
    }
    // search with results
    {
      const { ctx, page, errors } = await open(BASE, device, theme);
      await openSearch(page, device, '夜');
      await shot(page, name('search'), errors, 'search 夜');
      await ctx.close();
    }
    // settings
    {
      const { ctx, page, errors } = await open(BASE, device, theme);
      if (device === 'mobile') await goHome(page, device);
      await openSettings(page, device);
      await shot(page, name('settings'), errors, 'settings');
      await ctx.close();
    }
    // playlist detail
    {
      const { ctx, page, errors } = await open(BASE, device, theme);
      await playHistory(page);
      await openPlaylist(page, device, '夜晚散步');
      await shot(page, name('playlist'), errors, 'playlist 夜晚散步');
      await ctx.close();
    }
  }
}

// before: 742ca0a with the same data, viewport and play state
if (BEFORE) {
  for (const device of ['desktop', 'mobile']) {
    for (const theme of ['light', 'dark']) {
      for (const pg of ['home', 'player']) {
        const { ctx, page, errors } = await open(BEFORE, device, theme, pg === 'player' ? { stage: 'vinyl' } : {});
        if (pg === 'player') {
          await playShowcase(page);
          await openPure(page, device);
        } else {
          await playHistory(page);
          await goHome(page, device);
        }
        await shot(page, path.join(OUT, 'before', device + '-' + pg + '-' + theme + '-before.png'), errors, 'before 742ca0a');
        await ctx.close();
      }
    }
  }
}

// extra states
{
  const S = path.join(OUT, 'states');
  if (EMPTY) {
    for (const device of ['desktop', 'mobile']) {
      const { ctx, page, errors } = await open(EMPTY, device, 'light');
      await shot(page, path.join(S, device + '-home-empty-light.png'), errors, 'empty library');
      await ctx.close();
    }
  }
  for (const device of ['desktop', 'mobile']) {
    const { ctx, page, errors } = await open(BASE, device, 'light');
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

fs.writeFileSync(path.join(OUT, 'capture-log.json'), JSON.stringify(log, null, 2));
await browser.close();
