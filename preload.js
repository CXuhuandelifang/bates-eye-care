const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getAppInfo: () => ipcRenderer.invoke('app-info'),
  inkState: () => ipcRenderer.invoke('ink-state'),
  setInk: enabled => ipcRenderer.invoke('ink-set', enabled),
  onInkState: callback => ipcRenderer.on('ink-state', (_, state) => callback(state)),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  updateSettings: (settings) => ipcRenderer.invoke('update-settings', settings),
  // renderer.js calls these two — they were missing from the bridge, so every
  // call threw TypeError and silently killed autostart + notifications.
  saveSettings: (settings) => ipcRenderer.invoke('update-settings', settings),
  notify: (title, body) => ipcRenderer.invoke('notify', { title, body }),
  getReminderState: () => ipcRenderer.invoke('reminder-state'),
  setSchedule: schedule => ipcRenderer.invoke('training-schedule', schedule),
  reminderCommand: (command, item) => ipcRenderer.invoke('reminder-command', command, item),
  onPlanReminder: callback => ipcRenderer.on('plan-reminder', (_, item) => callback(item)),
  onReminderState: (callback) => ipcRenderer.on('reminder-state', (event, state) => callback(state)),
  onRestCompleted: callback => ipcRenderer.on('rest-completed', (_, item) => callback(item)),
  onReminderDue: (callback) => ipcRenderer.on('reminder-due', (_, item) => callback(item)),
  onChartEscape: callback => ipcRenderer.on('chart-escape', () => callback()),
  minimizeWindow: () => ipcRenderer.invoke('minimize-window'),
  toggleMaximize: () => ipcRenderer.invoke('toggle-maximize'),
  closeWindow: () => ipcRenderer.invoke('close-window'),
  setWallpaper: (imagePath) => ipcRenderer.invoke('set-wallpaper', imagePath),
  selectWallpaperFile: () => ipcRenderer.invoke('select-wallpaper-file'),
  getWallpaperPath: () => ipcRenderer.invoke('get-wallpaper-path'),
  // Focus mode
  startFocus: (cfg) => ipcRenderer.invoke('focus-start', cfg),
  updateFocus: (cfg) => ipcRenderer.invoke('focus-update', cfg),
  stopFocus: () => ipcRenderer.invoke('focus-stop'),
  onFocusConfig: (callback) => ipcRenderer.on('focus-config', (e, cfg) => callback(cfg)),
  onFocusStopped: (callback) => ipcRenderer.on('focus-stopped', () => callback()),
  // Window shake reminder
  shakeWindow: (opts) => ipcRenderer.invoke('shake-window', opts),
  // Achievement poster
  savePoster: (dataUrl) => ipcRenderer.invoke('save-poster', dataUrl)
});
