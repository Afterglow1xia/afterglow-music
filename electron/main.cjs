/** 飞猫音乐桌面版。窗口里打开本机服务，不显示命令行。 */

const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage, nativeTheme, shell } = require('electron');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const START_PORT = 41234;
let mainWindow = null;
let tray = null;
let failed = false;
let quitting = false;
let nowPlaying = null;
let serverPort = 0;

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
      '飞猫音乐没有启动',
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
<html lang="zh-CN"><head><meta charset="utf-8"><title>飞猫音乐</title>
<style>
  html,body{margin:0;height:100%;background:${background};color:#0f2626;font-family:"Segoe UI","Microsoft YaHei",sans-serif}
  body{display:grid;place-items:center}
  h1{margin:0;font-size:28px;font-weight:600}
  p{margin:12px 0 0;color:#526b6a;font-size:15px}
</style></head>
<body><div><h1>飞猫音乐</h1><p>正在启动…</p></div></body></html>`)}`;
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
    title: '飞猫音乐',
    backgroundColor: acrylic ? '#00000000' : '#bfe8e2',
    ...(acrylic ? { backgroundMaterial: 'acrylic' } : {}),
    show: true,
    icon: path.join(__dirname, 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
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
  return image.isEmpty() ? nativeImage.createFromPath(path.join(__dirname, 'icon.ico')) : image;
}

function clipTitle(text) {
  const value = text || '飞猫音乐';
  return value.length > 24 ? `${value.slice(0, 24)}…` : value;
}

function refreshTray() {
  if (!tray) return;
  const title = nowPlaying ? clipTitle(nowPlaying.title) : '没有正在播放的歌';
  const playing = Boolean(nowPlaying?.playing);
  tray.setImage(trayIcon());
  tray.setToolTip(nowPlaying ? `${nowPlaying.title} - ${nowPlaying.artist}` : '飞猫音乐');
  const menu = Menu.buildFromTemplate([
    { label: title, enabled: false },
    { type: 'separator' },
    { label: playing ? '暂停' : '播放', click: () => sendCommand('toggle') },
    { label: '上一首', click: () => sendCommand('prev') },
    { label: '下一首', click: () => sendCommand('next') },
    { type: 'separator' },
    { label: '显示主窗口', click: () => showMain() },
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
  process.env.DATA_DIR = app.getPath('userData');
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
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.exit(0);
} else {
  app.on('second-instance', () => {
    showMain();
  });
  app.on('before-quit', () => {
    quitting = true;
    if (nowPlaying?.playing) sendCommand('toggle');
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app.whenReady().then(() => boot()).catch((error) => reportFailure(error));
}
