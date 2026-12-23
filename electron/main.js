const { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, shell } = require("electron");
const crypto = require("crypto");
const fs = require("fs/promises");
const path = require("path");
const { pathToFileURL } = require("url");
const { registerGameSwitches } = require("./gameSwitchIpc");
const { writeFileAtomic } = require("./atomicWrite");

protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const APP_HOST = "local";

function getAppRoot() {
  return path.join(__dirname, "..");
}

function getDistPath() {
  return path.join(getAppRoot(), "dist");
}

function getRecentsPath() {
  return path.join(app.getPath("userData"), "recent-files.json");
}

/** The file under dist/ that an app:// path names, or null if it names anything outside dist/ or is malformed. */
function safeDistPath(urlPathname) {
  let requestedPath;
  try {
    requestedPath = decodeURIComponent(urlPathname === "/" ? "/index.html" : urlPathname);
  } catch {
    return null;
  }
  const relativePath = requestedPath.replace(/^\/+/, "");
  const distRoot = path.normalize(getDistPath());
  const resolvedPath = path.normalize(path.join(distRoot, relativePath));

  // A folder check, not a text prefix: "dist-old/…" must not pass as "dist/…"
  if (!resolvedPath.startsWith(distRoot + path.sep)) {
    return null;
  }

  return resolvedPath;
}

/** Only the app's own page may use the desktop bridge. */
function isFromAppPage(event) {
  const url = event?.senderFrame?.url || "";
  return url.startsWith(`app://${APP_HOST}/`);
}

function checkSender(event) {
  if (!isFromAppPage(event)) {
    throw new Error("Refused: the request didn't come from the editor's own page.");
  }
}

/** Opens a link in the user's browser: https only, never files or other schemes. */
function openInBrowser(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return;
  }
  if (parsed.protocol === "https:") {
    shell.openExternal(parsed.toString());
  }
}

// The recent list lives here, in the main process. The page sees each entry's id, name and
// date, never its path, and can only ask to open an entry by id, so script in the page can't
// read files the user didn't choose.
async function readRecents() {
  try {
    const raw = await fs.readFile(getRecentsPath(), "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.path === "string" && path.isAbsolute(item.path))
      .map((item) => ({ ...item, id: typeof item.id === "string" && item.id ? item.id : crypto.randomUUID() }));
  } catch {
    return [];
  }
}

function publicRecent(item) {
  return { id: item.id, name: item.name, lastOpened: item.lastOpened };
}

async function writeRecents(recents) {
  await fs.mkdir(path.dirname(getRecentsPath()), { recursive: true });
  await fs.writeFile(getRecentsPath(), JSON.stringify(recents.slice(0, 12), null, 2));
}

/** Puts a file the user chose or dropped at the top of the recent list; returns its entry. */
async function rememberRecent(absolutePath) {
  const all = await readRecents();
  const previous = all.find((item) => item.path === absolutePath);
  const entry = {
    id: previous?.id || crypto.randomUUID(),
    name: path.basename(absolutePath),
    path: absolutePath,
    lastOpened: new Date().toISOString(),
  };
  await writeRecents([entry, ...all.filter((item) => item.path !== absolutePath)]);
  return entry;
}

async function listExistingRecents() {
  const recents = await readRecents();
  const existing = [];

  for (const item of recents) {
    if (!item?.path) continue;
    try {
      await fs.access(item.path);
      existing.push(item);
    } catch {
      // Drop stale paths from the stored list.
    }
  }

  await writeRecents(existing);
  return existing.map(publicRecent);
}

/** Reads a file the user chose (dialog, drop or recent list) and gives the page its bytes and recent id. */
async function readFilePayload(absolutePath) {
  const bytes = await fs.readFile(absolutePath);
  const entry = await rememberRecent(absolutePath);
  return { name: entry.name, recentId: entry.id, bytes };
}

function registerAppProtocol() {
  protocol.handle("app", async (request) => {
    const url = new URL(request.url);

    if (url.host !== APP_HOST) {
      return new Response("Not found", { status: 404 });
    }

    const filePath = safeDistPath(url.pathname);
    if (!filePath) {
      return new Response("Bad request", { status: 400 });
    }
    return net.fetch(pathToFileURL(filePath).toString());
  });
}

/**
 * Electron's default menu, except that on macOS the View menu has no "Toggle Full Screen" of
 * its own: macOS adds its full-screen item to the View menu itself, so the default menu
 * listed it twice.
 */
function applicationMenu() {
  const isMac = process.platform === "darwin";
  return Menu.buildFromTemplate([
    ...(isMac ? [{ role: "appMenu" }] : []),
    { role: "fileMenu" },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        ...(isMac ? [] : [{ type: "separator" }, { role: "togglefullscreen" }]),
      ],
    },
    { role: "windowMenu" },
  ]);
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 1120,
    minHeight: 760,
    title: "F1 Manager Database Editor",
    backgroundColor: "#0f0f10",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    openInBrowser(url);
    return { action: "deny" };
  });

  // The window only ever shows the app's own page; a dropped file or a link goes to the browser
  // if it is an https address and is otherwise ignored.
  window.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(`app://${APP_HOST}/`)) {
      event.preventDefault();
      openInBrowser(url);
    }
  });

  // While the open save has unsaved edits, the page's beforeunload handler holds back anything
  // that would unload it: closing the window, quitting, View > Reload or its shortcut. Ask here;
  // "Discard changes" lets it go ahead.
  window.webContents.on("will-prevent-unload", (event) => {
    const choice = dialog.showMessageBoxSync(window, {
      type: "warning",
      buttons: ["Cancel", "Discard changes"],
      defaultId: 0,
      cancelId: 0,
      message: "Discard unsaved changes?",
      detail: "The open save has edits that haven't been exported yet. If you close or reload the editor now, they are lost.",
    });
    if (choice === 1) {
      event.preventDefault();
    }
  });

  window.loadURL(`app://${APP_HOST}/index.html`);
}

function registerIpc() {
  ipcMain.handle("desktop:open-save-file", async (event) => {
    checkSender(event);
    const result = await dialog.showOpenDialog({
      title: "Open F1 Manager save",
      properties: ["openFile"],
      filters: [
        { name: "F1 Manager saves", extensions: ["sav"] },
        { name: "All files", extensions: ["*"] },
      ],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true };
    }

    return readFilePayload(path.resolve(result.filePaths[0]));
  });

  ipcMain.handle("desktop:read-recent-file", async (event, recentId) => {
    checkSender(event);
    const entry = (await readRecents()).find((item) => item.id === recentId);
    if (!entry) {
      throw new Error("That save is no longer in the recent list.");
    }
    return readFilePayload(entry.path);
  });

  // A file dropped on the window: the preload finds its path with webUtils, so the page
  // can only add files the user actually dropped.
  ipcMain.handle("desktop:remember-dropped-file", async (event, filePath) => {
    checkSender(event);
    if (typeof filePath !== "string" || !path.isAbsolute(filePath)) return null;
    const info = await fs.stat(filePath);
    if (!info.isFile()) return null;
    const entry = await rememberRecent(path.resolve(filePath));
    return entry.id;
  });

  ipcMain.handle("desktop:save-file", async (event, payload) => {
    checkSender(event);
    const defaultName = payload?.defaultName || "save.sav";
    const result = await dialog.showSaveDialog({
      title: "Save exported file",
      defaultPath: defaultName,
    });

    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }

    const bytes = payload?.bytes;
    const buffer = Buffer.isBuffer(bytes)
      ? bytes
      : Buffer.from(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes);

    // The file being replaced is kept as "<name>.bak", one per save
    await writeFileAtomic(result.filePath, buffer, { backup: true });
    return { canceled: false, path: result.filePath };
  });

  ipcMain.handle("desktop:list-recents", async (event) => {
    checkSender(event);
    return listExistingRecents();
  });

  ipcMain.handle("desktop:forget-recent", async (event, recentId) => {
    checkSender(event);
    const recents = (await readRecents()).filter((item) => item.id !== recentId);
    await writeRecents(recents);
    return recents.map(publicRecent);
  });
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(applicationMenu());
  registerAppProtocol();
  registerIpc();
  registerGameSwitches();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
