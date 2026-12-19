// Connects the Race mods page to raceMods.js. The page sends only switch states and yes/no answers;
// every folder is decided here or picked by the user in the system's own dialog.

const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const { execFile } = require("child_process");
const path = require("path");
const { createRaceMods, crossOverBottlesDir } = require("./raceMods");

// pgrep answers 0 for "found" and 1 for "not found"; anything else means it couldn't tell.
function isGameRunning() {
  return new Promise((resolve, reject) => {
    execFile("/usr/bin/pgrep", ["-q", "F1Manager24"], { timeout: 5000 }, (error) => {
      if (!error) resolve(true);
      else if (error.code === 1) resolve(false);
      else reject(error);
    });
  });
}

// Only the editor's own page may ask for Race mods changes
function fromAppPage(event) {
  if (!(event?.senderFrame?.url || "").startsWith("app://local/")) {
    throw new Error("Refused: the request didn't come from the editor's own page.");
  }
}

function registerRaceModsIpc() {
  const userData = app.getPath("userData");
  const raceMods = createRaceMods({
    setDir: path.join(userData, "race-mods"),
    dataDir: path.join(userData, "race-mods-data"),
    bottlesDir: crossOverBottlesDir({ home: app.getPath("home"), env: process.env, isPackaged: app.isPackaged }),
    isGameRunning,
  });

  ipcMain.handle("race-mods:status", (event) => {
    fromAppPage(event);
    return raceMods.status();
  });
  ipcMain.handle("race-mods:apply", (event, request) => {
    fromAppPage(event);
    return raceMods.apply(request);
  });
  ipcMain.handle("race-mods:resolve-interrupted", (event, request) => {
    fromAppPage(event);
    return raceMods.resolveInterrupted(request);
  });

  ipcMain.handle("race-mods:choose-game-folder", async (event) => {
    fromAppPage(event);
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: "Choose the F1 Manager 2024 folder",
      message: "Choose the “F1 Manager 2024” folder, the one that holds F1Manager24.exe",
      buttonLabel: "Choose",
      properties: ["openDirectory", "showHiddenFiles"],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { ok: false, code: "canceled", status: await raceMods.status() };
    }
    return raceMods.chooseGameFolder(result.filePaths[0]);
  });
}

module.exports = { registerRaceModsIpc };
