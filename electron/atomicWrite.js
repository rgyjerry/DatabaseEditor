const fs = require("fs/promises");
const path = require("path");

/**
 * Write a file so that the target is either the old file or the whole new one, never a
 * truncated mix: the bytes go to a temporary file in the same folder, are flushed to disk,
 * and the temporary file then replaces the target in one rename.
 */
async function writeFileAtomic(targetPath, bytes) {
  const target = path.resolve(targetPath);
  const dir = path.dirname(target);
  const tmp = path.join(dir, `.${path.basename(target)}.${process.pid}.${Date.now()}.tmp`);
  let handle = null;
  try {
    handle = await fs.open(tmp, "wx");
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
    handle = null;
    await fs.rename(tmp, target);
  } catch (error) {
    if (handle) await handle.close().catch(() => {});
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

module.exports = { writeFileAtomic };
