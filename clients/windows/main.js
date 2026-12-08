'use strict';

const { app, BrowserWindow, Menu, ipcMain, shell, session, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_DOWNLOAD_DIR = path.join(app.getPath('downloads'), 'MusicDL');
const DEFAULT_SERVER_URL = 'http://139.196.167.38:8765/';
let mainWindow = null;
let connectedOrigin = null;
let downloadDir = DEFAULT_DOWNLOAD_DIR;
const pendingDownloads = [];

async function injectBundledUi() {
  if (!mainWindow || !connectedOrigin) return;
  let current;
  try { current = new URL(mainWindow.webContents.getURL()); } catch { return; }
  if (current.origin !== connectedOrigin) return;

  const uiDir = path.join(__dirname, 'ui');
  const indexHtml = fs.readFileSync(path.join(uiDir, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(uiDir, 'style.css'), 'utf8');
  const appJs = fs.readFileSync(path.join(uiDir, 'app.js'), 'utf8');
  const bodyMatch = indexHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const body = (bodyMatch ? bodyMatch[1] : '').replace(/<script[\s\S]*?<\/script>/gi, '');
  const payload = JSON.stringify({ body, css, js: appJs });
  await mainWindow.webContents.executeJavaScript(`
    (() => {
      const payload = ${payload};
      document.querySelectorAll('link[rel="stylesheet"], script[src]').forEach((node) => node.remove());
      document.body.innerHTML = payload.body;
      const previous = document.getElementById('musicdl-bundled-style');
      if (previous) previous.remove();
      const style = document.createElement('style');
      style.id = 'musicdl-bundled-style';
      style.textContent = payload.css;
      document.head.appendChild(style);
      const script = document.createElement('script');
      script.textContent = payload.js;
      document.body.appendChild(script);
    })();
  `);
}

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
  const config = readConfig();
  config.serverUrl = serverUrl;
  saveConfig(config);
  connectedOrigin = parsed.origin;
  await mainWindow.loadURL(serverUrl);
}

async function chooseDownloadDir() {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择 MusicDL 下载目录',
    defaultPath: downloadDir,
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || !result.filePaths.length) return downloadDir;
  downloadDir = result.filePaths[0];
  const config = readConfig();
  config.downloadDir = downloadDir;
  saveConfig(config);
  return downloadDir;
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

  mainWindow.webContents.on('did-finish-load', () => {
    injectBundledUi().catch(() => {});
  });

  mainWindow.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(false);
  });

  mainWindow.webContents.session.on('will-download', (_event, item) => {
    const meta = pendingDownloads.shift() || {};
    fs.mkdirSync(downloadDir, { recursive: true });
    const requestedName = meta.filename || item.getFilename();
    const safeName = path.basename(requestedName).replace(/[<>:"/\\|?*]/g, '_');
    item.setSavePath(path.join(downloadDir, safeName));
    mainWindow?.webContents.send('downloads:event', {
      taskId: meta.taskId,
      trackIndex: meta.trackIndex,
      state: 'downloading',
      filename: safeName,
      received: 0,
      total: item.getTotalBytes(),
    });
    item.on('updated', (_e, state) => {
      if (state === 'progressing' && item.getTotalBytes() > 0) {
        mainWindow?.setProgressBar(item.getReceivedBytes() / item.getTotalBytes());
        mainWindow?.webContents.send('downloads:event', {
          taskId: meta.taskId,
          trackIndex: meta.trackIndex,
          state: 'downloading',
          filename: safeName,
          received: item.getReceivedBytes(),
          total: item.getTotalBytes(),
        });
      }
    });
    item.once('done', (_e, state) => {
      mainWindow?.setProgressBar(-1);
      mainWindow?.webContents.send('downloads:event', {
        taskId: meta.taskId,
        trackIndex: meta.trackIndex,
        state: state === 'completed' ? 'completed' : 'failed',
        filename: safeName,
      });
      if (state === 'completed') {
        mainWindow?.webContents.executeJavaScript(
          `window.dispatchEvent(new CustomEvent('musicdl-download-complete'))`
        ).catch(() => {});
      }
    });
  });

  const config = readConfig();
  downloadDir = config.downloadDir || DEFAULT_DOWNLOAD_DIR;
  const configUrl = config.serverUrl || DEFAULT_SERVER_URL;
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
            fs.mkdirSync(downloadDir, { recursive: true });
            shell.openPath(downloadDir);
          },
        },
        {
          label: '选择下载目录…',
          click: chooseDownloadDir,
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
  fs.mkdirSync(downloadDir, { recursive: true });
  return shell.openPath(downloadDir);
});
ipcMain.handle('downloads:choose', chooseDownloadDir);
ipcMain.handle('downloads:start', async (_event, payload) => {
  const url = String(payload && payload.url || '');
  const parsed = new URL(url);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('不支持的下载地址');
  }
  pendingDownloads.push({
    taskId: String(payload.taskId || ''),
    trackIndex: Number(payload.trackIndex || 0),
    filename: String(payload.filename || parsed.pathname.split('/').pop() || 'track.mp3'),
  });
  mainWindow.webContents.session.downloadURL(parsed.toString());
  return { ok: true };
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
