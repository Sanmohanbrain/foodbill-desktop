'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pc', {
  load: () => ipcRenderer.invoke('settings-load'),
  save: (values) => ipcRenderer.invoke('settings-save', values),
  test: (values, kind) => ipcRenderer.invoke('settings-test', values, kind),
});
