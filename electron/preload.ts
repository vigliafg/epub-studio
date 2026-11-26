import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('epubStudio', {
  isDesktop: true,
  info: () => ipcRenderer.invoke('app:info'),

  openEpubDialog: () => ipcRenderer.invoke('dialog:openEpub'),
  readFile: (p: string) => ipcRenderer.invoke('file:read', p),
  writeFile: (p: string, data: Uint8Array) => ipcRenderer.invoke('file:write', p, data),
  saveEpubAs: (suggested: string, data: Uint8Array) => ipcRenderer.invoke('dialog:saveEpub', suggested, data),
  saveFileAs: (suggested: string, ext: string, data: Uint8Array) =>
    ipcRenderer.invoke('dialog:saveFile', suggested, ext, data),
  pickDirectory: () => ipcRenderer.invoke('dialog:pickDirectory'),
  showItem: (p: string) => ipcRenderer.invoke('shell:showItem', p),

  library: {
    list: () => ipcRenderer.invoke('library:list'),
    add: (record: unknown) => ipcRenderer.invoke('library:add', record),
    update: (id: string, patch: unknown) => ipcRenderer.invoke('library:update', id, patch),
    remove: (id: string) => ipcRenderer.invoke('library:remove', id),
  },

  calibre: {
    status: () => ipcRenderer.invoke('calibre:status'),
    invoke: (cmd: string, args: Record<string, unknown>) => ipcRenderer.invoke('calibre:invoke', cmd, args),
    openEditor: (filePath: string) => ipcRenderer.invoke('calibre:openEditor', filePath),
  },
});
