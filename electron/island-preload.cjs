const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('feimaoIsland', {
  onState: (cb) => {
    const listener = (_event, state) => cb(state);
    ipcRenderer.on('island-state', listener);
    return () => ipcRenderer.removeListener('island-state', listener);
  },
  onVisibility: (cb) => {
    const listener = (_event, visible) => cb(Boolean(visible));
    ipcRenderer.on('island-visibility', listener);
    return () => ipcRenderer.removeListener('island-visibility', listener);
  },
  command: (command) => ipcRenderer.send('island-command', command),
  resize: (mode) => ipcRenderer.send('island-resize', mode),
  moveBy: (dx, dy) => ipcRenderer.send('island-move', { dx: Number(dx) || 0, dy: Number(dy) || 0 }),
  savePosition: () => ipcRenderer.send('island-save-position'),
});
