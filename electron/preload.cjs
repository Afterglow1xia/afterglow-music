const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('feimaoDesktop', {
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  setFullscreen: (on) => ipcRenderer.invoke('set-fullscreen', on),
  onFullscreen: (cb) => {
    const listener = (_event, full) => cb(Boolean(full));
    ipcRenderer.on('fullscreen-change', listener);
    return () => ipcRenderer.removeListener('fullscreen-change', listener);
  },
  onClosePrompt: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('close-prompt', listener);
    return () => ipcRenderer.removeListener('close-prompt', listener);
  },
  chooseClose: (action, remember) => ipcRenderer.invoke('choose-close', action, remember),
  getCloseBehavior: () => ipcRenderer.invoke('get-close-behavior'),
  setCloseBehavior: (mode) => ipcRenderer.invoke('set-close-behavior', mode),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  showItem: (file) => ipcRenderer.invoke('show-item', file),
  setNowPlaying: (state) => ipcRenderer.send('now-playing', state),
  onPlaybackCommand: (cb) => {
    const listener = (_event, command) => cb(command);
    ipcRenderer.on('playback-command', listener);
    return () => ipcRenderer.removeListener('playback-command', listener);
  },
  getIsland: () => ipcRenderer.invoke('island-get'),
  setIsland: (on) => ipcRenderer.invoke('island-set', Boolean(on)),
});
