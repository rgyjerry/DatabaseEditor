// Runs the editor's worker (src/js/backend/worker.js) in Node, with stand-ins for the few
// browser globals it uses. send(command, data) runs one command and returns its replies.
const fs = require("node:fs");
const path = require("node:path");
const { register } = require("node:module");
const { pathToFileURL } = require("node:url");

register(pathToFileURL(path.join(__dirname, "esmHooks.mjs")));

const listeners = [];
let replies = [];
let loaded = null;

function installGlobals() {
  globalThis.self = globalThis;
  globalThis.location = { href: pathToFileURL(path.join(__dirname, "..", "..", "node_modules", "sql.js", "dist", "/")).href };
  globalThis.addEventListener = (type, listener) => {
    if (type === "message") listeners.push(listener);
  };
  globalThis.postMessage = (message) => replies.push(message);
  // The worker reads the dropped file with FileReader; here the "file" carries its bytes
  globalThis.FileReader = class {
    readAsArrayBuffer(file) {
      const bytes = file.bytes;
      this.result = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      setTimeout(() => this.onload({}), 0);
    }
  };
}

async function loadWorker() {
  if (!loaded) {
    installGlobals();
    loaded = import(pathToFileURL(path.join(__dirname, "..", "..", "src", "js", "backend", "worker.js")).href);
  }
  return loaded;
}

async function send(command, data = {}) {
  await loadWorker();
  replies = [];
  for (const listener of listeners) await listener({ data: { command, data } });
  return replies;
}

/** Opens a save (bytes) in the worker, as dropping it on the page does. */
async function openSave(bytes, name = "test.sav") {
  const loadReplies = await send("loadDB", { file: { name, bytes } });
  const failed = loadReplies.find((reply) => reply.responseMessage === "Error" || reply.error);
  if (failed) throw new Error(failed.error || failed.content || "load failed");
  return send("saveSelected", {});
}

/** Exports the open save as the editor does; returns the .sav bytes. */
async function exportSave() {
  const exportReplies = await send("exportSave", {});
  const withBytes = exportReplies.find((reply) => reply.content?.finalData || reply.content instanceof Uint8Array);
  if (!withBytes) throw new Error(`export gave no save: ${JSON.stringify(exportReplies.map((r) => r.responseMessage))}`);
  return Buffer.from(withBytes.content.finalData ?? withBytes.content);
}

module.exports = { send, openSave, exportSave, loadWorker, readBytes: (file) => fs.readFileSync(file) };
