// fs/promises with a callback before every call, so a test can make any step fail or stop there.
// It also skips waiting for the physical disk.

const realFs = require("fs/promises");

function countingFs(beforeStep = () => {}) {
  let count = 0;
  const wrap = (target, names) => Object.fromEntries(names.map((name) => [name, async (...args) => {
    count += 1;
    try {
      beforeStep(count, name, args);
    } catch (error) {
      if (name === "close") await target.close();
      throw error;
    }
    // Waiting for the physical disk makes no difference to these tests and takes minutes in all.
    if (name === "sync") return undefined;
    const result = await target[name](...args);
    return name === "open" ? wrap(result, ["readFile", "writeFile", "read", "sync", "close"]) : result;
  }]));
  return wrap(realFs, ["cp", "link", "lstat", "mkdir", "open", "readFile", "readdir", "rename", "rm", "rmdir", "stat", "unlink", "writeFile"]);
}

module.exports = { countingFs };
