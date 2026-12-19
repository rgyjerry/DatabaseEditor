// Switches the race mods on and off by copying their files into and out of the game's "~mods" folder.
//
// This module has no dependence on Electron: its folders and its "is the game running" check are
// passed in, so it can be tested with plain Node (see tests/raceMods.test.js).
//
// How a change is made, and why it survives a failure at any point:
//   1. The whole mod set is read and checked against its checksums.
//   2. The files about to change are copied to "pending" in the app's own data folder, with a list.
//      While "pending" exists, a change is unfinished.
//   3. New files are written into "~mods" under temporary names, checked, then renamed into place.
//   4. The folder is read again. If it is right, "pending" becomes "previous" (the state before the
//      last change). If anything went wrong, the files are put back from "pending".
// If the app dies in between, the next start finds "pending" and offers to put the files back.

const crypto = require("crypto");
const path = require("path");
const { constants } = require("fs");

const FORMAT = 1;
const EXTENSIONS = ["pak", "ucas", "utoc"];
const MAX_SWITCHES = 10;
const MAX_MANIFEST_BYTES = 1024 * 1024;
const LOCK_STALE_MS = 10 * 60 * 1000;

const ARCHIVE_NAME = /^zzz_Realism_[A-Za-z0-9]+(?:_[A-Za-z0-9]+)*$/;
const MOD_FILE_NAME = /^zzz_Realism_[A-Za-z0-9]+(?:_[A-Za-z0-9]+)*\.(?:pak|ucas|utoc)$/;
const REALISM_FILE = /^zzz_Realism_/i;
const SOURCE_PART = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
const SWITCH_ID = /^[a-z][a-z0-9_-]{0,39}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const TEMP_FILE = /^\.f1dbeditor-racemods-[0-9a-f]{12}-\d+\.tmp$/;

const PAKS_PARTS = ["F1Manager24", "Content", "Paks"];
const MODS_FOLDER = "~mods";
const GAME_PARTS = ["Steam", "steamapps", "common", "F1 Manager 2024"];

class RaceModsError extends Error {
  constructor(code, details = {}) {
    super(code);
    this.code = code;
    this.details = details;
  }
}

const fail = (code, details) => {
  throw new RaceModsError(code, details);
};
const sha256 = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
const randomId = () => crypto.randomBytes(6).toString("hex");
const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isMissing = (error) => error?.code === "ENOENT" || error?.code === "ENOTDIR";

// The folder that holds the CrossOver bottles. The override is for trying the app on a made-up
// game folder during development; a packaged app ignores it.
function crossOverBottlesDir({ home, env = {}, isPackaged }) {
  const base = (!isPackaged && env.F1DB_TEST_HOME) || home;
  return path.join(base, "Library", "Application Support", "CrossOver", "Bottles");
}

/* ---- The mod set ------------------------------------------------------------------------- */

function combinations(ids) {
  return Array.from({ length: 2 ** ids.length }, (_, bits) =>
    new Map(ids.map((id, index) => [id, Boolean(bits & (1 << index))])));
}

function matchingVariants(archive, states) {
  return archive.variants.filter((variant) =>
    [...variant.when].every(([id, wanted]) => states.get(id) === wanted));
}

const ABSENT = "absent";

// What an archive's three files look like, in one string: "absent" or their checksums.
function wantedSignature(archive, states) {
  const [variant] = matchingVariants(archive, states);
  return variant ? variant.files.map((file) => file.sha256).join(" ") : ABSENT;
}

// Checks a parsed manifest strictly and returns it in the shape the rest of the module uses.
function parseManifest(raw) {
  const bad = (detail) => fail("set-damaged", { detail });

  if (!isPlainObject(raw)) bad("The list of mods can't be read.");
  if (raw.format !== FORMAT) fail("set-unknown-format");
  if (!Array.isArray(raw.switches) || raw.switches.length < 1 || raw.switches.length > MAX_SWITCHES) {
    bad("The list of switches is missing or has the wrong length.");
  }
  if (!Array.isArray(raw.archives) || raw.archives.length < 1) bad("The list of mod files is missing.");

  const isText = (value, max) => typeof value === "string" && value.length <= max;
  const ids = new Set();
  const switches = raw.switches.map((item) => {
    if (!isPlainObject(item) || typeof item.id !== "string" || !SWITCH_ID.test(item.id)) bad("A switch has no usable id.");
    if (ids.has(item.id)) bad("Two switches have the same id.");
    if (!isText(item.name, 100) || !item.name.trim()) bad("A switch has no name.");
    if (!isText(item.description, 1000) || !isText(item.note ?? "", 1000)) bad("A switch has an unusable description.");
    ids.add(item.id);
    return { id: item.id, name: item.name, description: item.description, note: item.note ?? "" };
  });

  const archiveNames = new Set();
  const archives = raw.archives.map((archive) => {
    if (!isPlainObject(archive) || typeof archive.name !== "string" || !ARCHIVE_NAME.test(archive.name)) {
      bad("A mod has a name that isn't allowed.");
    }
    if (archiveNames.has(archive.name.toLowerCase())) bad("Two mods have the same name.");
    archiveNames.add(archive.name.toLowerCase());
    if (!Array.isArray(archive.variants) || archive.variants.length < 1) bad("A mod has no files.");

    const variants = archive.variants.map((variant) => {
      if (!isPlainObject(variant) || !isPlainObject(variant.when)) bad("A mod doesn't say when it is used.");
      const when = new Map(Object.entries(variant.when));
      if (when.size === 0) bad("A mod doesn't belong to any switch.");
      for (const [id, wanted] of when) {
        if (!ids.has(id) || typeof wanted !== "boolean") bad("A mod refers to a switch that doesn't exist.");
      }
      if (!Array.isArray(variant.files) || variant.files.length !== EXTENSIONS.length) bad("A mod doesn't have three files.");

      const byName = new Map();
      for (const file of variant.files) {
        if (!isPlainObject(file) || typeof file.name !== "string" || typeof file.source !== "string") bad("A file entry is incomplete.");
        const parts = file.source.split("/");
        if (parts.length < 2 || parts[0] !== "files" || !parts.every((part) => SOURCE_PART.test(part))) {
          bad("A file's place in the set isn't allowed.");
        }
        if (!Number.isSafeInteger(file.size) || file.size < 0 || typeof file.sha256 !== "string" || !SHA256.test(file.sha256)) {
          bad("A file has no usable size or checksum.");
        }
        byName.set(file.name, { name: file.name, parts, size: file.size, sha256: file.sha256 });
      }
      // Exactly the archive's own three names, so no entry can point anywhere else in "~mods".
      const files = EXTENSIONS.map((extension) => byName.get(`${archive.name}.${extension}`));
      if (files.some((file) => !file)) bad("A mod's files don't carry its name.");
      return { when, files };
    });
    return { name: archive.name, variants };
  });

  // Every mix of switches must give a different set of files; otherwise the folder couldn't tell us
  // which switches are on.
  const seen = new Set();
  for (const states of combinations([...ids])) {
    if (archives.some((archive) => matchingVariants(archive, states).length > 1)) bad("A mod has two versions for the same switches.");
    const signature = archives.map((archive) => wantedSignature(archive, states)).join("|");
    if (seen.has(signature)) bad("Two mixes of switches use the same files.");
    seen.add(signature);
  }

  return { switches, archives };
}

/* ---- Reading the switches from the folder ------------------------------------------------- */

function archiveSignature(archive, current) {
  const files = EXTENSIONS.map((extension) => current.get(`${archive.name}.${extension}`));
  if (files.every((file) => !file)) return ABSENT;
  return files.every((file) => file?.sha256) ? files.map((file) => file.sha256).join(" ") : "mixed";
}

// "on", "off" or "changed" for each switch. A switch counts as on or off only if every mod it
// affects agrees.
function readSwitchStates(manifest, current) {
  const found = new Map(manifest.switches.map(({ id }) => [id, { values: new Set(), changed: false }]));

  for (const archive of manifest.archives) {
    const ids = [...new Set(archive.variants.flatMap((variant) => [...variant.when.keys()]))];
    const signature = archiveSignature(archive, current);
    const possible = combinations(ids).filter((states) => wantedSignature(archive, states) === signature);

    for (const id of ids) {
      const values = new Set(possible.map((states) => states.get(id)));
      if (values.size === 0) found.get(id).changed = true;
      if (values.size === 1) found.get(id).values.add([...values][0]);
    }
  }

  return new Map([...found].map(([id, { values, changed }]) =>
    [id, changed || values.size !== 1 ? "changed" : values.has(true) ? "on" : "off"]));
}

/* ---- The service -------------------------------------------------------------------------- */

/**
 * @param {object} options
 * @param {string} options.setDir       The mod set: manifest.json and files/.
 * @param {string} options.dataDir      The app's own folder for backups, the lock and the remembered game folder.
 * @param {string} options.bottlesDir   Where CrossOver keeps its bottles.
 * @param {() => Promise<boolean>} options.isGameRunning  Must reject if it can't tell.
 * @param {object} [options.fs]         fs/promises, or a stand-in for tests.
 */
function createRaceMods({ setDir, dataDir, bottlesDir, isGameRunning, fs = require("fs/promises") }) {
  const settingsPath = path.join(dataDir, "settings.json");
  const lockPath = path.join(dataDir, "apply.lock");
  let lockHeld = false;
  let changing = false;
  let queue = Promise.resolve();
  let lastQuestion = null;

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

  /* Mod set */

  async function loadSet() {
    const folder = await lstatOrNull(setDir);
    if (!folder) fail("set-missing");
    if (!folder.isDirectory()) fail("set-damaged", { detail: "The mod set isn't an ordinary folder." });

    const manifestPath = path.join(setDir, "manifest.json");
    const info = await lstatOrNull(manifestPath);
    if (!info) {
      if ((await fs.readdir(setDir)).every((name) => name.startsWith("."))) fail("set-missing");
      fail("set-damaged", { detail: "The list of mods is missing." });
    }
    if (!info.isFile() || info.size > MAX_MANIFEST_BYTES) fail("set-damaged", { detail: "The list of mods can't be read." });

    let raw;
    try {
      raw = JSON.parse((await readPlainFile(manifestPath)).toString("utf8"));
    } catch {
      fail("set-damaged", { detail: "The list of mods can't be read." });
    }
    const manifest = parseManifest(raw);

    // The checked bytes are kept, so what is written later is exactly what was checked here.
    const contents = new Map();
    for (const { files } of manifest.archives.flatMap((archive) => archive.variants)) {
      for (const file of files) contents.set(file.sha256, await readSetFile(file));
    }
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
    const modsDir = path.join(gameDir, ...PAKS_PARTS, MODS_FOLDER);
    const info = await lstatOrNull(modsDir);
    if (info && !info.isDirectory()) fail("mods-folder-unusable");
    // Each game folder has its own backups, so files can't be put back into the wrong one.
    const backupDir = path.join(dataDir, "backups", sha256(Buffer.from(modsDir)).slice(0, 12));
    return {
      gameDir,
      modsDir,
      modsExists: Boolean(info),
      backupDir,
      first: path.join(backupDir, "first"),
      previous: path.join(backupDir, "previous"),
      pending: path.join(backupDir, "pending"),
    };
  }

  // Map of name -> null (absent), { sha256, bytes }, or { unusable: true } for a link or a folder.
  async function readModFiles(modsDir, names) {
    const files = new Map();
    for (const name of names) {
      const target = path.join(modsDir, name);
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

  const setFileNames = (set) => set.archives.flatMap(({ name }) => EXTENSIONS.map((extension) => `${name}.${extension}`));

  // zzz_Realism_* files the manifest doesn't name. They are shown on the page but never touched.
  async function listOtherRealismFiles(game, names) {
    if (!game.modsExists) return [];
    const known = new Set(names.map((name) => name.toLowerCase()));
    return (await fs.readdir(game.modsDir))
      .filter((name) => REALISM_FILE.test(name) && !known.has(name.toLowerCase()))
      .sort();
  }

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

  // "~mods" as it was before this app first changed it. Made once and never replaced.
  async function keepFirstBackup(game) {
    if (await lstatOrNull(game.first)) return;
    const draft = path.join(game.backupDir, `first-${randomId()}`);
    await fs.mkdir(draft);
    if (game.modsExists) {
      await fs.cp(game.modsDir, path.join(draft, "mods"), {
        recursive: true,
        verbatimSymlinks: true,
        mode: constants.COPYFILE_FICLONE,
        filter: (source) => !TEMP_FILE.test(path.basename(source)),
      });
    }
    await writeNewFile(path.join(draft, "info.json"), JSON.stringify({
      created: new Date().toISOString(),
      modsFolder: game.modsDir,
      modsFolderExisted: game.modsExists,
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
    await writeNewFile(path.join(draft, "info.json"), JSON.stringify({
      created: new Date().toISOString(),
      modsFolder: game.modsDir,
      modsFolderExisted: game.modsExists,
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
      typeof file?.name === "string" && MOD_FILE_NAME.test(file.name) && isSum(file.before) && isSum(file.after));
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

  async function removeTempFiles(modsDir) {
    if (!(await lstatOrNull(modsDir))) return;
    for (const name of await fs.readdir(modsDir)) {
      if (TEMP_FILE.test(name)) await fs.unlink(path.join(modsDir, name));
    }
  }

  // Writes the new files under temporary names and checks them. Nothing is replaced yet.
  async function stage(modsDir, steps) {
    const id = randomId();
    const staged = [];
    for (const [index, step] of steps.entries()) {
      if (!step.after) {
        staged.push({ ...step, temp: null });
        continue;
      }
      const temp = path.join(modsDir, `.f1dbeditor-racemods-${id}-${index}.tmp`);
      await writeNewFile(temp, step.after.bytes);
      if (sha256(await readPlainFile(temp)) !== step.after.sha256) fail("copy-mismatch");
      staged.push({ ...step, temp });
    }
    return staged;
  }

  async function commit(modsDir, staged) {
    for (const { name, temp } of staged) {
      const target = path.join(modsDir, name);
      if (temp) await fs.rename(temp, target);
      else await fs.unlink(target);
    }
    await syncFolder(modsDir);
  }

  const matches = (file, sum) => (file ? file.sha256 === sum : sum === null);

  // Puts back the files listed in "pending". Safe to run again if it is itself interrupted.
  async function putBack(game) {
    const info = await readPending(game);
    const steps = [];
    const current = await readModFiles(game.modsDir, info.files.map((file) => file.name));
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

    await removeTempFiles(game.modsDir);
    if (steps.some((step) => step.after)) await fs.mkdir(game.modsDir, { recursive: true });
    await commit(game.modsDir, await stage(game.modsDir, steps));

    const result = await readModFiles(game.modsDir, info.files.map((file) => file.name));
    if (!info.files.every(({ name, before }) => matches(result.get(name), before))) fail("put-back-mismatch");
    // Remove a "~mods" folder the change created, but only if it is empty.
    if (!info.modsFolderExisted) await fs.rmdir(game.modsDir).catch(() => {});
  }

  // Returns null if the user has agreed to exactly these files; otherwise the question to ask.
  function askAbout(kind, files, agreed) {
    if (files.length === 0) return null;
    const question = JSON.stringify([kind, files.map(({ name, sha256: sum, action }) => [name, sum, action])]);
    const answered = agreed === true && lastQuestion === question;
    lastQuestion = answered ? null : question;
    return answered ? null : { ok: false, code: "confirm-unrecognised", files: files.map(({ name, action }) => ({ name, action })) };
  }

  async function applyLocked(wanted, replaceUnrecognised) {
    const set = await loadSet();
    const ids = set.switches.map((item) => item.id);
    if (wanted.size !== ids.length || !ids.every((id) => wanted.has(id))) fail("bad-request");

    const game = await findGame();
    await refuseIfGameRunning();
    if (await lstatOrNull(game.pending)) fail("interrupted");

    const names = setFileNames(set);
    const current = await readModFiles(game.modsDir, names);
    const unusable = names.filter((name) => current.get(name)?.unusable);
    if (unusable.length > 0) fail("not-ordinary-files", { files: unusable.map((name) => ({ name })) });

    const after = new Map(names.map((name) => [name, null]));
    for (const archive of set.archives) {
      for (const file of matchingVariants(archive, wanted)[0]?.files ?? []) {
        after.set(file.name, { sha256: file.sha256, bytes: set.contents.get(file.sha256) });
      }
    }
    const steps = names
      .map((name) => ({ name, before: current.get(name), after: after.get(name) }))
      .filter((step) => !matches(step.before, step.after ? step.after.sha256 : null));
    if (steps.length === 0) return { ok: true, changed: false };

    const recognised = new Set(set.archives.flatMap((archive) =>
      archive.variants.flatMap((variant) => variant.files.map((file) => `${file.name} ${file.sha256}`))));
    const unrecognised = steps
      .filter(({ name, before }) => before && !recognised.has(`${name} ${before.sha256}`))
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
      await removeTempFiles(game.modsDir);
      if (!game.modsExists) await fs.mkdir(game.modsDir);
      const staged = await stage(game.modsDir, steps);

      const now = await readModFiles(game.modsDir, names);
      if (!names.every((name) => matches(now.get(name), current.get(name)?.sha256 ?? null))) fail("folder-changed");

      committing = true;
      await commit(game.modsDir, staged);
      const result = await readModFiles(game.modsDir, names);
      if (!names.every((name) => matches(result.get(name), after.get(name)?.sha256 ?? null))) fail("copy-mismatch");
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
        // No mod file has been replaced or removed yet; only our own temporary files can be there.
        await removeTempFiles(game.modsDir);
        if (!game.modsExists) await fs.rmdir(game.modsDir).catch(() => {});
      }
      await discardPending(game);
    } catch {
      return { ok: false, code: "failed-not-put-back" };
    }
    if (!committing && error instanceof RaceModsError && error.code !== "copy-mismatch") throw error;
    return { ok: false, code: committing ? "failed-put-back" : "failed-nothing-changed" };
  }

  async function resolveLocked(putFilesBack, replaceUnrecognised) {
    const game = await findGame();
    if (!(await lstatOrNull(game.pending))) return { ok: true, changed: false };
    await refuseIfGameRunning();

    if (!putFilesBack) {
      await removeTempFiles(game.modsDir);
      await finishPending(game);
      return { ok: true, changed: false };
    }

    let info;
    try {
      info = await readPending(game);
    } catch {
      fail("backup-unreadable");
    }
    const current = await readModFiles(game.modsDir, info.files.map((file) => file.name));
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
      if (error instanceof RaceModsError && ["game-running", "game-check-failed", "backup-unreadable"].includes(error.code)) throw error;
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
      result = error instanceof RaceModsError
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
      switches: [],
      otherFiles: [],
    };

    let set = null;
    try {
      set = await loadSet();
    } catch (error) {
      result.setProblem = error instanceof RaceModsError
        ? { code: error.code, detail: error.details.detail ?? "" }
        : { code: "set-damaged", detail: "The mod set can't be read." };
    }

    try {
      const game = await findGame();
      result.gameDir = game.gameDir;
      if (await lstatOrNull(game.pending)) {
        const lock = await readLock(lockPath);
        if (lock && lockIsLive(lock)) result.busy = true;
        else result.interrupted = !(await finishIfComplete(game));
      }
      if (set) {
        const names = setFileNames(set);
        const states = readSwitchStates(set, await readModFiles(game.modsDir, names));
        result.switches = set.switches.map((item) => ({ ...item, state: states.get(item.id) }));
        result.otherFiles = await listOtherRealismFiles(game, names);
      }
    } catch (error) {
      result.switches = [];
      result.gameProblem = error instanceof RaceModsError
        ? { code: error.code, chosen: error.details.chosen === true }
        : { code: "game-unreadable" };
    }
    return result;
  }

  // The app died after the last file was in place: the change is complete, only the bookkeeping isn't.
  async function finishIfComplete(game) {
    try {
      const info = await readPending(game);
      const current = await readModFiles(game.modsDir, info.files.map((file) => file.name));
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

  async function apply(request) {
    const switches = request?.switches;
    const valid = isPlainObject(switches) && Object.values(switches).every((value) => typeof value === "boolean");
    if (!valid) return { ok: false, code: "bad-request", status: await status() };
    const wanted = new Map(Object.entries(switches));
    return change(() => applyLocked(wanted, request.replaceUnrecognised === true));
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
          await fs.mkdir(dataDir, { recursive: true });
          const draft = path.join(dataDir, `settings-${randomId()}.tmp`);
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

module.exports = { createRaceMods, crossOverBottlesDir };
