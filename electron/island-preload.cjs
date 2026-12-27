const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('feimaoIsland', {
  onState: (cb) => {
    const listener = (_event, state) => cb(state);
    ipcRenderer.on('island-state', listener);
    return () => ipcRenderer.removeListener('island-state', listener);
  },
  command: (command) => ipcRenderer.send('island-command', command),
  resize: (expanded) => ipcRenderer.send('island-resize', Boolean(expanded)),
});
