/** 飞猫音乐桌面版。窗口里打开本机服务，不显示命令行。 */

const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage, nativeTheme, screen, shell } = require('electron');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const START_PORT = 41234;
const isLinux = process.platform === 'linux';
/** Linux 桌面版对外名称统一为 Afterglow；Windows 保持原有名称。 */
const APP_TITLE = isLinux ? 'Afterglow' : '飞猫音乐';

if (isLinux) {
  // 让 ~/.config 与 ~/.local/share 下的目录名固定为 Afterglow，并匹配 afterglow.desktop。
  app.setName('Afterglow');
  try { app.setDesktopName('afterglow.desktop'); } catch { /* 旧版本没有这个接口时忽略。 */ }
  const xdgConfig = process.env.XDG_CONFIG_HOME;
  if (xdgConfig && path.isAbsolute(xdgConfig)) {
    try { app.setPath('userData', path.join(xdgConfig, 'Afterglow')); } catch { /* 目录不可用时沿用默认位置。 */ }
  }
}

function linuxDataDir() {
  const xdgData = process.env.XDG_DATA_HOME;
  const base = xdgData && path.isAbsolute(xdgData) ? xdgData : path.join(os.homedir(), '.local', 'share');
  return path.join(base, 'Afterglow');
}

function windowIcon() {
  const png = path.join(__dirname, 'icon.png');
  if (isLinux && fs.existsSync(png)) return png;
  return path.join(__dirname, 'icon.ico');
}
let mainWindow = null;
let islandWindow = null;
let tray = null;
let failed = false;
let quitting = false;
let nowPlaying = null;
let serverPort = 0;
let islandEnabled = true;
let islandAnchor = null; // { cx, top } of the island pill, remembered in island.json
let islandMode = 'compact';
let islandShown = false;

app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

function logFilePath() {
  const dir = path.join(app.getPath('userData'), 'logs');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'main.log');
}

function writeLog(text) {
  try {
    const file = logFilePath();
    fs.appendFileSync(file, `[${new Date().toISOString()}] ${text}\n`);
    return file;
  } catch {
    return '';
  }
}

function reportFailure(error) {
  if (failed) return;
  failed = true;
  const detail = error instanceof Error ? error.stack || error.message : String(error);
  const summary = error instanceof Error ? error.message : String(error);
  const show = () => {
    const file = writeLog(detail);
    dialog.showErrorBox(
      `${APP_TITLE}没有启动`,
      `出了什么错：${summary}\n\n完整记录在这个日志文件里：\n${file || '日志没能写下来'}`,
    );
    app.exit(1);
  };
  if (app.isReady()) show();
  else app.whenReady().then(show).catch(() => app.exit(1));
}

process.on('uncaughtException', (error) => {
  reportFailure(error);
});
process.on('unhandledRejection', (error) => {
  reportFailure(error instanceof Error ? error : new Error(String(error)));
});

function canListen(port) {
  return new Promise((resolve) => {
    const server = http.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => {
      server.close(() => resolve(true));
    });
  });
}

async function choosePort(start) {
  for (let port = start; port < start + 30; port += 1) {
    if (await canListen(port)) return port;
  }
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function waitForServer(port) {
  return new Promise((resolve, reject) => {
    let tries = 0;
    const timer = setInterval(() => {
      const request = http.get(`http://127.0.0.1:${port}/api/health`, (response) => {
        response.resume();
        if (response.statusCode === 200) {
          clearInterval(timer);
          resolve();
          return;
        }
        tries += 1;
        if (tries > 50) {
          clearInterval(timer);
          reject(new Error(`服务没有在端口 ${port} 上就绪`));
        }
      });
      request.on('error', () => {
        tries += 1;
        if (tries > 50) {
          clearInterval(timer);
          reject(new Error(`服务没有在端口 ${port} 上启动`));
        }
      });
    }, 200);
  });
}

function windowsBuild() {
  if (process.platform !== 'win32') return 0;
  const build = Number(String(os.release()).split('.')[2] || 0);
  return Number.isFinite(build) ? build : 0;
}

/** Windows 11 22H2+ 用系统 acrylic；其它环境保持不透明淡青底，避免黑屏。 */
function canUseAcrylic() {
  return process.platform === 'win32' && windowsBuild() >= 22621;
}

function splashHtml() {
  const acrylic = canUseAcrylic();
  const background = acrylic ? 'rgba(191,232,226,.42)' : '#bfe8e2';
  return `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${APP_TITLE}</title>
<style>
  html,body{margin:0;height:100%;background:${background};color:#0f2626;font-family:"Segoe UI","Microsoft YaHei","Noto Sans CJK SC","WenQuanYi Micro Hei",sans-serif}
  body{display:grid;place-items:center}
  h1{margin:0;font-size:28px;font-weight:600}
  p{margin:12px 0 0;color:#526b6a;font-size:15px}
</style></head>
<body><div><h1>${APP_TITLE}</h1><p>正在启动…</p></div></body></html>`)}`;
}

function applyWindowGlass(win) {
  if (!canUseAcrylic() || !win || win.isDestroyed()) return;
  try {
    win.setBackgroundMaterial('acrylic');
    win.setBackgroundColor('#00000000');
  } catch (error) {
    writeLog(`窗口磨砂没有启用：${error instanceof Error ? error.message : error}`);
    try { win.setBackgroundColor('#bfe8e2'); } catch { /* 降级失败时保持当前底色。 */ }
  }
}

function openWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow;
  const acrylic = canUseAcrylic();
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: APP_TITLE,
    backgroundColor: acrylic ? '#00000000' : '#bfe8e2',
    ...(acrylic ? { backgroundMaterial: 'acrylic' } : {}),
    show: true,
    icon: windowIcon(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });
  mainWindow.webContents.setBackgroundThrottling(false);
  applyWindowGlass(mainWindow);
  const sendFull = (full) => {
    if (!mainWindow.isDestroyed()) mainWindow.webContents.send('fullscreen-change', full);
  };
  mainWindow.on('enter-full-screen', () => {
    applyWindowGlass(mainWindow);
    sendFull(true);
  });
  mainWindow.on('leave-full-screen', () => {
    applyWindowGlass(mainWindow);
    sendFull(false);
  });
  mainWindow.on('maximize', () => applyWindowGlass(mainWindow));
  mainWindow.on('unmaximize', () => applyWindowGlass(mainWindow));
  mainWindow.on('restore', () => applyWindowGlass(mainWindow));
  // 灵动岛只在后台出现：回到主窗口立刻收起，切到后台且正在播放时再浮现。
  mainWindow.on('focus', () => hideIsland());
  mainWindow.on('show', () => hideIsland());
  mainWindow.on('restore', () => hideIsland());
  mainWindow.on('blur', () => syncIsland());
  mainWindow.on('minimize', () => syncIsland());
  mainWindow.on('hide', () => syncIsland());
  return mainWindow;
}

ipcMain.handle('set-fullscreen', (event, on) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return false;
  win.setFullScreen(Boolean(on));
  return win.isFullScreen();
});

function behaviorFile() {
  return path.join(app.getPath('userData'), 'close-behavior.json');
}

function readBehavior() {
  try {
    const saved = JSON.parse(fs.readFileSync(behaviorFile(), 'utf8'));
    return saved.mode === 'quit' ? 'quit' : saved.mode === 'tray' ? 'tray' : null;
  } catch {
    return null;
  }
}

function writeBehavior(mode) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(behaviorFile(), JSON.stringify({ mode }));
}

function trayIcon() {
  const kind = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  const size = 16;
  const file = path.join(__dirname, 'tray', `tray-${kind}-${size}.png`);
  const image = nativeImage.createFromPath(file);
  image.setTemplateImage(false);
  return image.isEmpty() ? nativeImage.createFromPath(windowIcon()) : image;
}

function clipTitle(text) {
  const value = text || APP_TITLE;
  return value.length > 24 ? `${value.slice(0, 24)}…` : value;
}

function refreshTray() {
  if (!tray) return;
  const title = nowPlaying ? clipTitle(nowPlaying.title) : '没有正在播放的歌';
  const playing = Boolean(nowPlaying?.playing);
  tray.setImage(trayIcon());
  tray.setToolTip(nowPlaying ? `${nowPlaying.title} - ${nowPlaying.artist}` : APP_TITLE);
  const menu = Menu.buildFromTemplate([
    { label: title, enabled: false },
    { type: 'separator' },
    { label: playing ? '暂停' : '播放', click: () => sendCommand('toggle') },
    { label: '上一首', click: () => sendCommand('prev') },
    { label: '下一首', click: () => sendCommand('next') },
    { type: 'separator' },
    { label: '显示主窗口', click: () => showMain() },
    { label: islandEnabled ? '关闭灵动岛' : '开启灵动岛', click: () => setIslandEnabled(!islandEnabled) },
    { label: '管理后台', click: () => openAdmin() },
    { type: 'separator' },
    { label: '退出', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
  if (mainWindow && !mainWindow.isDestroyed()) {
    const buttons = [
      { tooltip: '上一首', icon: trayIcon(), click: () => sendCommand('prev') },
      { tooltip: playing ? '暂停' : '播放', icon: trayIcon(), click: () => sendCommand('toggle') },
      { tooltip: '下一首', icon: trayIcon(), click: () => sendCommand('next') },
    ];
    if (process.platform === 'win32') {
      try { mainWindow.setThumbarButtons(buttons); } catch { /* 只有 Windows 任务栏需要这组按钮。 */ }
    }
  }
}

function sendCommand(command) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('playback-command', command);
}

function islandFile() {
  return path.join(app.getPath('userData'), 'island.json');
}

function readIslandConfig() {
  try {
    const data = JSON.parse(fs.readFileSync(islandFile(), 'utf8'));
    return {
      enabled: data.enabled !== false,
      x: Number.isFinite(data.x) ? data.x : null,
      y: Number.isFinite(data.y) ? data.y : null,
    };
  } catch {
    // 还没有 island.json 时默认开启灵动岛（仅在后台播放时出现）。
    return { enabled: true, x: null, y: null };
  }
}

function readIsland() {
  return readIslandConfig().enabled;
}

function writeIsland(enabled) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  const data = { enabled: Boolean(enabled) };
  if (islandAnchor) {
    data.x = Math.round(islandAnchor.cx);
    data.y = Math.round(islandAnchor.top);
  }
  fs.writeFileSync(islandFile(), JSON.stringify(data));
}

const ISLAND_SIZES = {
  compact: [176, 38],
  lyric: [288, 38],
  toast: [306, 46],
  expanded: [368, 180],
};
const ISLAND_PAD_X = 36;
const ISLAND_PAD_TOP = 22;
const ISLAND_PAD_BOTTOM = 44;

function defaultIslandAnchor() {
  const area = screen.getPrimaryDisplay().workArea;
  return { cx: area.x + area.width / 2, top: area.y + 10 };
}

function clampIslandAnchor(anchor, mode) {
  const size = ISLAND_SIZES[mode] || ISLAND_SIZES.compact;
  const display = screen.getDisplayNearestPoint({ x: Math.round(anchor.cx), y: Math.round(anchor.top) });
  const area = display.workArea;
  const half = size[0] / 2;
  return {
    cx: Math.max(area.x + half, Math.min(area.x + area.width - half, anchor.cx)),
    top: Math.max(area.y, Math.min(area.y + area.height - size[1], anchor.top)),
  };
}

function islandBounds(mode) {
  const size = ISLAND_SIZES[mode] || ISLAND_SIZES.compact;
  if (!islandAnchor) islandAnchor = defaultIslandAnchor();
  islandAnchor = clampIslandAnchor(islandAnchor, mode);
  return {
    width: size[0] + ISLAND_PAD_X * 2,
    height: size[1] + ISLAND_PAD_TOP + ISLAND_PAD_BOTTOM,
    x: Math.round(islandAnchor.cx - size[0] / 2 - ISLAND_PAD_X),
    y: Math.round(islandAnchor.top - ISLAND_PAD_TOP),
  };
}

function pushIslandState() {
  if (!islandWindow || islandWindow.isDestroyed()) return;
  islandWindow.webContents.send('island-state', nowPlaying);
}

function hideIsland() {
  islandShown = false;
  if (islandWindow && !islandWindow.isDestroyed() && islandWindow.isVisible()) {
    islandWindow.hide();
    islandWindow.webContents.send('island-visibility', false);
  }
}

/** 主窗口最小化、隐藏到托盘或失去焦点时视为后台。 */
function isMainWindowInBackground() {
  if (!mainWindow || mainWindow.isDestroyed()) return true;
  if (mainWindow.isMinimized()) return true;
  if (!mainWindow.isVisible()) return true;
  return !mainWindow.isFocused();
}

function syncIsland() {
  const shouldShow = Boolean(islandEnabled && nowPlaying && nowPlaying.playing && serverPort && isMainWindowInBackground());
  if (!shouldShow) {
    hideIsland();
    return;
  }
  try {
    if (!islandWindow || islandWindow.isDestroyed()) {
      islandMode = 'compact';
      islandWindow = new BrowserWindow({
        ...islandBounds('compact'),
        frame: false,
        transparent: true,
        alwaysOnTop: true,
        skipTaskbar: true,
        resizable: false,
        maximizable: false,
        minimizable: false,
        fullscreenable: false,
        hasShadow: false,
        show: false,
        focusable: false,
        backgroundColor: '#00000000',
        webPreferences: {
          preload: path.join(__dirname, 'island-preload.cjs'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: false,
          backgroundThrottling: false,
        },
      });
      // BIB-38 · 默认穿透透明边距，指针进入胶囊本体时由 island.html 关闭穿透
      islandWindow.setIgnoreMouseEvents(true, { forward: true });
      islandWindow.setAlwaysOnTop(true, 'screen-saver');
      islandWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      islandWindow.webContents.setBackgroundThrottling(false);
      islandWindow.on('closed', () => { islandWindow = null; islandShown = false; });
      islandWindow.webContents.on('did-finish-load', () => {
        pushIslandState();
        if (islandWindow && !islandWindow.isDestroyed()) islandWindow.webContents.send('island-visibility', islandShown);
      });
      void islandWindow.loadURL(`http://127.0.0.1:${serverPort}/island.html`);
    }
    if (!islandShown) {
      islandMode = 'compact';
      islandWindow.setBounds(islandBounds('compact'));
      islandWindow.showInactive();
      islandShown = true;
      islandWindow.webContents.send('island-visibility', true);
    }
    pushIslandState();
  } catch (error) {
    writeLog(`灵动岛没有打开：${error instanceof Error ? error.message : error}`);
  }
}

function setIslandEnabled(enabled) {
  islandEnabled = Boolean(enabled);
  writeIsland(islandEnabled);
  refreshTray();
  syncIsland();
  return islandEnabled;
}

function showMain() {
  const win = openWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function openAdmin() {
  showMain();
  if (!serverPort || !mainWindow) return;
  const tokenPath = path.join(process.env.DATA_DIR || app.getPath('userData'), 'admin.token');
  let token = '';
  try { token = fs.readFileSync(tokenPath, 'utf8').trim(); } catch { token = ''; }
  void mainWindow.loadURL(`http://127.0.0.1:${serverPort}/admin${token ? `?token=${token}` : ''}`);
}

function installTray() {
  if (tray) return;
  try {
  tray = new Tray(trayIcon());
  tray.on('click', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isVisible()) mainWindow.hide();
    else showMain();
  });
  nativeTheme.on('updated', refreshTray);
  refreshTray();
  } catch (error) {
    writeLog(`托盘没有装上：${error instanceof Error ? error.message : error}`);
  }
}

function attachClose(win) {
  win.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    const mode = readBehavior();
    if (mode === 'quit') {
      quitting = true;
      app.quit();
      return;
    }
    if (mode === 'tray') {
      win.hide();
      return;
    }
    win.webContents.send('close-prompt');
  });
}

ipcMain.handle('pick-folder', async () => {
  const result = await dialog.showOpenDialog({
    title: '选择音乐文件夹',
    properties: ['openDirectory'],
  });
  if (result.canceled) return null;
  return result.filePaths[0] || null;
});

ipcMain.handle('choose-close', (_event, action, remember) => {
  if (remember) writeBehavior(action === 'quit' ? 'quit' : 'tray');
  if (action === 'quit') {
    quitting = true;
    app.quit();
    return;
  }
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
});

ipcMain.handle('get-close-behavior', () => readBehavior() || 'tray');
ipcMain.handle('set-close-behavior', (_event, mode) => {
  writeBehavior(mode === 'quit' ? 'quit' : 'tray');
});
ipcMain.handle('open-external', (_event, url) => {
  if (typeof url === 'string' && /^https?:\/\//.test(url)) void shell.openExternal(url);
});
ipcMain.handle('show-item', (_event, file) => {
  if (typeof file === 'string' && file && !file.includes('\0')) shell.showItemInFolder(file);
});
ipcMain.on('now-playing', (_event, state) => {
  nowPlaying = state;
  refreshTray();
  syncIsland();
});
ipcMain.handle('island-get', () => islandEnabled);
ipcMain.handle('island-set', (_event, on) => setIslandEnabled(on));
ipcMain.on('island-command', (_event, command) => {
  const type = typeof command === 'string' ? command : command && command.type;
  if (type === 'toggle' || type === 'next' || type === 'prev') {
    sendCommand(type);
    return;
  }
  if (type === 'openMain') {
    showMain();
    hideIsland();
    return;
  }
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (type === 'seek' && Number.isFinite(Number(command.time))) {
    mainWindow.webContents.send('playback-command', { type: 'seek', time: Number(command.time) });
  } else if (type === 'volume' && Number.isFinite(Number(command.volume))) {
    mainWindow.webContents.send('playback-command', { type: 'volume', volume: Math.max(0, Math.min(1, Number(command.volume))) });
  } else if (type === 'like') {
    mainWindow.webContents.send('playback-command', { type: 'like' });
  }
});
ipcMain.on('island-resize', (_event, mode) => {
  if (!islandWindow || islandWindow.isDestroyed()) return;
  islandMode = typeof mode === 'string' && ISLAND_SIZES[mode] ? mode : (mode ? 'expanded' : 'compact');
  islandWindow.setBounds(islandBounds(islandMode));
});
ipcMain.on('island-move', (_event, delta) => {
  if (!islandWindow || islandWindow.isDestroyed() || !delta) return;
  const dx = Number(delta.dx) || 0;
  const dy = Number(delta.dy) || 0;
  if (!islandAnchor) islandAnchor = defaultIslandAnchor();
  islandAnchor = clampIslandAnchor({ cx: islandAnchor.cx + dx, top: islandAnchor.top + dy }, islandMode);
  islandWindow.setBounds(islandBounds(islandMode));
});
ipcMain.on('island-click-through', (_event, ignore) => {
  if (!islandWindow || islandWindow.isDestroyed()) return;
  if (ignore) islandWindow.setIgnoreMouseEvents(true, { forward: true });
  else islandWindow.setIgnoreMouseEvents(false);
});
ipcMain.on('island-save-position', () => {
  writeIsland(islandEnabled);
});

async function boot() {
  const window = openWindow();
  attachClose(window);
  installTray();
  await window.loadURL(splashHtml());
  if (process.env.FEIMAO_BOOT_FAIL === '1') {
    throw new Error('冒烟测试：故意让启动失败，用来确认会弹出错误窗口。');
  }
  const port = await choosePort(Number(process.env.PORT) || START_PORT);
  process.env.FEIMAO_DESKTOP = '1';
  if (isLinux) {
    // 曲库数据库等数据放在 XDG 数据目录 ~/.local/share/Afterglow，配置仍在 ~/.config/Afterglow。
    const dataDir = linuxDataDir();
    fs.mkdirSync(dataDir, { recursive: true });
    process.env.DATA_DIR = dataDir;
  } else {
    process.env.DATA_DIR = app.getPath('userData');
  }
  process.env.HOST = '0.0.0.0';
  process.env.PORT = String(port);
  serverPort = port;
  process.env.FEIMAO_CLIENT_DIST = app.isPackaged
    ? path.join(process.resourcesPath, 'client-dist')
    : path.join(__dirname, '..', 'client', 'dist');
  process.env.FEIMAO_APP_ROOT = path.join(__dirname, '..');
  writeLog(`准备在 127.0.0.1:${port} 启动服务`);
  require(path.join(__dirname, '..', 'dist-server', 'index.cjs'));
  await waitForServer(port);
  writeLog(`服务已就绪：127.0.0.1:${port}`);
  await window.loadURL(`http://127.0.0.1:${port}/`);
  const islandConfig = readIslandConfig();
  islandEnabled = islandConfig.enabled;
  if (islandConfig.x !== null && islandConfig.y !== null) islandAnchor = { cx: islandConfig.x, top: islandConfig.y };
  refreshTray();
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.exit(0);
} else {
  app.on('second-instance', () => {
    showMain();
  });
  if (isLinux) {
    // 从终端或会话注销收到 SIGTERM/SIGINT 时走正常退出流程，随后进程结束，内置服务随之关闭。
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
      process.on(signal, () => {
        quitting = true;
        app.quit();
        setTimeout(() => app.exit(0), 3000).unref();
      });
    }
  }
  app.on('before-quit', () => {
    quitting = true;
    writeLog('正在退出，内置服务随主进程关闭');

    hideIsland();
    if (nowPlaying?.playing) sendCommand('toggle');
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app.whenReady().then(() => boot()).catch((error) => reportFailure(error));
}
