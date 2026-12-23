const { contextBridge, ipcRenderer, webUtils } = require("electron");

// What the Race mods and Interface pages may ask for (gameSwitchIpc.js)
const gameSwitch = (channel) => ({
  getStatus: () => ipcRenderer.invoke(`${channel}:status`),
  apply: (request) => ipcRenderer.invoke(`${channel}:apply`, request),
  resolveInterrupted: (request) => ipcRenderer.invoke(`${channel}:resolve-interrupted`, request),
  chooseGameFolder: () => ipcRenderer.invoke(`${channel}:choose-game-folder`),
});

contextBridge.exposeInMainWorld("f1DbDesktop", {
  isDesktop: true,
  platform: process.platform,
  openSaveFile: () => ipcRenderer.invoke("desktop:open-save-file"),
  // Recent saves are named by id; their paths stay in the main process.
  readRecentFile: (recentId) => ipcRenderer.invoke("desktop:read-recent-file", recentId),
  // Adds a file the user dropped on the window to the recent list and returns its id (or null).
  // The path comes from the File itself (File.path went in Electron 32), so the page can't
  // name a path of its own.
  rememberDroppedFile: (file) => {
    let filePath = "";
    try {
      filePath = webUtils.getPathForFile(file);
    } catch {
      return Promise.resolve(null);
    }
    return filePath ? ipcRenderer.invoke("desktop:remember-dropped-file", filePath) : Promise.resolve(null);
  },
  saveFile: (payload) => ipcRenderer.invoke("desktop:save-file", payload),
  listRecents: () => ipcRenderer.invoke("desktop:list-recents"),
  forgetRecent: (recentId) => ipcRenderer.invoke("desktop:forget-recent", recentId),
  raceMods: gameSwitch("race-mods"),
  interfaceStyles: gameSwitch("interface-styles"),
});
