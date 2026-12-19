const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("f1DbDesktop", {
  isDesktop: true,
  platform: process.platform,
  openSaveFile: () => ipcRenderer.invoke("desktop:open-save-file"),
  readRecentFile: (filePath) => ipcRenderer.invoke("desktop:read-recent-file", filePath),
  saveFile: (payload) => ipcRenderer.invoke("desktop:save-file", payload),
  listRecents: () => ipcRenderer.invoke("desktop:list-recents"),
  rememberRecent: (filePath) => ipcRenderer.invoke("desktop:remember-recent", filePath),
  forgetRecent: (filePath) => ipcRenderer.invoke("desktop:forget-recent", filePath),
  setUnsavedChanges: (value) => ipcRenderer.send("desktop:set-unsaved-changes", value === true),
  raceMods: {
    getStatus: () => ipcRenderer.invoke("race-mods:status"),
    apply: (request) => ipcRenderer.invoke("race-mods:apply", request),
    resolveInterrupted: (request) => ipcRenderer.invoke("race-mods:resolve-interrupted", request),
    chooseGameFolder: () => ipcRenderer.invoke("race-mods:choose-game-folder"),
  },
});
