const fs = require("fs/promises");
const path = require("path");

async function writeAndSync(filePath, bytes) {
  const handle = await fs.open(filePath, "wx");
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/**
 * Keeps the file about to be replaced as "<name>.bak" next to it, overwriting the previous
 * backup. The copy is made under a temporary name and renamed, so an older backup is only
 * replaced by a complete one.
 */
async function keepBackup(target) {
  let info;
  try {
    info = await fs.stat(target);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  if (!info.isFile()) return null;
  const backup = `${target}.bak`;
  const tmp = path.join(path.dirname(target), `.${path.basename(backup)}.${process.pid}.${Date.now()}.tmp`);
  try {
    await writeAndSync(tmp, await fs.readFile(target));
    await fs.rename(tmp, backup);
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
  return backup;
}

class BackupError extends Error {
  constructor(message) {
    super(message);
    this.name = "BackupError";
  }
}

/**
 * Write a file so that the target is either the old file or the whole new one, never a
 * truncated mix: the bytes go to a temporary file in the same folder, are flushed to disk,
 * and the temporary file then replaces the target in one rename.
 * With { backup: true }, a file already at the target is first kept as "<name>.bak"; if that
 * backup can't be made, nothing is replaced and a BackupError says so.
 */
async function writeFileAtomic(targetPath, bytes, { backup = false } = {}) {
  const target = path.resolve(targetPath);
  const dir = path.dirname(target);
  const tmp = path.join(dir, `.${path.basename(target)}.${process.pid}.${Date.now()}.tmp`);
  try {
    await writeAndSync(tmp, bytes);
    if (backup) {
      try {
        await keepBackup(target);
      } catch (error) {
        throw new BackupError(
          `Couldn't keep a backup of the existing ${path.basename(target)} (${error.code || error.message}), so it was not overwritten.`
        );
      }
    }
    await fs.rename(tmp, target);
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
  // Make the rename itself durable where the system allows it (best effort).
  try {
    const dirHandle = await fs.open(dir, "r");
    try { await dirHandle.sync(); } finally { await dirHandle.close(); }
  } catch {
    // Some file systems don't allow syncing a folder.
  }
  return target;
}

module.exports = { writeFileAtomic, BackupError };
