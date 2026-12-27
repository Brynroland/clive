const {
  app,
  BrowserWindow,
  Menu,
  desktopCapturer,
  dialog,
  ipcMain,
  screen,
  session,
  safeStorage,
  shell,
} = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

const APP_NAME = 'Brynetic Church Live';
const DEFAULT_PORT = 3847;
const ALLOWED_OUTPUT_MODES = new Set(['pgm', 'projector', 'overlays', 'clean']);
const TIKTOK_CREDENTIALS_FILE = 'tiktok-stream-credentials.enc';
const PGM_RTMP_CREDENTIALS_FILE = 'pgm-rtmp-credentials.enc';
const PGM_SRT_CREDENTIALS_FILE = 'pgm-srt-credentials.enc';
const RECORDING_FOLDER_FILE = 'recording-folder.json';
let selectedDisplaySourceId = null;

/** @type {BrowserWindow | null} */
let mainWindow = null;
/** @type {Map<string, BrowserWindow>} */
const outputWindows = new Map();
/** @type {import('node:child_process').ChildProcess | null} */
let serverProcess = null;
let serverPort = DEFAULT_PORT;
let localOrigin = `http://127.0.0.1:${DEFAULT_PORT}`;
let recordingsDir = '';
let selectedRecordingFolderPath = '';
let isQuitting = false;

// Ensure Windows taskbar grouping and notifications show the proper app name.
app.setName(APP_NAME);
if (process.platform === 'win32') {
  app.setAppUserModelId('com.brynetic.churchlive');
}

// Single-instance lock so launching the shortcut twice focuses the live studio.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function getIconPath() {
  const candidates = [
    path.join(__dirname, '..', 'build', 'icon.ico'),
    path.join(__dirname, '..', 'build', 'icon.png'),
    path.join(__dirname, '..', 'public', 'icon.png'),
    path.join(process.resourcesPath || '', 'icon.ico'),
  ];
  return candidates.find((p) => p && fs.existsSync(p));
}

function resolveBinaryPath(baseName) {
  const exeName = process.platform === 'win32' ? `${baseName}.exe` : baseName;
  const candidates = [
    path.join(process.resourcesPath || '', 'bin', exeName),
    path.join(__dirname, '..', 'bin', exeName),
    path.join(path.dirname(app.getPath('exe')), 'bin', exeName),
  ];
  const bundled = candidates.find((p) => p && fs.existsSync(p));
  return bundled || baseName;
}

function resolveFfmpegPath() {
  return resolveBinaryPath('ffmpeg');
}

function resolveFfprobePath() {
  return resolveBinaryPath('ffprobe');
}

function parseSimpleEnvFile(filePath) {
  const out = {};
  if (!filePath || !fs.existsSync(filePath)) return out;
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (/^[A-Z0-9_]+$/i.test(key)) {
        out[key] = val;
      }
    }
  } catch {
    // ignore malformed optional .env file
  }
  return out;
}

function loadUserEnvOverrides() {
  const userEnvPath = path.join(app.getPath('userData'), '.env');
  const appEnvPath = path.join(__dirname, '..', '.env');
  return {
    ...parseSimpleEnvFile(appEnvPath),
    ...parseSimpleEnvFile(userEnvPath),
  };
}

function findAvailablePort(preferredPort) {
  return new Promise((resolve, reject) => {
    const tester = net.createServer();
    tester.unref();
    tester.on('error', () => {
      const fallback = net.createServer();
      fallback.unref();
      fallback.on('error', reject);
      fallback.listen(0, '127.0.0.1', () => {
        const addr = fallback.address();
        const port = typeof addr === 'object' && addr ? addr.port : preferredPort;
        fallback.close(() => resolve(port));
      });
    });
    tester.listen(preferredPort, '127.0.0.1', () => {
      tester.close(() => resolve(preferredPort));
    });
  });
}

function waitForHealth(url, timeoutMs = 15000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 500) {
          resolve();
        } else if (Date.now() - started >= timeoutMs) {
          reject(new Error(`Server health check returned status ${res.statusCode}`));
        } else {
          setTimeout(attempt, 180);
        }
      });
      req.on('error', () => {
        if (Date.now() - started >= timeoutMs) {
          reject(new Error('Embedded broadcast server did not start in time.'));
        } else {
          setTimeout(attempt, 180);
        }
      });
      req.setTimeout(1500, () => req.destroy());
    };
    attempt();
  });
}

async function startEmbeddedServer() {
  serverPort = await findAvailablePort(DEFAULT_PORT);
  localOrigin = `http://127.0.0.1:${serverPort}`;

  recordingsDir = path.join(app.getPath('documents'), APP_NAME, 'Recordings');
  fs.mkdirSync(recordingsDir, { recursive: true });

  const serverBundlePath = path.join(__dirname, '..', 'dist-electron', 'server.cjs');
  const distDir = path.join(__dirname, '..', 'dist');
  const ffmpegPath = resolveFfmpegPath();
  const ffprobePath = resolveFfprobePath();
  const userEnv = loadUserEnvOverrides();

  if (!fs.existsSync(serverBundlePath)) {
    throw new Error('Desktop server bundle is missing. Run "npm run build:server" first.');
  }

  const env = {
    ...process.env,
    ...userEnv,
    ELECTRON_RUN_AS_NODE: '1',
    NODE_ENV: 'production',
    DESKTOP_MODE: '1',
    HOST: '127.0.0.1',
    PORT: String(serverPort),
    APP_URL: localOrigin,
    APP_DIST_DIR: distDir,
    RECORDINGS_DIR: recordingsDir,
    RECORDING_FOLDER_CONFIG: path.join(app.getPath('userData'), RECORDING_FOLDER_FILE),
    FFMPEG_PATH: ffmpegPath,
    FFPROBE_PATH: ffprobePath,
  };

  serverProcess = spawn(process.execPath, [serverBundlePath], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  serverProcess.stdout?.on('data', (chunk) => {
    process.stdout.write(`[server] ${chunk}`);
  });
  serverProcess.stderr?.on('data', (chunk) => {
    process.stderr.write(`[server:err] ${chunk}`);
  });
  serverProcess.on('exit', (code) => {
    serverProcess = null;
    if (!isQuitting && code && code !== 0) {
      dialog.showErrorBox(
        APP_NAME,
        `The local broadcast engine stopped unexpectedly (exit code ${code}). Please restart the app.`
      );
    }
  });

  await waitForHealth(`${localOrigin}/api/health`);
}

function stopEmbeddedServer() {
  if (!serverProcess) return;
  const proc = serverProcess;
  serverProcess = null;
  const request = http.request(
    {
      hostname: '127.0.0.1',
      port: serverPort,
      path: '/api/shutdown',
      method: 'POST',
      headers: { Origin: localOrigin },
    },
    (response) => response.resume()
  );
  request.setTimeout(1500, () => request.destroy(new Error('Graceful shutdown timed out.')));
  request.on('error', (err) => {
    console.warn('Could not request graceful broadcast server shutdown:', err.message);
  });
  request.end();

  const forceKillTimer = setTimeout(() => {
    if (proc.exitCode === null && proc.signalCode === null) {
      try {
        proc.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
  }, 4500);
  proc.once('exit', () => clearTimeout(forceKillTimer));
}

function configurePermissions() {
  const defaultSession = session.defaultSession;
  const isTrustedLocalOrigin = (value) => {
    try {
      return new URL(value).origin === new URL(localOrigin).origin;
    } catch {
      return false;
    }
  };

  const allowedPermissions = new Set([
    'media',
    'mediaKeySystem',
    'display-capture',
    'clipboard-read',
    'clipboard-sanitized-write',
    'fullscreen',
  ]);

  defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(isTrustedLocalOrigin(webContents.getURL()) && allowedPermissions.has(permission));
  });

  defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    const origin = requestingOrigin || webContents?.getURL() || '';
    return isTrustedLocalOrigin(origin) && allowedPermissions.has(permission);
  });

  // Enable getDisplayMedia() screen/window sharing inside Electron on Windows.
  if (typeof defaultSession.setDisplayMediaRequestHandler === 'function') {
    defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
        if (sources.length === 0) {
          callback({});
          return;
        }
        const preferred =
          sources.find((s) => s.id === selectedDisplaySourceId) ||
          sources.find((s) => s.id.startsWith('screen:') && !s.name.includes('Brynetic')) ||
          sources[0];
        callback({ video: preferred, audio: request.audioRequested ? 'loopback' : undefined });
        selectedDisplaySourceId = null;
      } catch {
        callback({});
      }
    });
  }
}

function isSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function openOutputWindow(mode) {
  if (!ALLOWED_OUTPUT_MODES.has(mode)) return false;

  const existing = outputWindows.get(mode);
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore();
    existing.focus();
    return true;
  }

  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const secondary = displays.find((d) => d.id !== primary.id);

  const isProjector = mode === 'projector';
  const isOverlays = mode === 'overlays';
  const targetDisplay = isProjector && secondary ? secondary : primary;

  const win = new BrowserWindow({
    title: `${APP_NAME} — ${
      isProjector ? 'Projector Output' : isOverlays ? 'Overlays Output' : 'Clean Feed Output'
    }`,
    icon: getIconPath(),
    x: isProjector && secondary ? targetDisplay.bounds.x : undefined,
    y: isProjector && secondary ? targetDisplay.bounds.y : undefined,
    width: isProjector && secondary ? targetDisplay.bounds.width : 1280,
    height: isProjector && secondary ? targetDisplay.bounds.height : 720,
    backgroundColor: isOverlays ? '#00000000' : '#000000',
    transparent: isOverlays,
    frame: !isOverlays,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  if (isProjector && secondary) {
    win.setFullScreen(true);
  }

  win.loadURL(`${localOrigin}/?output=${mode}`);
  win.on('closed', () => outputWindows.delete(mode));
  outputWindows.set(mode, win);
  return true;
}

function buildAppMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Open Recordings Folder',
          click: () => {
            if (recordingsDir) {
              fs.mkdirSync(recordingsDir, { recursive: true });
              void shell.openPath(recordingsDir);
            }
          },
        },
        {
          label: 'Open Settings Folder (.env)',
          click: () => {
            const dir = app.getPath('userData');
            fs.mkdirSync(dir, { recursive: true });
            void shell.openPath(dir);
          },
        },
        { type: 'separator' },
        { role: 'quit', label: `Exit ${APP_NAME}` },
      ],
    },
    {
      label: 'Outputs',
      submenu: [
        {
          label: 'Open Projector Output (PGM + Overlays)',
          accelerator: 'CmdOrCtrl+Shift+P',
          click: () => openOutputWindow('projector'),
        },
        {
          label: 'Open Overlays Only (Transparent)',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => openOutputWindow('overlays'),
        },
        {
          label: 'Open Clean Feed (No Overlays)',
          accelerator: 'CmdOrCtrl+Shift+C',
          click: () => openOutputWindow('clean'),
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'toggleDevTools' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    title: APP_NAME,
    icon: getIconPath(),
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#0B0E14',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.maximize();
    mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.origin === localOrigin) {
        const outMode = parsed.searchParams.get('output');
        if (outMode && ALLOWED_OUTPUT_MODES.has(outMode)) {
          openOutputWindow(outMode);
          return { action: 'deny' };
        }
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 520,
            height: 680,
            backgroundColor: '#0B0E14',
            autoHideMenuBar: true,
            webPreferences: {
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
            },
          },
        };
      }
      // Keep TikTok OAuth popup contained in an isolated window.
      if (parsed.hostname.endsWith('tiktok.com')) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 520,
            height: 700,
            autoHideMenuBar: true,
            webPreferences: {
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
            },
          },
        };
      }
    } catch {
      return { action: 'deny' };
    }

    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.loadURL(localOrigin);

  mainWindow.on('closed', () => {
    mainWindow = null;
    for (const win of outputWindows.values()) {
      if (!win.isDestroyed()) win.close();
    }
    outputWindows.clear();
  });
}

function registerIpcHandlers() {
  const recordingFolderConfigPath = path.join(app.getPath('userData'), RECORDING_FOLDER_FILE);
  try {
    const savedFolder = JSON.parse(fs.readFileSync(recordingFolderConfigPath, 'utf8'));
    if (
      typeof savedFolder.path === 'string' &&
      fs.existsSync(savedFolder.path) &&
      fs.statSync(savedFolder.path).isDirectory()
    ) {
      selectedRecordingFolderPath = savedFolder.path;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error('Could not restore the selected recording folder.', error);
    }
  }

  const requireTrustedAppSender = (event) => {
    try {
      return new URL(event.senderFrame?.url || event.sender.getURL()).origin === localOrigin;
    } catch {
      return false;
    }
  };

  ipcMain.handle('desktop:display-sources:get', async (event) => {
    if (!requireTrustedAppSender(event)) throw new Error('Untrusted display capture request.');
    const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
    return sources.map(({ id, name }) => ({ id, name }));
  });

  ipcMain.handle('desktop:display-source:set', async (event, sourceId) => {
    if (!requireTrustedAppSender(event)) throw new Error('Untrusted display capture request.');
    if (sourceId === null) {
      selectedDisplaySourceId = null;
      return true;
    }
    if (typeof sourceId !== 'string') return false;
    const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
    if (!sources.some((source) => source.id === sourceId)) return false;
    selectedDisplaySourceId = sourceId;
    return true;
  });

  ipcMain.handle('desktop:open-output', (_event, mode) => {
    if (typeof mode !== 'string') return false;
    return openOutputWindow(mode);
  });

  ipcMain.handle('desktop:recording-folder:choose', async (event) => {
    if (!requireTrustedAppSender(event)) throw new Error('Untrusted recording-folder request.');
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose a folder for recordings',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const folderPath = result.filePaths[0];
    fs.mkdirSync(path.dirname(recordingFolderConfigPath), { recursive: true });
    const temporaryPath = `${recordingFolderConfigPath}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryPath, JSON.stringify({ path: folderPath }), { mode: 0o600 });
    fs.renameSync(temporaryPath, recordingFolderConfigPath);
    selectedRecordingFolderPath = folderPath;
    return { name: path.basename(selectedRecordingFolderPath) || selectedRecordingFolderPath };
  });

  ipcMain.handle('desktop:recording-folder:get', (event) => {
    if (!requireTrustedAppSender(event)) throw new Error('Untrusted recording-folder request.');
    return selectedRecordingFolderPath ? path.basename(selectedRecordingFolderPath) : null;
  });

  ipcMain.handle('desktop:recording-file:save', async (event, fileName, data) => {
    if (!requireTrustedAppSender(event)) throw new Error('Untrusted recording-save request.');
    if (!selectedRecordingFolderPath) throw new Error('Choose a recording folder before saving.');
    if (
      typeof fileName !== 'string' ||
      !fileName ||
      fileName === '.' ||
      fileName === '..' ||
      fileName !== path.basename(fileName) ||
      /[\\/\0]/.test(fileName)
    ) {
      throw new Error('Invalid recording file name.');
    }
    if (!(data instanceof Uint8Array)) throw new Error('Invalid recording file data.');
    await fs.promises.writeFile(
      path.join(selectedRecordingFolderPath, fileName),
      Buffer.from(data)
    );
    return true;
  });

  ipcMain.handle('desktop:open-recordings-folder', async () => {
    if (!recordingsDir) return false;
    fs.mkdirSync(recordingsDir, { recursive: true });
    const err = await shell.openPath(recordingsDir);
    return err === '';
  });

  ipcMain.handle('desktop:get-info', () => ({
    appName: APP_NAME,
    version: app.getVersion(),
    platform: process.platform,
    recordingsDir,
    localOrigin,
    ffmpegPath: resolveFfmpegPath(),
    ffprobePath: resolveFfprobePath(),
  }));

  ipcMain.handle('desktop:tiktok-credentials:get', (event) => {
    if (!requireTrustedAppSender(event)) throw new Error('Untrusted credentials request.');
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Windows secure credential storage is unavailable.');
    }
    const filePath = path.join(app.getPath('userData'), TIKTOK_CREDENTIALS_FILE);
    if (!fs.existsSync(filePath)) return { rtmpUrl: '', streamKey: '' };
    const saved = JSON.parse(safeStorage.decryptString(fs.readFileSync(filePath)));
    if (
      !saved ||
      typeof saved.rtmpUrl !== 'string' ||
      typeof saved.streamKey !== 'string'
    ) {
      throw new Error('Saved TikTok stream credentials are invalid. Clear them and enter them again.');
    }
    return { rtmpUrl: saved.rtmpUrl, streamKey: saved.streamKey };
  });

  ipcMain.handle('desktop:tiktok-credentials:save', (event, credentials) => {
    if (!requireTrustedAppSender(event)) throw new Error('Untrusted credentials request.');
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Windows secure credential storage is unavailable.');
    }
    if (
      !credentials ||
      typeof credentials.rtmpUrl !== 'string' ||
      typeof credentials.streamKey !== 'string' ||
      credentials.rtmpUrl.length > 2048 ||
      credentials.streamKey.length > 512 ||
      /[\r\n\0]/.test(credentials.rtmpUrl) ||
      /[\r\n\0]/.test(credentials.streamKey)
    ) {
      throw new Error('TikTok server URL or stream key is invalid.');
    }

    const directory = app.getPath('userData');
    fs.mkdirSync(directory, { recursive: true });
    const filePath = path.join(directory, TIKTOK_CREDENTIALS_FILE);
    const temporaryPath = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(
      temporaryPath,
      safeStorage.encryptString(
        JSON.stringify({
          rtmpUrl: credentials.rtmpUrl,
          streamKey: credentials.streamKey,
        })
      ),
      { mode: 0o600 }
    );
    fs.renameSync(temporaryPath, filePath);
    return true;
  });

  ipcMain.handle('desktop:tiktok-credentials:clear', (event) => {
    if (!requireTrustedAppSender(event)) throw new Error('Untrusted credentials request.');
    const filePath = path.join(app.getPath('userData'), TIKTOK_CREDENTIALS_FILE);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    return true;
  });

  ipcMain.handle('desktop:pgm-rtmp-key:get', (event) => {
    if (!requireTrustedAppSender(event)) throw new Error('Untrusted credentials request.');
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Windows secure credential storage is unavailable.');
    }
    const filePath = path.join(app.getPath('userData'), PGM_RTMP_CREDENTIALS_FILE);
    if (!fs.existsSync(filePath)) return '';
    const saved = JSON.parse(safeStorage.decryptString(fs.readFileSync(filePath)));
    if (!saved || typeof saved.streamKey !== 'string') {
      throw new Error('Saved PGM RTMP key is invalid. Clear it and enter it again.');
    }
    return saved.streamKey;
  });

  ipcMain.handle('desktop:pgm-rtmp-key:save', (event, streamKey) => {
    if (!requireTrustedAppSender(event)) throw new Error('Untrusted credentials request.');
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Windows secure credential storage is unavailable.');
    }
    if (
      typeof streamKey !== 'string' ||
      streamKey.length > 256 ||
      !/^[A-Za-z0-9._~!$&'()*+,;=:@%-]{1,256}$/.test(streamKey.trim())
    ) {
      throw new Error('RTMP stream key is invalid.');
    }
    const directory = app.getPath('userData');
    fs.mkdirSync(directory, { recursive: true });
    const filePath = path.join(directory, PGM_RTMP_CREDENTIALS_FILE);
    const temporaryPath = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(
      temporaryPath,
      safeStorage.encryptString(JSON.stringify({ streamKey: streamKey.trim() })),
      { mode: 0o600 }
    );
    fs.renameSync(temporaryPath, filePath);
    return true;
  });

  ipcMain.handle('desktop:pgm-rtmp-key:clear', (event) => {
    if (!requireTrustedAppSender(event)) throw new Error('Untrusted credentials request.');
    const filePath = path.join(app.getPath('userData'), PGM_RTMP_CREDENTIALS_FILE);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    return true;
  });

  ipcMain.handle('desktop:pgm-srt-passphrase:get', (event) => {
    if (!requireTrustedAppSender(event)) throw new Error('Untrusted credentials request.');
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Windows secure credential storage is unavailable.');
    }
    const filePath = path.join(app.getPath('userData'), PGM_SRT_CREDENTIALS_FILE);
    if (!fs.existsSync(filePath)) return '';
    const saved = JSON.parse(safeStorage.decryptString(fs.readFileSync(filePath)));
    if (!saved || typeof saved.passphrase !== 'string') {
      throw new Error('Saved SRT passphrase is invalid. Clear it and enter it again.');
    }
    return saved.passphrase;
  });

  ipcMain.handle('desktop:pgm-srt-passphrase:save', (event, passphrase) => {
    if (!requireTrustedAppSender(event)) throw new Error('Untrusted credentials request.');
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Windows secure credential storage is unavailable.');
    }
    if (
      typeof passphrase !== 'string' ||
      (passphrase.length > 0 &&
        (Buffer.byteLength(passphrase, 'utf8') < 10 ||
          Buffer.byteLength(passphrase, 'utf8') > 79 ||
          /[\r\n\0]/.test(passphrase)))
    ) {
      throw new Error('SRT passphrase must be 10–79 UTF-8 bytes with no control characters.');
    }
    const directory = app.getPath('userData');
    fs.mkdirSync(directory, { recursive: true });
    const filePath = path.join(directory, PGM_SRT_CREDENTIALS_FILE);
    const temporaryPath = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(
      temporaryPath,
      safeStorage.encryptString(JSON.stringify({ passphrase })),
      { mode: 0o600 }
    );
    fs.renameSync(temporaryPath, filePath);
    return true;
  });

  ipcMain.handle('desktop:pgm-srt-passphrase:clear', (event) => {
    if (!requireTrustedAppSender(event)) throw new Error('Untrusted credentials request.');
    const filePath = path.join(app.getPath('userData'), PGM_SRT_CREDENTIALS_FILE);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    return true;
  });

  const ENGINE_ROUTES = {
    status: { method: 'GET', path: '/api/engine/status' },
    performance: { method: 'GET', path: '/api/engine/performance' },
    devices: { method: 'GET', path: '/api/engine/devices' },
    'devices:refresh': { method: 'POST', path: '/api/engine/devices/refresh' },
    encoders: { method: 'GET', path: '/api/engine/encoders' },
    'encoders:refresh': { method: 'POST', path: '/api/engine/encoders/refresh' },
    'program:cut': { method: 'POST', path: '/api/engine/program/cut' },
    'program:transition': { method: 'POST', path: '/api/engine/program/transition' },
    catalog: { method: 'GET', path: '/api/engine/catalog' },
    sources: { method: 'GET', path: '/api/engine/sources' },
    'sources:create': { method: 'POST', path: '/api/engine/sources' },
    'sources:reorder': { method: 'POST', path: '/api/engine/sources/reorder' },
    'audio:status': { method: 'GET', path: '/api/engine/audio/status' },
    'audio:backends': { method: 'GET', path: '/api/engine/audio/backends' },
    'audio:channel:create': { method: 'POST', path: '/api/engine/audio/channels' },
    'audio:outputs:update': { method: 'PATCH', path: '/api/engine/audio/outputs' },
    'encoding:detectors': { method: 'GET', path: '/api/engine/encoding/detectors' },
    'encoding:detectors:refresh': { method: 'POST', path: '/api/engine/encoding/detectors/refresh' },
    'encoding:presets': { method: 'GET', path: '/api/engine/encoding/presets' },
    'encoding:status': { method: 'GET', path: '/api/engine/encoding/status' },
    'encoding:disk': { method: 'GET', path: '/api/engine/encoding/disk' },
    'encoding:library': { method: 'GET', path: '/api/engine/encoding/library' },
    'encoding:select': { method: 'POST', path: '/api/engine/encoding/select' },
    'encoding:remux': { method: 'POST', path: '/api/engine/encoding/library/remux' },
    'encoding:library:rename': { method: 'PATCH', path: '/api/engine/encoding/library/rename' },
    'streaming:status': { method: 'GET', path: '/api/engine/stream-engine/status' },
    'streaming:platforms': { method: 'GET', path: '/api/engine/stream-engine/platforms' },
    'streaming:profiles': { method: 'GET', path: '/api/engine/stream-engine/profiles' },
    'streaming:destinations': { method: 'GET', path: '/api/engine/stream-engine/destinations' },
    'streaming:destination:create': { method: 'POST', path: '/api/engine/stream-engine/destinations' },
    'streaming:events': { method: 'GET', path: '/api/engine/stream-engine/events' },
    'streaming:stop-all': { method: 'POST', path: '/api/engine/stream-engine/stop-all' },
    'graphics:status': { method: 'GET', path: '/api/engine/graphics/status' },
    'graphics:clear-all': { method: 'POST', path: '/api/engine/graphics/clear-all' },
    'graphics:sources': { method: 'GET', path: '/api/engine/graphics/sources' },
    'graphics:source:create': { method: 'POST', path: '/api/engine/graphics/sources' },
    'graphics:lower-third:create': { method: 'POST', path: '/api/engine/graphics/lower-thirds' },
    'graphics:ticker:update': { method: 'PATCH', path: '/api/engine/graphics/ticker' },
    'graphics:ticker:control': { method: 'POST', path: '/api/engine/graphics/ticker/control' },
    'graphics:scoreboard:update': { method: 'PATCH', path: '/api/engine/graphics/scoreboard' },
    'graphics:scoreboard:control': { method: 'POST', path: '/api/engine/graphics/scoreboard/control' },
    'graphics:transition:select': { method: 'POST', path: '/api/engine/graphics/transitions/select' },
    'graphics:transition:start': { method: 'POST', path: '/api/engine/graphics/transitions/start' },
    'scenes:status': { method: 'GET', path: '/api/engine/scene-control/status' },
    'scenes:select': { method: 'POST', path: '/api/engine/scene-control/select' },
    'scenes:take': { method: 'POST', path: '/api/engine/scene-control/take' },
    'automation:status': { method: 'GET', path: '/api/engine/automation/status' },
    'automation:pause': { method: 'POST', path: '/api/engine/automation/pause' },
    'automation:override:clear': { method: 'POST', path: '/api/engine/automation/override/clear' },
    'automation:macro:stop': { method: 'POST', path: '/api/engine/automation/macros/stop' },
  };

  const resolveEngineRoute = (action, payload) => {
    if (ENGINE_ROUTES[action]) return ENGINE_ROUTES[action];
    if (action === 'encoding:library:delete') {
      const fileName = payload && typeof payload.fileName === 'string' ? payload.fileName.trim() : '';
      if (!/^[a-zA-Z0-9._-]{1,128}$/.test(fileName) || fileName.includes('..')) return null;
      return { method: 'DELETE', path: `/api/engine/encoding/library/${encodeURIComponent(fileName)}` };
    }
    const id = payload && typeof payload.id === 'string' ? payload.id.trim() : '';
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) return null;
    if (action === 'sources:update') return { method: 'PATCH', path: `/api/engine/sources/${id}` };
    if (action === 'sources:delete') return { method: 'DELETE', path: `/api/engine/sources/${id}` };
    if (action === 'sources:duplicate') return { method: 'POST', path: `/api/engine/sources/${id}/duplicate` };
    if (action === 'sources:connect') return { method: 'POST', path: `/api/engine/sources/${id}/connect` };
    if (action === 'sources:disconnect') return { method: 'POST', path: `/api/engine/sources/${id}/disconnect` };
    if (action === 'sources:reconnect') return { method: 'POST', path: `/api/engine/sources/${id}/reconnect` };
    if (action === 'audio:channel:update') return { method: 'PATCH', path: `/api/engine/audio/channels/${id}` };
    if (action === 'audio:channel:delete') return { method: 'DELETE', path: `/api/engine/audio/channels/${id}` };
    if (action === 'audio:channel:enhance') return { method: 'POST', path: `/api/engine/audio/channels/${id}/enhance` };
    if (action === 'audio:bus:update') return { method: 'PATCH', path: `/api/engine/audio/buses/${id}` };
    if (action === 'streaming:destination:update') return { method: 'PATCH', path: `/api/engine/stream-engine/destinations/${id}` };
    if (action === 'streaming:destination:duplicate') return { method: 'POST', path: `/api/engine/stream-engine/destinations/${id}/duplicate` };
    if (action === 'streaming:destination:delete') return { method: 'DELETE', path: `/api/engine/stream-engine/destinations/${id}` };
    if (action === 'streaming:destination:test') return { method: 'POST', path: `/api/engine/stream-engine/destinations/${id}/test` };
    if (action === 'streaming:destination:start') return { method: 'POST', path: `/api/engine/stream-engine/destinations/${id}/start` };
    if (action === 'streaming:destination:stop') return { method: 'POST', path: `/api/engine/stream-engine/destinations/${id}/stop` };
    if (action === 'streaming:destination:reconnect') return { method: 'POST', path: `/api/engine/stream-engine/destinations/${id}/reconnect` };
    if (action === 'graphics:source:update') return { method: 'PATCH', path: `/api/engine/graphics/sources/${id}` };
    if (action === 'graphics:source:delete') return { method: 'DELETE', path: `/api/engine/graphics/sources/${id}` };
    if (action === 'graphics:source:duplicate') return { method: 'POST', path: `/api/engine/graphics/sources/${id}/duplicate` };
    if (action === 'graphics:source:visibility') return { method: 'POST', path: `/api/engine/graphics/sources/${id}/visibility` };
    if (action === 'graphics:lower-third:update') return { method: 'PATCH', path: `/api/engine/graphics/lower-thirds/${id}` };
    if (action === 'graphics:lower-third:delete') return { method: 'DELETE', path: `/api/engine/graphics/lower-thirds/${id}` };
    if (action === 'graphics:lower-third:trigger') return { method: 'POST', path: `/api/engine/graphics/lower-thirds/${id}/trigger` };
    if (action === 'automation:macro:run') return { method: 'POST', path: `/api/engine/automation/macros/${id}/run` };
    return null;
  };

  ipcMain.handle('desktop:engine:invoke', async (event, action, payload) => {
    if (!requireTrustedAppSender(event)) throw new Error('Untrusted media engine request.');
    const route = typeof action === 'string' ? resolveEngineRoute(action, payload) : null;
    if (!route) throw new Error('Unsupported media engine action.');

    const bodyStr =
      (route.method === 'POST' || route.method === 'PATCH') && payload && typeof payload === 'object'
        ? JSON.stringify(payload)
        : '';

    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: serverPort,
          path: route.path,
          method: route.method,
          headers:
            bodyStr.length > 0
              ? {
                  'Content-Type': 'application/json',
                  'Content-Length': Buffer.byteLength(bodyStr),
                  Origin: localOrigin,
                }
              : { Origin: localOrigin },
        },
        (res) => {
          let data = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            if (data.length < 2 * 1024 * 1024) data += chunk;
          });
          res.on('end', () => {
            if ((res.statusCode || 500) >= 400) {
              reject(new Error(data || `Engine IPC failed (${res.statusCode}).`));
              return;
            }
            try {
              resolve(JSON.parse(data));
            } catch {
              reject(new Error('Invalid JSON response from media engine.'));
            }
          });
        }
      );
      req.setTimeout(10_000, () => req.destroy(new Error('Media engine IPC request timed out.')));
      req.on('error', reject);
      if (bodyStr.length > 0) req.write(bodyStr);
      req.end();
    });
  });
}

app.whenReady().then(async () => {
  if (!gotLock) return;
  try {
    configurePermissions();
    registerIpcHandlers();
    buildAppMenu();
    await startEmbeddedServer();
    createMainWindow();
  } catch (err) {
    dialog.showErrorBox(
      APP_NAME,
      err instanceof Error ? err.message : 'Failed to start Brynetic Church Live.'
    );
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  stopEmbeddedServer();
});

app.on('window-all-closed', () => {
  stopEmbeddedServer();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
