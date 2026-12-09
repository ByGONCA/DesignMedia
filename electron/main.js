const { app, BrowserWindow, ipcMain, shell, nativeImage } = require('electron');
const path = require('path');

// Keep Electron cache inside userData (packaged) or ./data/electron-cache (dev)
const defaultDataDir = app.isPackaged
  ? path.join(app.getPath('appData'), 'DesignMedia')
  : path.join(process.cwd(), 'data');
if (!process.env.DESIGNMEDIA_DATA_DIR) {
  process.env.DESIGNMEDIA_DATA_DIR = defaultDataDir;
}
app.setPath('userData', path.join(process.env.DESIGNMEDIA_DATA_DIR, 'electron-cache'));

// Reduce Electron/Chromium background RAM & CPU overhead
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');

let mainWindow = null;

function getAppIcon() {
  const iconFile = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  const img = nativeImage.createFromPath(path.join(__dirname, iconFile));
  return img.isEmpty() ? path.join(__dirname, 'icon.png') : img;
}

function createWindow() {
  const appIcon = getAppIcon();
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 960,
    minHeight: 620,
    frame: false,
    backgroundColor: '#141414',
    title: 'DesignMedia',
    icon: appIcon,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (process.platform === 'win32' && typeof appIcon !== 'string') {
      mainWindow.setIcon(appIcon);
    }
    mainWindow.show();
  });

  const PORT = process.env.PORT || 3847;
  const appOrigins = new Set([
    `http://127.0.0.1:${PORT}`,
    `http://localhost:${PORT}`,
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ]);

  // Open external links in the user's default browser; deny all unsafe schemes
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        if (!appOrigins.has(parsed.origin)) {
          shell.openExternal(url);
        }
      }
    } catch {
      // ignore invalid URL
    }
    return { action: 'deny' };
  });

  // Prevent main window from navigating away from the local app
  mainWindow.webContents.on('will-navigate', (event, url) => {
    try {
      const parsed = new URL(url);
      if (appOrigins.has(parsed.origin)) return;
      event.preventDefault();
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        shell.openExternal(url);
      }
    } catch {
      event.preventDefault();
    }
  });

  const isDev = process.env.KURO_DEV === '1' || process.argv.includes('--dev');
  const targetUrl = isDev ? 'http://localhost:5173' : `http://127.0.0.1:${PORT}`;
  const loadApp = (retries = 0) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.loadURL(targetUrl).catch(() => {
      if (retries < 30) setTimeout(() => loadApp(retries + 1), 250);
    });
  };
  loadApp();
}

let backendHandle = null;

app.whenReady().then(() => {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.designmedia.app');
  }
  // Expose low-RAM offscreen Chromium scraper for JS/SPA sites (e.g. affectui.com)
  const { scrapeSiteWithBrowser } = require('./browserScraper');
  global.designmediaBrowserScrape = scrapeSiteWithBrowser;

  // Start local backend in the exact same Node process (lowest RAM/CPU)
  backendHandle = require('../server/index.js');
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  try {
    backendHandle?.gracefulFlush?.();
    backendHandle?.server?.close?.();
  } catch {
    // ignore
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.on('window:minimize', () => mainWindow?.minimize());
ipcMain.on('window:maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on('window:close', () => mainWindow?.close());
