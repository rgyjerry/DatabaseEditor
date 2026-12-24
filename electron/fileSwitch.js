// Copies a checked set of files into and out of one folder of the game, and puts everything back if
// that fails. Race mods (raceMods.js) and interface styles (interfaceStyles.js) both use it; each says
// which folder, which file names and which files a choice needs.
//
// This module has no dependence on Electron: its folders and its "is the game running" check are
// passed in, so it can be tested with plain Node (see tests/raceMods.test.js and
// tests/interfaceStyles.test.js).
//
// How a change is made, and why it survives a failure at any point:
//   1. The whole set is read and checked against its checksums.
//   2. The files about to change are copied to "pending" in the app's own data folder, with a list.
//      While "pending" exists, a change is unfinished.
//   3. New files are written into the game's folder under temporary names, checked, then renamed into place.
//   4. The folder is read again. If it is right, "pending" becomes "previous" (the state before the
//      last change). If anything went wrong, the files are put back from "pending".
// If the app dies in between, the next start finds "pending" and offers to put the files back.

const crypto = require("crypto");
const path = require("path");
const { constants } = require("fs");

const MAX_MANIFEST_BYTES = 1024 * 1024;
const LOCK_STALE_MS = 10 * 60 * 1000;

const SOURCE_PART = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
const SHA256 = /^[0-9a-f]{64}$/;
const TEMP_FILE_END = /^[0-9a-f]{12}-\d+\.tmp$/;

const PAKS_PARTS = ["F1Manager24", "Content", "Paks"];
const GAME_PARTS = ["Steam", "steamapps", "common", "F1 Manager 2024"];

class SwitchError extends Error {
  constructor(code, details = {}) {
    super(code);
    this.code = code;
    this.details = details;
  }
}

const fail = (code, details) => {
  throw new SwitchError(code, details);
};
const sha256 = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
const randomId = () => crypto.randomBytes(6).toString("hex");
const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isMissing = (error) => error?.code === "ENOENT" || error?.code === "ENOTDIR";

// Two such names are one file on most Macs and two on others, so neither can be handled safely.
const differsOnlyInCase = (name, names) => names.some((other) => other !== name && other.toLowerCase() === name.toLowerCase());

// The folder that holds the CrossOver bottles. The override is for trying the app on a made-up
// game folder during development; a packaged app ignores it.
function crossOverBottlesDir({ home, env = {}, isPackaged }) {
  const base = (!isPackaged && env.F1DB_TEST_HOME) || home;
  return path.join(base, "Library", "Application Support", "CrossOver", "Bottles");
}

/* ---- The service -------------------------------------------------------------------------- */

/**
 * @param {object} kind                 What is switched. See RACE_MODS in raceMods.js and INTERFACE_STYLES in
 *                                      interfaceStyles.js.
 * @param {string} kind.folder          The folder below "Paks" the files go into.
 * @param {string} kind.tempTag         Part of the temporary files' names.
 * @param {RegExp} kind.fileName        The only names this switch may ever write or remove.
 * @param {object} kind.words           What the set and its list are called in messages.
 * @param {(raw: any) => object} kind.parseManifest     Checks the list strictly; fails with "set-damaged".
 * @param {(set) => object[]} kind.setFiles             Every file in the set: { name, parts, size, sha256 }.
 * @param {(set, list) => Promise<string[]>} kind.managedNames  The names a change looks after.
 * @param {(set, wanted) => object[] | null} kind.wantedFiles   The files a choice needs; null if there is no such choice.
 * @param {(set, name, sum) => boolean} kind.recognises Whether a file found in the folder is one of ours.
 * @param {() => object} kind.noState                   The page's part of the status when nothing can be read.
 * @param {(set, folder) => Promise<object>} kind.readState     The same, read from the folder. "set" may be null.
 *                                      "folder" has list(), read(names) and, for a file elsewhere in the
 *                                      game, sumOfGameFile(parts).
 * @param {object} options
 * @param {string} options.setDir       The set: manifest.json and files/.
 * @param {string} options.dataDir      The app's own folder for backups and the lock.
 * @param {string} [options.settingsDir]  Where the chosen game folder is remembered; dataDir if not given.
 * @param {string} options.bottlesDir   Where CrossOver keeps its bottles.
 * @param {() => Promise<boolean>} options.isGameRunning  Must reject if it can't tell.
 * @param {object} [options.fs]         fs/promises, or a stand-in for tests.
 */
function createFileSwitch(kind, { setDir, dataDir, settingsDir = dataDir, bottlesDir, isGameRunning, fs = require("fs/promises") }) {
  const { words } = kind;
  const tempPrefix = `.f1dbeditor-${kind.tempTag}-`;
  const isTempFile = (name) => name.startsWith(tempPrefix) && TEMP_FILE_END.test(name.slice(tempPrefix.length));
  const settingsPath = path.join(settingsDir, "settings.json");
  const lockPath = path.join(dataDir, "apply.lock");
  let lockHeld = false;
  let changing = false;
  let queue = Promise.resolve();
  let lastQuestion = null;
  const knownSums = new Map(); // Checksums of the game's large files, by path, size and date

  const lstatOrNull = async (target) => {
    try {
      return await fs.lstat(target);
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  };

  // Never follows a symbolic link at the last step of the path.
  const readPlainFile = async (target) => {
    const handle = await fs.open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      return await handle.readFile();
    } finally {
      await handle.close();
    }
  };

  // The checksum of one of the game's own files, or null if it can't be read. The program is over
  // 500 MB, so it is read in pieces, and again only when its size or date has changed.
  const sumOfGameFile = async (gameDir, parts) => {
    const target = path.join(gameDir, ...parts);
    let handle = null;
    try {
      const { size, mtimeMs } = await fs.stat(target);
      const known = knownSums.get(target);
      if (known?.size === size && known.mtimeMs === mtimeMs) return known.sum;
      handle = await fs.open(target, constants.O_RDONLY);
      const hash = crypto.createHash("sha256");
      const piece = Buffer.allocUnsafe(8 * 1024 * 1024);
      for (;;) {
        const { bytesRead } = await handle.read(piece, 0, piece.length, null);
        if (bytesRead === 0) break;
        hash.update(piece.subarray(0, bytesRead));
      }
      const sum = hash.digest("hex");
      knownSums.set(target, { size, mtimeMs, sum });
      return sum;
    } catch {
      return null;
    } finally {
      await handle?.close().catch(() => {});
    }
  };

  // Creates a file that mustn't exist yet, and makes sure it has reached the disk.
  const writeNewFile = async (target, bytes) => {
    const handle = await fs.open(target, "wx", 0o644);
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
  };

  // Asks the disk to record renames and removals in a folder. Not every disk can; that's harmless.
  const syncFolder = async (target) => {
    try {
      const handle = await fs.open(target, constants.O_RDONLY);
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
    } catch {
      // Best effort only.
    }
  };

  /* The set */

  async function loadSet() {
    const folder = await lstatOrNull(setDir);
    if (!folder) fail("set-missing");
    if (!folder.isDirectory()) fail("set-damaged", { detail: `${words.set} isn't an ordinary folder.` });

    const manifestPath = path.join(setDir, "manifest.json");
    const info = await lstatOrNull(manifestPath);
    if (!info) {
      if ((await fs.readdir(setDir)).every((name) => name.startsWith("."))) fail("set-missing");
      fail("set-damaged", { detail: `${words.list} is missing.` });
    }
    if (!info.isFile() || info.size > MAX_MANIFEST_BYTES) fail("set-damaged", { detail: `${words.list} can't be read.` });

    let raw;
    try {
      raw = JSON.parse((await readPlainFile(manifestPath)).toString("utf8"));
    } catch {
      fail("set-damaged", { detail: `${words.list} can't be read.` });
    }
    const manifest = kind.parseManifest(raw);

    // The checked bytes are kept, so what is written later is exactly what was checked here.
    const contents = new Map();
    for (const file of kind.setFiles(manifest)) contents.set(file.sha256, await readSetFile(file));
    return { ...manifest, contents };
  }

  async function readSetFile(file) {
    const shown = file.parts.slice(1).join("/");
    let target = setDir;
    for (const [index, part] of file.parts.entries()) {
      target = path.join(target, part);
      const info = await lstatOrNull(target);
      if (!info) fail("set-damaged", { detail: `A file is missing: ${shown}` });
      const isLast = index === file.parts.length - 1;
      if (isLast ? !info.isFile() : !info.isDirectory()) fail("set-damaged", { detail: `Not an ordinary file: ${shown}` });
      if (isLast && info.size !== file.size) fail("set-damaged", { detail: `A file has the wrong size: ${shown}` });
    }
    const bytes = await readPlainFile(target);
    if (sha256(bytes) !== file.sha256) fail("set-damaged", { detail: `A file doesn't match its checksum: ${shown}` });
    return bytes;
  }

  /* Game folder */

  async function isGameFolder(target) {
    const paks = path.join(target, ...PAKS_PARTS);
    const checks = [
      path.join(target, "F1Manager24.exe"),
      path.join(paks, "global.utoc"),
      path.join(paks, "pakchunk0-Windows.pak"),
    ];
    for (const check of checks) {
      try {
        if (!(await fs.stat(check)).isFile()) return false;
      } catch {
        return false;
      }
    }
    return true;
  }

  async function readChosenGameDir() {
    try {
      const { gameDir } = JSON.parse(await fs.readFile(settingsPath, "utf8"));
      return typeof gameDir === "string" && path.isAbsolute(gameDir) ? gameDir : null;
    } catch {
      return null;
    }
  }

  async function findGame() {
    const chosen = await readChosenGameDir();
    if (chosen) {
      if (!(await isGameFolder(chosen))) fail("game-not-found", { chosen: true });
      return describeGame(chosen);
    }

    let bottles = [];
    try {
      bottles = await fs.readdir(bottlesDir);
    } catch {
      // No CrossOver here: the user can choose the folder.
    }
    const found = [];
    for (const bottle of bottles.sort()) {
      for (const programs of ["Program Files (x86)", "Program Files"]) {
        const candidate = path.join(bottlesDir, bottle, "drive_c", programs, ...GAME_PARTS);
        if (await isGameFolder(candidate)) found.push(candidate);
      }
    }
    if (found.length === 0) fail("game-not-found");
    if (found.length > 1) fail("several-games");
    return describeGame(found[0]);
  }

  async function describeGame(gameDir) {
    const folderDir = path.join(gameDir, ...PAKS_PARTS, kind.folder);
    const info = await lstatOrNull(folderDir);
    if (info && !info.isDirectory()) fail("mods-folder-unusable");
    // Each game folder has its own backups, so files can't be put back into the wrong one.
    const backupDir = path.join(dataDir, "backups", sha256(Buffer.from(folderDir)).slice(0, 12));
    return {
      gameDir,
      folderDir,
      folderExists: Boolean(info),
      backupDir,
      first: path.join(backupDir, "first"),
      previous: path.join(backupDir, "previous"),
      pending: path.join(backupDir, "pending"),
    };
  }

  // Map of name -> null (absent), { sha256, bytes }, or { unusable: true } for a link or a folder.
  async function readFiles(folderDir, names) {
    const files = new Map();
    for (const name of names) {
      const target = path.join(folderDir, name);
      const info = await lstatOrNull(target);
      if (!info) {
        files.set(name, null);
      } else if (!info.isFile()) {
        files.set(name, { unusable: true });
      } else {
        const bytes = await readPlainFile(target);
        files.set(name, { bytes, sha256: sha256(bytes) });
      }
    }
    return files;
  }

  // Everything in the folder, whoever it belongs to.
  const listFolder = async (game) => (game.folderExists ? fs.readdir(game.folderDir) : []);

  const managedNames = (set, game) => kind.managedNames(set, () => listFolder(game));

  async function gameRunningState() {
    try {
      const running = await isGameRunning();
      return running === true ? "yes" : running === false ? "no" : "unknown";
    } catch {
      return "unknown";
    }
  }

  async function refuseIfGameRunning() {
    const running = await gameRunningState();
    if (running === "yes") fail("game-running");
    if (running !== "no") fail("game-check-failed");
  }

  /* One change at a time, also between two copies of the app */

  // A lock file's owner and age, or null if there is none
  async function readLock(filePath) {
    try {
      const [text, info] = [await fs.readFile(filePath, "utf8"), await fs.stat(filePath)];
      return { pid: Number.parseInt(text, 10), mtimeMs: info.mtimeMs, ino: info.ino };
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  function lockIsLive(lock) {
    if (lock.pid === process.pid || Date.now() - lock.mtimeMs > LOCK_STALE_MS) return false;
    if (!Number.isInteger(lock.pid) || lock.pid <= 0) return false;
    try {
      process.kill(lock.pid, 0);
      return true;
    } catch (error) {
      return error.code === "EPERM";
    }
  }

  // Takes away a lock left by a copy of the app that stopped or hung. It is moved aside first,
  // then checked again: if another copy took the lock in the meantime, it is put back.
  async function clearDeadLock() {
    const seen = await readLock(lockPath);
    if (!seen) return;
    if (lockIsLive(seen)) fail("busy");
    const aside = path.join(dataDir, `lock-dead-${process.pid}-${Date.now()}.tmp`);
    try {
      await fs.rename(lockPath, aside);
    } catch (error) {
      if (isMissing(error)) return;
      throw error;
    }
    const moved = await readLock(aside);
    if (moved && (moved.ino !== seen.ino || moved.pid !== seen.pid || moved.mtimeMs !== seen.mtimeMs)) {
      await fs.link(aside, lockPath).catch(() => {});
      await fs.rm(aside, { force: true }).catch(() => {});
      fail("busy");
    }
    await fs.rm(aside, { force: true });
  }

  async function withLock(action) {
    if (lockHeld) fail("busy");
    lockHeld = true;
    try {
      await fs.mkdir(dataDir, { recursive: true });
      await clearDeadLock();
      // Written first and linked into place second, so a lock always says whose it is.
      const draft = path.join(dataDir, `lock-${process.pid}.tmp`);
      await fs.rm(draft, { force: true });
      await writeNewFile(draft, String(process.pid));
      try {
        await fs.link(draft, lockPath);
      } catch (error) {
        if (error.code === "EEXIST") fail("busy");
        throw error;
      } finally {
        await fs.rm(draft, { force: true }).catch(() => {});
      }
      try {
        return await action();
      } finally {
        await fs.rm(lockPath, { force: true }).catch(() => {});
      }
    } finally {
      lockHeld = false;
    }
  }

  // Reads wait for a change that is under way, so the page never sees a half-made one.
  function inTurn(action) {
    const result = queue.then(action);
    queue = result.catch(() => {});
    return result;
  }

  /* Backups */

  async function removeLeftovers(game) {
    for (const name of await fs.readdir(game.backupDir)) {
      if (/^(?:first|pending|old)-[0-9a-f]{12}$/.test(name)) {
        await fs.rm(path.join(game.backupDir, name), { recursive: true, force: true });
      }
    }
  }

  // The folder as it was before this app first changed it. Made once and never replaced.
  async function keepFirstBackup(game) {
    if (await lstatOrNull(game.first)) return;
    const draft = path.join(game.backupDir, `first-${randomId()}`);
    await fs.mkdir(draft);
    if (game.folderExists) {
      await fs.cp(game.folderDir, path.join(draft, kind.folder.replace("~", "")), {
        recursive: true,
        verbatimSymlinks: true,
        mode: constants.COPYFILE_FICLONE,
        filter: (source) => !isTempFile(path.basename(source)),
      });
    }
    await writeNewFile(path.join(draft, "info.json"), JSON.stringify({
      created: new Date().toISOString(),
      modsFolder: game.folderDir,
      modsFolderExisted: game.folderExists,
    }, null, 2));
    await fs.rename(draft, game.first);
    await syncFolder(game.backupDir);
  }

  async function makePending(game, steps) {
    const draft = path.join(game.backupDir, `pending-${randomId()}`);
    await fs.mkdir(path.join(draft, "files"), { recursive: true });
    for (const { name, before } of steps) {
      if (!before) continue;
      const copy = path.join(draft, "files", name);
      await writeNewFile(copy, before.bytes);
      if (sha256(await readPlainFile(copy)) !== before.sha256) fail("backup-failed");
    }
    // The "mods" in these keys is from before there were styles. Kept, so older backups stay readable.
    await writeNewFile(path.join(draft, "info.json"), JSON.stringify({
      created: new Date().toISOString(),
      modsFolder: game.folderDir,
      modsFolderExisted: game.folderExists,
      files: steps.map(({ name, before, after }) => ({
        name,
        before: before ? before.sha256 : null,
        after: after ? after.sha256 : null,
      })),
    }, null, 2));
    await fs.rename(draft, game.pending);
    await syncFolder(game.backupDir);
  }

  async function readPending(game) {
    const info = JSON.parse((await readPlainFile(path.join(game.pending, "info.json"))).toString("utf8"));
    const isSum = (value) => value === null || (typeof value === "string" && SHA256.test(value));
    const usable = Array.isArray(info?.files) && info.files.every((file) =>
      typeof file?.name === "string" && kind.fileName.test(file.name) && isSum(file.before) && isSum(file.after));
    if (!usable) fail("backup-unreadable");
    return info;
  }

  // "pending" becomes "previous": the state before the last change.
  async function finishPending(game) {
    const old = path.join(game.backupDir, `old-${randomId()}`);
    if (await lstatOrNull(game.previous)) await fs.rename(game.previous, old);
    await fs.rename(game.pending, game.previous);
    await syncFolder(game.backupDir);
    await fs.rm(old, { recursive: true, force: true }).catch(() => {});
  }

  async function discardPending(game) {
    const old = path.join(game.backupDir, `old-${randomId()}`);
    await fs.rename(game.pending, old);
    // Whatever can't be deleted now is cleared before the next change.
    await fs.rm(old, { recursive: true, force: true }).catch(() => {});
  }

  /* Writing to the game folder */

  async function removeTempFiles(folderDir) {
    if (!(await lstatOrNull(folderDir))) return;
    for (const name of await fs.readdir(folderDir)) {
      if (isTempFile(name)) await fs.unlink(path.join(folderDir, name));
    }
  }

  // Writes the new files under temporary names and checks them. Nothing is replaced yet.
  async function stage(folderDir, steps) {
    const id = randomId();
    const staged = [];
    for (const [index, step] of steps.entries()) {
      if (!step.after) {
        staged.push({ ...step, temp: null });
        continue;
      }
      const temp = path.join(folderDir, `${tempPrefix}${id}-${index}.tmp`);
      await writeNewFile(temp, step.after.bytes);
      if (sha256(await readPlainFile(temp)) !== step.after.sha256) fail("copy-mismatch");
      staged.push({ ...step, temp });
    }
    return staged;
  }

  async function commit(folderDir, staged) {
    for (const { name, temp } of staged) {
      const target = path.join(folderDir, name);
      if (temp) await fs.rename(temp, target);
      else await fs.unlink(target);
    }
    await syncFolder(folderDir);
  }

  const matches = (file, sum) => (file ? file.sha256 === sum : sum === null);

  // Puts back the files listed in "pending". Safe to run again if it is itself interrupted.
  async function putBack(game) {
    const info = await readPending(game);
    const steps = [];
    const current = await readFiles(game.folderDir, info.files.map((file) => file.name));
    for (const { name, before } of info.files) {
      if (matches(current.get(name), before)) continue;
      let after = null;
      if (before) {
        const bytes = await readPlainFile(path.join(game.pending, "files", name));
        if (sha256(bytes) !== before) fail("backup-unreadable");
        after = { bytes, sha256: before };
      }
      steps.push({ name, after });
    }

    await removeTempFiles(game.folderDir);
    if (steps.some((step) => step.after)) await fs.mkdir(game.folderDir, { recursive: true });
    await commit(game.folderDir, await stage(game.folderDir, steps));

    const result = await readFiles(game.folderDir, info.files.map((file) => file.name));
    if (!info.files.every(({ name, before }) => matches(result.get(name), before))) fail("put-back-mismatch");
    // Remove a folder the change created, but only if it is empty.
    if (!info.modsFolderExisted) await fs.rmdir(game.folderDir).catch(() => {});
  }

  // Returns null if the user has agreed to exactly these files; otherwise the question to ask.
  function askAbout(kind, files, agreed) {
    if (files.length === 0) return null;
    const question = JSON.stringify([kind, files.map(({ name, sha256: sum, action }) => [name, sum, action])]);
    const answered = agreed === true && lastQuestion === question;
    lastQuestion = answered ? null : question;
    return answered ? null : { ok: false, code: "confirm-unrecognised", files: files.map(({ name, action }) => ({ name, action })) };
  }

  // Whether the folder holds exactly these files (name -> { sha256 } or null), as far as they are ours to look after.
  async function folderHolds(set, game, expected) {
    const names = [...new Set([...expected.keys(), ...(await managedNames(set, { ...game, folderExists: true }))])];
    const found = await readFiles(game.folderDir, names);
    return names.every((name) => matches(found.get(name), expected.get(name)?.sha256 ?? null));
  }

  async function applyLocked(wanted, replaceUnrecognised) {
    const set = await loadSet();
    const wantedFiles = kind.wantedFiles(set, wanted);
    if (!wantedFiles) fail("bad-request");

    const game = await findGame();
    await refuseIfGameRunning();
    if (await lstatOrNull(game.pending)) fail("interrupted");

    const names = await managedNames(set, game);
    const current = await readFiles(game.folderDir, names);
    const unusable = names.filter((name) => current.get(name)?.unusable || !kind.fileName.test(name) || differsOnlyInCase(name, names));
    if (unusable.length > 0) fail("not-ordinary-files", { files: unusable.map((name) => ({ name })) });

    const after = new Map(names.map((name) => [name, null]));
    for (const file of wantedFiles) after.set(file.name, { sha256: file.sha256, bytes: set.contents.get(file.sha256) });
    const steps = names
      .map((name) => ({ name, before: current.get(name), after: after.get(name) }))
      .filter((step) => !matches(step.before, step.after ? step.after.sha256 : null));
    if (steps.length === 0) return { ok: true, changed: false };

    const unrecognised = steps
      .filter(({ name, before }) => before && !kind.recognises(set, name, before.sha256))
      .map(({ name, before, after: next }) => ({ name, sha256: before.sha256, action: next ? "replace" : "remove" }));
    const question = askAbout("apply", unrecognised, replaceUnrecognised);
    if (question) return question;

    await fs.mkdir(game.backupDir, { recursive: true });
    await removeLeftovers(game);
    await keepFirstBackup(game);
    await makePending(game, steps);

    let committing = false;
    try {
      // The last check before the game folder is written to.
      await refuseIfGameRunning();
      await removeTempFiles(game.folderDir);
      if (!game.folderExists) await fs.mkdir(game.folderDir);
      const staged = await stage(game.folderDir, steps);

      if (!(await folderHolds(set, game, current))) fail("folder-changed");

      committing = true;
      await commit(game.folderDir, staged);
      if (!(await folderHolds(set, game, after))) fail("copy-mismatch");
    } catch (error) {
      return undoFailedChange(game, error, committing);
    }

    // The files are right. If this last step fails, the next status check finishes it.
    await finishPending(game).catch(() => {});
    return { ok: true, changed: true };
  }

  async function undoFailedChange(game, error, committing) {
    try {
      if (committing) {
        await putBack(game);
      } else {
        // No file has been replaced or removed yet; only our own temporary files can be there.
        await removeTempFiles(game.folderDir);
        if (!game.folderExists) await fs.rmdir(game.folderDir).catch(() => {});
      }
      await discardPending(game);
    } catch {
      return { ok: false, code: "failed-not-put-back" };
    }
    if (!committing && error instanceof SwitchError && error.code !== "copy-mismatch") throw error;
    return { ok: false, code: committing ? "failed-put-back" : "failed-nothing-changed" };
  }

  async function resolveLocked(putFilesBack, replaceUnrecognised) {
    const game = await findGame();
    if (!(await lstatOrNull(game.pending))) return { ok: true, changed: false };
    await refuseIfGameRunning();

    if (!putFilesBack) {
      await removeTempFiles(game.folderDir);
      await finishPending(game);
      return { ok: true, changed: false };
    }

    let info;
    try {
      info = await readPending(game);
    } catch {
      fail("backup-unreadable");
    }
    const current = await readFiles(game.folderDir, info.files.map((file) => file.name));
    const unusable = info.files.filter(({ name }) => current.get(name)?.unusable);
    if (unusable.length > 0) fail("not-ordinary-files", { files: unusable.map(({ name }) => ({ name })) });
    const unrecognised = info.files
      .filter(({ name, before, after }) => current.get(name) && !matches(current.get(name), before) && !matches(current.get(name), after))
      .map(({ name, before }) => ({ name, sha256: current.get(name).sha256, action: before ? "replace" : "remove" }));
    const question = askAbout("put-back", unrecognised, replaceUnrecognised);
    if (question) return question;

    try {
      await refuseIfGameRunning();
      await putBack(game);
    } catch (error) {
      if (error instanceof SwitchError && ["game-running", "game-check-failed", "backup-unreadable"].includes(error.code)) throw error;
      return { ok: false, code: "failed-not-put-back" };
    }
    await discardPending(game);
    return { ok: true, changed: true };
  }

  // Runs a change, turns every failure into a plain result, and adds the state read back afterwards.
  async function change(action) {
    if (changing) return { ok: false, code: "busy", status: await status() };
    changing = true;
    let result;
    try {
      result = await inTurn(() => withLock(action));
    } catch (error) {
      result = error instanceof SwitchError
        ? { ok: false, code: error.code, ...error.details }
        : { ok: false, code: "failed-nothing-changed" };
    } finally {
      changing = false;
    }
    return { ...result, status: await status() };
  }

  /* What the page may ask for */

  async function readStatus() {
    const result = {
      setProblem: null,
      gameProblem: null,
      gameDir: null,
      gameRunning: await gameRunningState(),
      interrupted: false,
      busy: false,
      ...kind.noState(),
    };

    let set = null;
    try {
      set = await loadSet();
    } catch (error) {
      result.setProblem = error instanceof SwitchError
        ? { code: error.code, detail: error.details.detail ?? "" }
        : { code: "set-damaged", detail: `${words.set} can't be read.` };
    }

    try {
      const game = await findGame();
      result.gameDir = game.gameDir;
      if (await lstatOrNull(game.pending)) {
        const lock = await readLock(lockPath);
        if (lock && lockIsLive(lock)) result.busy = true;
        else result.interrupted = !(await finishIfComplete(game));
      }
      Object.assign(result, await kind.readState(set, {
        list: () => listFolder(game),
        read: (names) => readFiles(game.folderDir, names),
        sumOfGameFile: (parts) => sumOfGameFile(game.gameDir, parts),
      }));
    } catch (error) {
      Object.assign(result, kind.noState());
      result.gameProblem = error instanceof SwitchError
        ? { code: error.code, chosen: error.details.chosen === true }
        : { code: "game-unreadable" };
    }
    return result;
  }

  // The app died after the last file was in place: the change is complete, only the bookkeeping isn't.
  async function finishIfComplete(game) {
    try {
      const info = await readPending(game);
      const current = await readFiles(game.folderDir, info.files.map((file) => file.name));
      if (!info.files.every(({ name, after }) => matches(current.get(name), after))) return false;
      await withLock(() => finishPending(game));
      return true;
    } catch {
      return false;
    }
  }

  function status() {
    return inTurn(readStatus);
  }

  // "wanted" is what kind.wantedFiles understands; null means the request made no sense.
  async function apply(wanted, replaceUnrecognised) {
    if (wanted === null) return { ok: false, code: "bad-request", status: await status() };
    return change(() => applyLocked(wanted, replaceUnrecognised));
  }

  async function resolveInterrupted(request) {
    if (typeof request?.putBack !== "boolean") return { ok: false, code: "bad-request", status: await status() };
    return change(() => resolveLocked(request.putBack, request.replaceUnrecognised === true));
  }

  // Only main.js calls this, with a folder the user picked in the system's dialog. A folder inside
  // the game's own folder is accepted too.
  async function chooseGameFolder(chosen) {
    let target = path.resolve(chosen);
    for (let level = 0; level < 5; level += 1) {
      if (await isGameFolder(target)) {
        try {
          await fs.mkdir(settingsDir, { recursive: true });
          const draft = path.join(settingsDir, `settings-${randomId()}.tmp`);
          await writeNewFile(draft, JSON.stringify({ gameDir: target }, null, 2));
          await fs.rename(draft, settingsPath);
        } catch {
          return { ok: false, code: "folder-not-remembered", status: await status() };
        }
        return { ok: true, status: await status() };
      }
      target = path.dirname(target);
    }
    return { ok: false, code: "not-game-folder", status: await status() };
  }

  return { status, apply, resolveInterrupted, chooseGameFolder };
}

module.exports = { createFileSwitch, crossOverBottlesDir, fail, isPlainObject, SHA256, SOURCE_PART };
