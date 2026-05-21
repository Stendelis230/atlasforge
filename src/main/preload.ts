import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  runPipeline: (opts: unknown) => ipcRenderer.invoke('pipeline:run', opts),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  getImagesFromFolder: (folderPath: string) => ipcRenderer.invoke('folder:getImages', folderPath),
  selectOutputFolder: () => ipcRenderer.invoke('dialog:selectOutputFolder'),
  onMenuOpenFolder: (cb: (folderPath: string) => void) =>
    ipcRenderer.on('menu:openFolder', (_e, folderPath) => cb(folderPath)),
  onMenuExport: (cb: () => void) =>
    ipcRenderer.on('menu:export', () => cb()),
  onMenuGuide: (cb: (section?: string) => void) =>
    ipcRenderer.on('menu:guide', (_e, section?: string) => cb(section)),
});
