// Browser test for the PlaylistBrowser create form. Run: node scripts/test-playlist-create.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let chromium;
if (process.env.PLAYWRIGHT_CORE) {
  ({ chromium } = await import(pathToFileURL(path.resolve(process.env.PLAYWRIGHT_CORE)).href));
} else {
  try {
    ({ chromium } = await import('playwright-core'));
  } catch {
    ({ chromium } = await import(pathToFileURL('/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core/index.mjs').href));
  }
}

const bundle = await build({
  stdin: {
    contents: [
      "import React from 'react';",
      "import { createRoot } from 'react-dom/client';",
      "import { PlaylistBrowser } from './client/src/components/PlaylistBrowser';",
      "import { LibraryProvider } from './client/src/shell/library';",
      "import { PlayerProvider } from './client/src/player';",
      "window.calls = [];",
      "const noop = async () => {};",
      "function create(name) {",
      "  window.calls.push(name);",
      "  return new Promise((resolve, reject) => { window.resolveCreate = resolve; window.rejectCreate = () => reject(new Error('测试：服务暂时不可用')); });",
      "}",
      "if (new URLSearchParams(location.search).has('throw')) window.syncThrow = true;",
      "const rail = new URLSearchParams(location.search).has('rail');",
      "createRoot(document.getElementById('root')).render(",
      " React.createElement(PlayerProvider, null, React.createElement(LibraryProvider, null,",
      "  React.createElement(PlaylistBrowser, { playlists: [], active: null, mode: 'list', rail,",
      "   onCreate: (name) => { if (window.syncThrow) { window.syncThrow = false; throw new Error('同步错误'); } return create(name); },",
      "   onSelect() {}, onRename: noop, onDelete: noop, onRemoveTrack: noop, onPlay() {} }))));",
    ].join('\n'),
    resolveDir: root,
    loader: 'tsx',
  },
  bundle: true,
  write: false,
  outdir: path.join(root, 'artifacts', 'playlist-test'),
  format: 'iife',
  platform: 'browser',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{}' },
  loader: { '.png': 'dataurl', '.jpg': 'dataurl', '.jpeg': 'dataurl', '.webp': 'dataurl', '.svg': 'dataurl', '.gif': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl', '.mp3': 'dataurl', '.wav': 'dataurl' },
  nodePaths: [path.join(root, 'node_modules'), path.join(root, 'client/node_modules')],
  logLevel: 'error',
});
const js = bundle.outputFiles.find((f) => f.path.endsWith('.js')).text;
const chrome = process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((f) => fs.existsSync(f));
const browser = await chromium.launch({ ...(chrome ? { executablePath: chrome } : {}), args: ['--no-sandbox'] });

try {
  for (const rail of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 1000, height: 800 }, serviceWorkers: 'block' });
    page.setDefaultTimeout(10000);
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.route('http://playlist.test/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><div id="root"></div><script src="/test.js"><\/script></body></html>' });
      if (url.pathname === '/test.js') return route.fulfill({ contentType: 'text/javascript', body: js });
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ playlists: [], tracks: [], sources: [], ok: true }) });
    });
    await page.goto('http://playlist.test/?throw=1' + (rail ? '&rail=1' : ''));
    if (rail) await page.getByRole('button', { name: '新建歌单', exact: true }).click();
    const input = page.getByRole('textbox', { name: '新歌单名称' });
    const form = page.locator('form.create-row');
    const submitTwice = () => form.evaluate((f) => {
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    await input.fill('   ');
    await submitTwice();
    assert.deepEqual(await page.evaluate(() => window.calls), []);

    await input.fill('  重试歌单  ');
    await input.press('Enter');
    await page.getByRole('alert').filter({ hasText: '同步错误' }).waitFor();
    assert.equal(await input.inputValue(), '  重试歌单  ');

    if (rail) await input.press('Enter');
    else await page.getByRole('button', { name: '新建', exact: true }).dblclick();
    await submitTwice();
    assert.deepEqual(await page.evaluate(() => window.calls), ['重试歌单']);
    assert.equal(await input.inputValue(), '  重试歌单  ');
    assert.equal(await input.isVisible(), true);
    if (!rail) assert.equal(await page.getByRole('button', { name: '创建中…' }).isDisabled(), true);

    await page.evaluate(() => window.rejectCreate());
    await page.getByRole('alert').filter({ hasText: '服务暂时不可用' }).waitFor();
    assert.equal(await input.inputValue(), '  重试歌单  ');
    assert.equal(await input.isVisible(), true);

    await input.press('Enter');
    await submitTwice();
    assert.deepEqual(await page.evaluate(() => window.calls), ['重试歌单', '重试歌单']);
    assert.equal(await page.locator('.create-error').count(), 0);
    assert.equal(await input.inputValue(), '  重试歌单  ');

    await page.evaluate(() => window.resolveCreate());
    if (rail) await input.waitFor({ state: 'detached' });
    else await page.waitForFunction(() => document.querySelector('input[aria-label="新歌单名称"]').value === '');
    if (rail) {
      await page.getByRole('button', { name: '新建歌单', exact: true }).click();
      assert.equal(await input.inputValue(), '');
    }
    assert.deepEqual(pageErrors, []);
    console.log('PASS playlist creation (' + (rail ? 'rail' : 'list') + '): pending, duplicate submit, failure, retry, success');
    await page.close();
  }
} finally {
  await browser.close();
}
