'use strict';

const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, ipcMain, shell, clipboard, dialog, Notification, nativeTheme, safeStorage, screen, protocol, net } = require('electron');
const { Store } = require('./store');
const { Service } = require('./service');
const { buildMenu } = require('./menu');

const isDev = process.argv.includes('--dev') || !app.isPackaged;

app.setName('Cipi');

// The interface is served from app://cipi/ rather than file://: a standard,
// secure origin for ES modules, localStorage and the Content-Security-Policy.
const RENDERER = path.join(__dirname, '..', 'renderer');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

function serveRenderer() {
  protocol.handle('app', (request) => {
    const { pathname } = new URL(request.url);
    const file = path.normalize(path.join(RENDERER, decodeURIComponent(pathname === '/' ? '/index.html' : pathname)));
    if (!file.startsWith(RENDERER + path.sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
}
if (process.platform === 'darwin') app.setAboutPanelOptions({ applicationName: 'Cipi', copyright: '© Cipi — cipi.sh', website: 'https://cipi.sh' });

/** @type {BrowserWindow|null} */
let win = null;
/** @type {Store} */
let store;
/** @type {Service} */
let service;
let pendingRoute = null;

// One window, one app: a second launch (or a cipi:// link) focuses this one.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const link = argv.find((a) => a.startsWith('cipi://'));
    if (link) openLink(link);
    focusWindow();
  });
}

app.on('open-url', (event, url) => {
  event.preventDefault();
  openLink(url);
});

/** cipi://apps, cipi://servers/2 … → the matching page. */
function openLink(url) {
  const route = '#/' + String(url).replace(/^cipi:\/\/\/?/, '').replace(/^#?\/?/, '');
  if (win) {
    win.webContents.send('navigate', route);
    focusWindow();
  } else {
    pendingRoute = route;
  }
}

function focusWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** Tokens are encrypted with a key kept in the macOS Keychain (Electron safeStorage). */
function keychainCipher() {
  return {
    label: 'keychain',
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (plain) => {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Keychain encryption is not available on this Mac.');
      return safeStorage.encryptString(String(plain)).toString('base64');
    },
    decrypt: (stored) => safeStorage.decryptString(Buffer.from(String(stored), 'base64')),
  };
}

// ── Window ───────────────────────────────────────────────────────────

const windowStateFile = () => path.join(app.getPath('userData'), 'window-state.json');

function loadWindowState() {
  try {
    const state = JSON.parse(fs.readFileSync(windowStateFile(), 'utf8'));
    const visible = screen.getAllDisplays().some((d) => {
      const b = d.workArea;
      return state.x >= b.x - 50 && state.y >= b.y - 50 && state.x < b.x + b.width && state.y < b.y + b.height;
    });
    return visible ? state : { width: state.width, height: state.height };
  } catch {
    return { width: 1320, height: 860 };
  }
}

function saveWindowState() {
  if (!win || win.isDestroyed() || win.isFullScreen()) return;
  try {
    fs.writeFileSync(windowStateFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() }));
  } catch {
    // not worth an error
  }
}

function createWindow() {
  const state = loadWindowState();
  const dark = nativeTheme.shouldUseDarkColors;

  win = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width || 1320,
    height: state.height || 860,
    minWidth: 980,
    minHeight: 620,
    show: false,
    title: 'Cipi',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 20 },
    backgroundColor: dark ? '#0c0d10' : '#f4f6f9',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: true,
    },
  });

  if (state.maximized) win.maximize();

  win.loadURL('app://cipi/index.html' + (pendingRoute || ''));
  pendingRoute = null;

  win.once('ready-to-show', () => win.show());
  win.on('close', saveWindowState);
  win.on('closed', () => {
    win = null;
  });
  win.on('focus', () => win.webContents.send('window-focus', true));
  win.on('blur', () => win && win.webContents.send('window-focus', false));

  // Links to the outside world open in the default browser; the window itself never navigates away.
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('app://cipi/')) {
      event.preventDefault();
      openExternal(url);
    }
  });

  buildMenu({ win: () => win, isDev, send: (channel, payload) => win && win.webContents.send(channel, payload), openExternal });
}

function openExternal(url) {
  if (/^https?:\/\//i.test(String(url))) shell.openExternal(url);
}

// ── IPC ──────────────────────────────────────────────────────────────

function registerIpc() {
  for (const [channel, handler] of Object.entries(service.handlers())) {
    ipcMain.handle(channel, (_event, args) => handler(args || {}));
  }

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    platform: process.platform,
    arch: process.arch,
    encryption: safeStorage.isEncryptionAvailable() ? 'keychain' : 'unavailable',
    dataPath: app.getPath('userData'),
    isDev,
  }));

  ipcMain.handle('shell:open', (_e, { url }) => openExternal(url));
  ipcMain.handle('clipboard:write', (_e, { text }) => clipboard.writeText(String(text ?? '')));

  ipcMain.handle('dialog:confirm', async (_e, { message, detail, label, danger }) => {
    const { response } = await dialog.showMessageBox(win, {
      type: danger ? 'warning' : 'question',
      message: String(message || 'Are you sure?'),
      detail: detail ? String(detail) : undefined,
      buttons: [String(label || 'Continue'), 'Cancel'],
      defaultId: danger ? 1 : 0,
      cancelId: 1,
      noLink: true,
    });
    return response === 0;
  });

  ipcMain.handle('dialog:open-dump', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Choose a database dump',
      buttonLabel: 'Choose',
      properties: ['openFile'],
      filters: [{ name: 'SQL dumps', extensions: ['sql', 'gz'] }],
    });
    if (canceled || !filePaths[0]) return null;
    const file = filePaths[0];
    return { path: file, name: path.basename(file), size: fs.statSync(file).size };
  });

  ipcMain.handle('dialog:export-connections', async () => {
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Export connections',
      defaultPath: 'cipi-connections.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePath) return false;
    fs.writeFileSync(filePath, JSON.stringify({ cipi: 'connections', version: 1, servers: store.exportConnections() }, null, 2));
    return true;
  });

  ipcMain.handle('dialog:import-connections', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Import connections',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePaths[0]) return null;
    try {
      const data = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
      return service.importServers(Array.isArray(data) ? data : data.servers);
    } catch (e) {
      return { added: 0, error: 'Not a connections file: ' + e.message };
    }
  });

  ipcMain.handle('notify', (_e, { title, body, force }) => {
    if (!store.settings().notifyJobs || !Notification.isSupported()) return false;
    if (!force && win && win.isFocused()) return false;
    const n = new Notification({ title: String(title || 'Cipi'), body: String(body || ''), silent: false });
    n.on('click', focusWindow);
    n.show();
    return true;
  });

  ipcMain.handle('badge', (_e, { count }) => {
    if (process.platform === 'darwin' && app.dock) app.dock.setBadge(count > 0 ? String(count) : '');
    return true;
  });

  ipcMain.handle('theme:set', (_e, { theme }) => {
    nativeTheme.themeSource = ['light', 'dark'].includes(theme) ? theme : 'system';
    return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  });
}

// ── Lifecycle ────────────────────────────────────────────────────────

app.whenReady().then(() => {
  serveRenderer();
  store = new Store(app.getPath('userData'), keychainCipher());
  service = new Service(store, { emit: (channel, payload) => win && !win.isDestroyed() && win.webContents.send(channel, payload) });
  nativeTheme.themeSource = ['light', 'dark'].includes(store.settings().theme) ? store.settings().theme : 'system';
  registerIpc();
  createWindow();

  nativeTheme.on('updated', () => win && win.webContents.send('system-theme', nativeTheme.shouldUseDarkColors ? 'dark' : 'light'));

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else focusWindow();
  });
});

app.on('window-all-closed', () => {
  // A Mac app stays in the Dock with no window open.
  if (process.platform !== 'darwin') app.quit();
});

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault());
});
