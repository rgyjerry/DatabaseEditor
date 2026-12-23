// Connects the Race mods and Interface pages to raceMods.js and interfaceStyles.js. The pages send only
// their choices and yes/no answers; every folder is decided here or picked by the user in the system's
// own dialog.

const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const { execFile } = require("child_process");
const path = require("path");
const { createInterfaceStyles } = require("./interfaceStyles");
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

// Only the editor's own page may ask for changes
function fromAppPage(event) {
  if (!(event?.senderFrame?.url || "").startsWith("app://local/")) {
    throw new Error("Refused: the request didn't come from the editor's own page.");
  }
}

// The four requests both pages make, on channels of their own
function connect(channel, service) {
  const handle = (name, action) => ipcMain.handle(`${channel}:${name}`, (event, request) => {
    fromAppPage(event);
    return action(request, event);
  });

  handle("status", () => service.status());
  handle("apply", (request) => service.apply(request));
  handle("resolve-interrupted", (request) => service.resolveInterrupted(request));
  handle("choose-game-folder", async (_request, event) => {
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: "Choose the F1 Manager 2024 folder",
      message: "Choose the “F1 Manager 2024” folder, the one that holds F1Manager24.exe",
      buttonLabel: "Choose",
      properties: ["openDirectory", "showHiddenFiles"],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { ok: false, code: "canceled", status: await service.status() };
    }
    return service.chooseGameFolder(result.filePaths[0]);
  });
}

function registerGameSwitches() {
  const userData = app.getPath("userData");
  const shared = {
    bottlesDir: crossOverBottlesDir({ home: app.getPath("home"), env: process.env, isPackaged: app.isPackaged }),
    // Both pages remember the chosen game folder in the same place, so it is picked only once.
    settingsDir: path.join(userData, "race-mods-data"),
    isGameRunning,
  };

  connect("race-mods", createRaceMods({
    ...shared,
    setDir: path.join(userData, "race-mods"),
    dataDir: path.join(userData, "race-mods-data"),
  }));
  connect("interface-styles", createInterfaceStyles({
    ...shared,
    setDir: path.join(userData, "interface-styles"),
    dataDir: path.join(userData, "interface-styles-data"),
  }));
}

module.exports = { registerGameSwitches };
