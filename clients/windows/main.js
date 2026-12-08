'use strict';

const { app, BrowserWindow, Menu, ipcMain, shell, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_DOWNLOAD_DIR = path.join(app.getPath('downloads'), 'MusicDL');
const DEFAULT_SERVER_URL = 'http://139.196.167.38:8765/';
let mainWindow = null;
let connectedOrigin = null;

function configPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), 'utf8'));
  } catch {
    return {};
  }
}

function normalizeServerUrl(raw) {
  let value = String(raw || '').trim();
  if (!value) throw new Error('请输入服务器地址');
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('服务器地址格式不正确');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('只支持 HTTP 或 HTTPS');
  }
  parsed.hash = '';
  return parsed.toString();
}

function saveConfig(config) {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(config, null, 2), { mode: 0o600 });
}

function showConfig() {
  connectedOrigin = null;
  if (mainWindow) mainWindow.loadFile(path.join(__dirname, 'config.html'));
}

async function connect(rawUrl) {
  const serverUrl = normalizeServerUrl(rawUrl);
  const parsed = new URL(serverUrl);
  saveConfig({ serverUrl });
  connectedOrigin = parsed.origin;
  await mainWindow.loadURL(serverUrl);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    show: false,
    backgroundColor: '#14121e',
    icon: path.join(__dirname, 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => { mainWindow = null; });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const target = new URL(targetUrl);
    if (target.protocol === 'file:') return;
    if (connectedOrigin && target.origin === connectedOrigin) return;
    event.preventDefault();
    if (target.protocol === 'http:' || target.protocol === 'https:') {
      shell.openExternal(targetUrl);
    }
  });

  mainWindow.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(false);
  });

  mainWindow.webContents.session.on('will-download', (_event, item) => {
    fs.mkdirSync(DEFAULT_DOWNLOAD_DIR, { recursive: true });
    const safeName = path.basename(item.getFilename()).replace(/[<>:"/\\|?*]/g, '_');
    item.setSavePath(path.join(DEFAULT_DOWNLOAD_DIR, safeName));
    item.on('updated', (_e, state) => {
      if (state === 'progressing' && item.getTotalBytes() > 0) {
        mainWindow?.setProgressBar(item.getReceivedBytes() / item.getTotalBytes());
      }
    });
    item.once('done', (_e, state) => {
      mainWindow?.setProgressBar(-1);
      if (state === 'completed') {
        mainWindow?.webContents.executeJavaScript(
          `window.dispatchEvent(new CustomEvent('musicdl-download-complete'))`
        ).catch(() => {});
      }
    });
  });

  const configUrl = readConfig().serverUrl || DEFAULT_SERVER_URL;
  connect(configUrl).catch(showConfig);
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'MusicDL',
      submenu: [
        {
          label: '服务器设置',
          accelerator: 'CmdOrCtrl+,',
          click: showConfig,
        },
        { type: 'separator' },
        {
          label: '打开下载目录',
          click: () => {
            fs.mkdirSync(DEFAULT_DOWNLOAD_DIR, { recursive: true });
            shell.openPath(DEFAULT_DOWNLOAD_DIR);
          },
        },
        { type: 'separator' },
        { role: 'quit', label: '退出' },
      ],
    },
    {
      label: '查看',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'forceReload', label: '强制刷新' },
        { type: 'separator' },
        { role: 'resetZoom', label: '默认缩放' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
      ],
    },
  ]));
}

ipcMain.handle('config:get', () => readConfig());
ipcMain.handle('config:connect', async (_event, url) => {
  await connect(url);
  return { ok: true };
});
ipcMain.handle('config:open-downloads', () => {
  fs.mkdirSync(DEFAULT_DOWNLOAD_DIR, { recursive: true });
  return shell.openPath(DEFAULT_DOWNLOAD_DIR);
});

app.whenReady().then(() => {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({ responseHeaders: details.responseHeaders });
  });
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
