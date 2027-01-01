// Preload: minimal, auditable bridge between the UI and the main process.
import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('vg', {
  getState: () => ipcRenderer.invoke('vg:getState'),
  pickFolder: () => ipcRenderer.invoke('vg:pickFolder'),
  rescan: () => ipcRenderer.invoke('vg:rescan'),
  exportPdf: (title) => ipcRenderer.invoke('vg:exportPdf', { title }),
  getUpdateState: () => ipcRenderer.invoke('vg:updateState'),
  checkUpdate: () => ipcRenderer.invoke('vg:checkUpdate'),
  installUpdate: () => ipcRenderer.invoke('vg:installUpdate'),
  onUpdateState: (cb) => {
    const h = (_e, s) => cb(s)
    ipcRenderer.on('vg:updateState', h)
    return () => ipcRenderer.removeListener('vg:updateState', h)
  },
})
