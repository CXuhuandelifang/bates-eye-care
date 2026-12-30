const { app, BrowserWindow, Tray, Menu, ipcMain, Notification, nativeImage, globalShortcut, screen, powerMonitor } = require('electron');
const path = require('path');
const { pathToFileURL } = require('node:url');
const mainPage = path.join(__dirname, 'index.html');

// All app windows use local pages. Keep embedded documents out of the main IPC bridge.
app.on('browser-window-created', (_, win) => {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
});
function handleMain(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    const frame = event.senderFrame;
    if (!frame || event.sender !== mainWindow?.webContents ||
        frame !== event.sender.mainFrame || frame.url !== pathToFileURL(mainPage).href) {
      throw new Error('Only the main app page can invoke this operation');
    }
    return handler(event, ...args);
  });
}

const { productName, version, author, license } = require('./package.json');
const appInfo = { productName, version, author: typeof author === 'string' ? author : author.name, license };
handleMain('app-info', () => appInfo);

let mainWindow = null;
let focusWindow = null;
let tray = null;
let reminderInterval = null;
const Training = require('./training');
const { defaults, normalizeSettings, ReminderClock } = require('./reminder');
let settings = { ...defaults };
let reminderClock = null;
let restWindows;
let trayMenu = null;
let settingsLoaded = false;
const ink = require('./ink').createInk(app, state => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('ink-state', state);
});

handleMain('ink-state', () => ink.state());
handleMain('ink-set', (_, enabled) => ink.set(enabled));

function settingsPath() { return path.join(app.getPath('userData'), 'settings.json'); }

function loadSettings() {
  try {
    settings = normalizeSettings(JSON.parse(fs.readFileSync(settingsPath(), 'utf8')));
    settingsLoaded = true;
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('[settings-load]', error.message);
  }
}

function persistSettings(next) {
  const file = settingsPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(file + '.tmp', file);
  settingsLoaded = true;
}

function publishReminderState() {
  if (!reminderClock) return;
  const state = reminderClock.state();
  if (state.rest && focusWindow) stopFocus();
  restWindows?.sync(state);
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('reminder-state', state);
  if (trayMenu) {
    const item = trayMenu.getMenuItemById('pause-reminders');
    item.checked = state.paused;
    item.enabled = state.running || state.paused;
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 780,
    minWidth: 800,
    minHeight: 600,
    resizable: true,
    frame: false,
    transparent: false,
    backgroundColor: '#f8f9f6',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      plugins: true
    },
    show: false
  });

  // Surface renderer-side errors in the main process log. A single uncaught
  // exception at renderer top level silently kills every module defined after
  // it, so we need these visible rather than trapped in DevTools.
  mainWindow.webContents.on('console-message', ({ level, message, lineNumber, sourceId }) => {
    if (level === 'warning' || level === 'error') {
      console.error(`[renderer] ${message} (${sourceId}:${lineNumber})`);
    }
  });
  mainWindow.webContents.on('preload-error', (e, preloadPath, error) => {
    console.error('[preload-error]', preloadPath, error && error.message);
  });

  // The embedded PDF viewer consumes Escape before the dialog receives it.
  const content = mainWindow.webContents;
  content.on('before-input-event', (_, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape' && !input.isAutoRepeat) {
      content.send('chart-escape');
    }
  });

  mainWindow.loadFile(mainPage);

  const launchedAtBoot = process.argv.includes('--auto-launched');
  mainWindow.once('ready-to-show', () => {
    if (!launchedAtBoot) mainWindow.show();
  });

  mainWindow.on('close', (e) => {
    if (!app.isQuitting && settings.tray) {
      e.preventDefault();
      mainWindow.hide();
    } else if (!app.isQuitting) {
      app.isQuitting = true;
      app.quit();
    }
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

function createTray() {
  const iconPath = path.join(__dirname, 'tray-icon.png');
  const trayIcon = nativeImage.createFromPath(iconPath);

  tray = new Tray(trayIcon.resize({ width: 16, height: 16 }));

  trayMenu = Menu.buildFromTemplate([
    {
      label: '打开主界面',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      }
    },
    { type: 'separator' },
    {
      label: '立即休息',
      click: () => startNextRest()
    },
    {
      id: 'pause-reminders',
      label: '暂停提醒',
      type: 'checkbox',
      checked: false,
      click: () => {
        reminderClock.toggle();
        publishReminderState();
      }
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        app.isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setToolTip(productName + ' v' + version + '\n开发者　' + appInfo.author);
  tray.setContextMenu(trayMenu);

  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function startReminder() {
  if (reminderInterval) clearInterval(reminderInterval);
  if (!reminderClock) reminderClock = new ReminderClock(settings, (kind, item) => {
    if (kind === 'plan-reminder') {
      mainWindow?.webContents.send('plan-reminder', item);
      return;
    }
    if (kind === 'rest-completed') {
      mainWindow?.webContents.send('rest-completed', item);
      return;
    }
    showReminder(item);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('reminder-due', item);
  });
  restWindows = require('./rest').createRestWindows(reminderClock, publishReminderState);
  let last;
  reminderInterval = setInterval(() => {
    const state = reminderClock.tick();
    if (!last || state.seconds !== last.seconds || state.rest?.confirm !== last.rest?.confirm)
      publishReminderState();
    last = state;
  }, 200);
}

function startNextRest() {
  reminderClock.startRest();
  publishReminderState();
}

function showReminder(item) {
  if (!settings.notification || !Notification.isSupported()) return;
  const name = Training.exercises[item.exercise].name;
  const source = item.planId ? item.planName + ' · ' : '';
  const notification = new Notification({
    title: '护眼时间到',
    body: source + name + ' · ' + Training.label(item.duration) + '，点击开始练习。',
    icon: path.join(__dirname, 'icon.png'),
    silent: !settings.sound
  });

  notification.on('click', () => {
    // A stale toast must not re-run an item completed or edited since it was sent.
    if (Training.sameItem(item, reminderClock.nextItem())) startNextRest();
    else mainWindow?.show();
  });

  notification.show();
}

// IPC handlers
handleMain('notify', (event, opts) => {
  const o = opts || {};
  if (!settings.notification || !Notification.isSupported()) return false;
  const n = new Notification({
    title: o.title || '护眼提醒',
    body: o.body || '',
    icon: path.join(__dirname, 'icon.png'),
    silent: !settings.sound
  });
  n.on('click', startNextRest);
  n.show();
  return true;
});

handleMain('get-settings', () => {
  // Reflect the real OS state for autostart so the UI checkbox matches
  // what's actually written to HKCU\...\Run. Must pass the same path/args
  // used by applyAutoLaunch, or the readback won't match the registration.
  try {
    const li = app.getLoginItemSettings({ path: launchExePath(), args: ['--auto-launched'] });
    settings.autostart = !!li.openAtLogin;
  } catch (e) {}
  return { ...settings, settingsLoaded };
});

handleMain('update-settings', (event, newSettings) => {
  const next = normalizeSettings(newSettings, settings);
  persistSettings(next);
  if (next.autostart !== settings.autostart) applyAutoLaunch(next.autostart);
  settings = next;
  if (reminderClock) reminderClock.update(settings);
  publishReminderState();
  return settings;
});

handleMain('reminder-state', () => reminderClock && reminderClock.state());
handleMain('training-schedule', (event, schedule) => {
  reminderClock.setSchedule(schedule);
  publishReminderState();
});

handleMain('reminder-command', (event, command, item) => {
  if (!reminderClock) return null;
  if (command === 'rest') reminderClock.startRest(item);
  else if (command === 'toggle') reminderClock.toggle();
  else if (command === 'reset') reminderClock.reset();
  publishReminderState();
  return reminderClock.state();
});

// Windows login item: writes HKCU\...\Run pointing at the app exe.
// `--auto-launched` marks the boot invocation so we start hidden into the
// tray instead of showing the main window.
// IMPORTANT: for the portable target, process.execPath is the TEMP-extracted
// copy that vanishes on exit — register the real launcher instead
// (electron-builder exposes it as PORTABLE_EXECUTABLE_FILE).
function launchExePath() {
  return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
}

function applyAutoLaunch(enable) {
  try {
    if (process.platform !== 'win32' && process.platform !== 'darwin') return;
    app.setLoginItemSettings({
      openAtLogin: !!enable,
      path: launchExePath(),
      args: ['--auto-launched']
    });
  } catch (e) {
    console.error('[autolaunch]', e && e.message);
  }
}

handleMain('minimize-window', () => {
  if (mainWindow) mainWindow.minimize();
});

handleMain('toggle-maximize', () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
    return false;
  }
  mainWindow.maximize();
  return true;
});

handleMain('close-window', () => {
  if (mainWindow) mainWindow.close();
});

const { execFile } = require('child_process');

// Wallpaper module
const { dialog } = require('electron');
const fs = require('fs');

handleMain('set-wallpaper', async (event, imagePath) => {
  return new Promise((resolve) => {
    let absPath = imagePath;
    if (!path.isAbsolute(imagePath)) {
      const unpackedPath = path.join(__dirname, '..', 'app.asar.unpacked', imagePath);
      if (fs.existsSync(unpackedPath)) {
        absPath = unpackedPath;
      } else {
        absPath = path.join(__dirname, imagePath);
      }
    }
    absPath = absPath.replace(/\//g, '\\');
    const script = `Add-Type @"\nusing System.Runtime.InteropServices;\npublic class Wallpaper {\n  [DllImport("user32.dll", CharSet=CharSet.Auto)]\n  public static extern int SystemParametersInfo(int uAction, int uParam, string lpvParam, int fuWinIni);\n}\n"@\nif (-not [Wallpaper]::SystemParametersInfo(0x0014, 0, $env:BATES_WALLPAPER, 3)) { exit 1 }`;
    // Keep the file name separate from PowerShell source.
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      env: { ...process.env, BATES_WALLPAPER: absPath }
    }, (err, stdout, stderr) => {
      if (err) {
        resolve({ success: false, error: stderr || err.message });
      } else {
        resolve({ success: true });
      }
    });
  });
});

handleMain('save-poster', async (event, dataUrl) => {
  const today = new Date().toISOString().split('T')[0];
  const result = await dialog.showSaveDialog(mainWindow, {
    title: '保存成就海报',
    defaultPath: `护眼成就-${today}.png`,
    filters: [{ name: 'PNG 图片', extensions: ['png'] }]
  });
  if (result.canceled || !result.filePath) return { success: false, canceled: true };
  try {
    const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
    fs.writeFileSync(result.filePath, base64, 'base64');
    return { success: true, path: result.filePath };
  } catch (e) {
    return { success: false, error: e.message };
  }
});

handleMain('select-wallpaper-file', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择壁纸图片',
    filters: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'bmp'] }],
    properties: ['openFile']
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

handleMain('get-wallpaper-path', () => {
  const base = __dirname.replace('app.asar', 'app.asar.unpacked');
  return path.join(base, 'wallpapers');
});

// ===== Focus mode: transparent click-through overlay =====
function createFocusWindow(cfg) {
  const primary = screen.getPrimaryDisplay();
  const { x, y, width, height } = primary.bounds;

  focusWindow = new BrowserWindow({
    x, y, width, height,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    focusable: false,
    alwaysOnTop: true,
    hasShadow: false,
    fullscreenable: false,
    webPreferences: {
      preload: path.join(__dirname, 'focus-preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  });

  focusWindow.setAlwaysOnTop(true, 'screen-saver');
  focusWindow.setVisibleOnAllWorkspaces(true);
  // Click-through, but still receive mousemove so the reading band can follow the cursor
  focusWindow.setIgnoreMouseEvents(true, { forward: true });
  focusWindow.loadFile(path.join(__dirname, 'focus-overlay.html'));
  focusWindow.webContents.on('did-finish-load', () => {
    focusWindow.webContents.send('focus-config', cfg);
  });

  focusWindow.on('closed', () => {
    focusWindow = null;
  });
}

function stopFocus() {
  globalShortcut.unregister('Escape');
  if (focusWindow && !focusWindow.isDestroyed()) {
    focusWindow.close();
  }
  focusWindow = null;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('focus-stopped');
  }
}

handleMain('focus-start', (event, cfg) => {
  if (reminderClock?.rest) return false;
  if (focusWindow && !focusWindow.isDestroyed()) {
    focusWindow.webContents.send('focus-config', cfg);
  } else {
    createFocusWindow(cfg);
  }
  // ESC exits focus mode from anywhere
  globalShortcut.register('Escape', stopFocus);
  return true;
});

handleMain('focus-update', (event, cfg) => {
  if (focusWindow && !focusWindow.isDestroyed()) {
    focusWindow.webContents.send('focus-config', cfg);
  }
  return true;
});

handleMain('focus-stop', () => {
  stopFocus();
  return true;
});

// ===== Window shake: gentle nudge as a dynamic rest reminder =====
let shakeRunning = false;
handleMain('shake-window', (event, opts) => {
  if (!mainWindow || mainWindow.isDestroyed() || shakeRunning) return false;
  // Only shake when the window is actually visible on screen
  if (!mainWindow.isVisible() || mainWindow.isMinimized()) return false;

  const amplitude = Math.max(2, Math.min(20, (opts && opts.amplitude) || 8));
  const cycles = Math.max(1, Math.min(10, (opts && opts.cycles) || 4));
  const [ox, oy] = mainWindow.getPosition();

  shakeRunning = true;
  // Offsets: small left/right + slight vertical, decaying to rest
  const steps = [];
  for (let c = 0; c < cycles; c++) {
    const decay = 1 - c / cycles;
    const a = Math.round(amplitude * decay);
    steps.push([-a, 0], [a, Math.round(a / 2)], [-Math.round(a / 2), 0], [a, 0]);
  }
  steps.push([0, 0]); // settle back

  let i = 0;
  const timer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      clearInterval(timer);
      shakeRunning = false;
      return;
    }
    const [dx, dy] = steps[i];
    mainWindow.setPosition(ox + dx, oy + dy);
    i++;
    if (i >= steps.length) {
      clearInterval(timer);
      mainWindow.setPosition(ox, oy);
      shakeRunning = false;
    }
  }, 28);
  return true;
});

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();
app.on('second-instance', () => {
  if (mainWindow) { mainWindow.show(); mainWindow.focus(); }
});

// App lifecycle
app.whenReady().then(() => {
  if (!hasSingleInstanceLock) return;
  loadSettings();
  createWindow();
  createTray();
  startReminder();
  powerMonitor.on('resume', () => {
    reminderClock.resumeAfterSleep();
    publishReminderState();
  });
});

app.on('window-all-closed', () => {
  // Keep running in tray on Windows
});

app.on('before-quit', event => {
  // Allow the native helper to restore the previous desktop effect before
  // the portable launcher removes its temporary resources.
  if (ink.state().enabled && !app.isQuittingInk) {
    event.preventDefault();
    app.isQuittingInk = true;
    ink.set(false).finally(() => app.quit());
    return;
  }
  app.isQuitting = true;
  if (reminderInterval) clearInterval(reminderInterval);
  restWindows?.clear();
  stopFocus();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
