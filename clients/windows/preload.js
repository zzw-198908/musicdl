'use strict';

const { contextBridge, ipcRenderer } = require('electron');

if (window.location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('musicdlDesktop', {
    getConfig: () => ipcRenderer.invoke('config:get'),
    connect: (url) => ipcRenderer.invoke('config:connect', url),
    openDownloads: () => ipcRenderer.invoke('config:open-downloads'),
    chooseDownloadDir: () => ipcRenderer.invoke('downloads:choose'),
  });
} else {
  contextBridge.exposeInMainWorld('musicdlDesktop', {
    openDownloads: () => ipcRenderer.invoke('config:open-downloads'),
    chooseDownloadDir: () => ipcRenderer.invoke('downloads:choose'),
  });
}
