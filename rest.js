const { BrowserWindow, screen } = require('electron');
const path = require('node:path');

function createRestWindows(clock, publish) {
  const windows = new Map();
  function finishIfBroken(error) {
    console.error('[rest]', error);
    if (clock.rest) {
      clock.endRest(false);
      publish();
    }
  }
  function open(display) {
    const win = new BrowserWindow({
      ...display.bounds, frame: false, show: false, skipTaskbar: true,
      alwaysOnTop: true, minimizable: false, movable: false,
      hasShadow: false, backgroundColor: '#eff4ec',
      webPreferences: {
        contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false,
        preload: path.join(__dirname, 'rest-preload.js')
      }
    });
    windows.set(display.id, win);
    win.setMenu(null);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true);
    win.webContents.on('before-input-event', (event, key) => {
      if (key.type === 'keyDown' && key.key === 'Escape') {
        event.preventDefault();
        clock.escape(key.isAutoRepeat);
        publish();
      }
    });
    win.on('close', event => {
      if (clock.rest) event.preventDefault();
    });
    win.on('blur', () => {
      // Keep Esc reachable if focus moves outside the group of rest windows.
      setTimeout(() => {
        if (!clock.rest || win.isDestroyed()) return;
        if (![...windows.values()].some(w => w.isFocused())) win.focus();
      }, 120);
    });
    win.webContents.once('render-process-gone', (_, details) => {
      if (!win.isDestroyed()) finishIfBroken(details.reason);
    });
    win.loadFile(path.join(__dirname, 'rest.html')).then(() => {
      if (win.isDestroyed() || !clock.rest) return;
      win.webContents.send('rest-state', clock.state());
      win.showInactive();
      win.setFullScreen(true);
      if (display.id === screen.getPrimaryDisplay().id) win.focus();
    }).catch(error => { if (!win.isDestroyed()) finishIfBroken(error); });
    return win;
  }
  function clear() {
    for (const win of windows.values()) win.destroy();
    windows.clear();
  }
  function sync(state) {
    if (!state.rest) return clear();
    try {
      for (const display of screen.getAllDisplays()) {
        const win = windows.get(display.id) || open(display);
        if (!win.webContents.isLoading()) win.webContents.send('rest-state', state);
      }
    } catch (error) { finishIfBroken(error); }
  }
  function rebuild() {
    if (!clock.rest) return;
    clear();
    sync(clock.state());
  }
  for (const event of ['display-added', 'display-removed', 'display-metrics-changed'])
    screen.on(event, rebuild);
  return { sync, clear };
}
module.exports = { createRestWindows };
