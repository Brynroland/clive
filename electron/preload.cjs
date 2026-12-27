const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bryneticDesktop', {
  isDesktop: true,
  openOutputWindow: (mode) => {
    const allowed = mode === 'pgm' || mode === 'projector' || mode === 'overlays' || mode === 'clean';
    if (!allowed) return Promise.resolve(false);
    return ipcRenderer.invoke('desktop:open-output', mode);
  },
  openRecordingsFolder: () => ipcRenderer.invoke('desktop:open-recordings-folder'),
  chooseRecordingFolder: () => ipcRenderer.invoke('desktop:recording-folder:choose'),
  getRecordingFolderName: () => ipcRenderer.invoke('desktop:recording-folder:get'),
  saveRecordingFile: (fileName, data) =>
    ipcRenderer.invoke('desktop:recording-file:save', fileName, data),
  getDisplayCaptureSources: () => ipcRenderer.invoke('desktop:display-sources:get'),
  setDisplayCaptureSource: (sourceId) =>
    ipcRenderer.invoke('desktop:display-source:set', sourceId),
  getAppInfo: () => ipcRenderer.invoke('desktop:get-info'),
  getTikTokStreamCredentials: () => ipcRenderer.invoke('desktop:tiktok-credentials:get'),
  saveTikTokStreamCredentials: (credentials) =>
    ipcRenderer.invoke('desktop:tiktok-credentials:save', credentials),
  clearTikTokStreamCredentials: () => ipcRenderer.invoke('desktop:tiktok-credentials:clear'),
  getPgmRtmpStreamKey: () => ipcRenderer.invoke('desktop:pgm-rtmp-key:get'),
  savePgmRtmpStreamKey: (streamKey) => ipcRenderer.invoke('desktop:pgm-rtmp-key:save', streamKey),
  clearPgmRtmpStreamKey: () => ipcRenderer.invoke('desktop:pgm-rtmp-key:clear'),
  getPgmSrtPassphrase: () => ipcRenderer.invoke('desktop:pgm-srt-passphrase:get'),
  savePgmSrtPassphrase: (passphrase) =>
    ipcRenderer.invoke('desktop:pgm-srt-passphrase:save', passphrase),
  clearPgmSrtPassphrase: () => ipcRenderer.invoke('desktop:pgm-srt-passphrase:clear'),
});
