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
    startDownload: (payload) => ipcRenderer.invoke('downloads:start', payload),
    onDownloadEvent: (callback) => {
      const listener = (_event, data) => callback(data);
      ipcRenderer.on('downloads:event', listener);
      return () => ipcRenderer.removeListener('downloads:event', listener);
    },
  });
}
