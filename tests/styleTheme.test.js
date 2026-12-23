// Which theme the editor shows for the look that is installed in the game

const assert = require("node:assert/strict");
const test = require("node:test");
const { register } = require("node:module");
const { pathToFileURL } = require("node:url");
const path = require("node:path");

register(pathToFileURL(path.join(__dirname, "support", "esmHooks.mjs")));
const load = () => import("../src/js/frontend/styleTheme.js");

function makeStorage(entries = {}) {
  const map = new Map(Object.entries(entries));
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value)) };
}

// The editor from one start to the next: only the storage stays.
async function makeEditor(entries) {
  const { themeToShow, noteInstalledLook, noteThemePicked } = await load();
  const storage = makeStorage(entries);
  const theme = () => themeToShow(storage, storage.getItem("theme") ?? "canvas-theme");
  return {
    theme,
    start: (look) => { noteInstalledLook(storage, look); return theme(); },
    apply: (look) => { noteInstalledLook(storage, look, { applied: true }); return theme(); },
    pick: (name) => { noteThemePicked(storage, name); return theme(); },
    own: () => storage.getItem("theme"),
  };
}

test("follows the installed style, and goes back to the user's own theme with the game's look", async () => {
  const editor = await makeEditor({ theme: "ferrari-theme" });
  assert.equal(editor.theme(), "ferrari-theme");
  assert.equal(editor.start("game"), "ferrari-theme");
  assert.equal(editor.apply("paper"), "paper-theme");
  assert.equal(editor.start("paper"), "paper-theme");
  assert.equal(editor.apply("pitwall"), "pitwall-theme");
  assert.equal(editor.apply("game"), "ferrari-theme");
  assert.equal(editor.own(), "ferrari-theme");
});

test("a theme picked by hand holds until the next Apply", async () => {
  const editor = await makeEditor();
  editor.apply("paper");
  assert.equal(editor.pick("light-theme"), "light-theme");
  assert.equal(editor.start("paper"), "light-theme");
  assert.equal(editor.apply("paper"), "paper-theme");
  editor.pick("light-theme");
  assert.equal(editor.apply("pitwall"), "pitwall-theme");
  // It is the user's own choice too, so the game's own look brings it back.
  assert.equal(editor.apply("game"), "light-theme");
});

test("a style installed outside the editor counts like an Apply", async () => {
  const editor = await makeEditor();
  editor.apply("paper");
  editor.pick("light-theme");
  assert.equal(editor.start("pitwall"), "pitwall-theme");
  assert.equal(editor.start("game"), "light-theme");
});

test("picking the installed style's own theme follows the style again", async () => {
  const editor = await makeEditor({ theme: "og-theme" });
  editor.apply("pitwall");
  editor.pick("canvas-dark-theme");
  assert.equal(editor.pick("pitwall-theme"), "pitwall-theme");
  assert.equal(editor.own(), "canvas-dark-theme");
  assert.equal(editor.apply("game"), "canvas-dark-theme");
});

test("a mixed or unknown folder changes nothing", async () => {
  const editor = await makeEditor();
  editor.apply("paper");
  assert.equal(editor.start("mixed"), "paper-theme");
  assert.equal(editor.start("unknown"), "paper-theme");
  assert.equal(editor.start(undefined), "paper-theme");
});

test("the matching themes can be picked with the game's own look installed", async () => {
  const editor = await makeEditor();
  editor.start("game");
  assert.equal(editor.pick("paper-theme"), "paper-theme");
  assert.equal(editor.start("game"), "paper-theme");
});

test("unreadable storage falls back to the user's own theme", async () => {
  for (const interfaceTheme of ["{ not json", "null", '{"look":"constructor"}', '"paper"']) {
    const editor = await makeEditor({ theme: "og-theme", interfaceTheme });
    assert.equal(editor.theme(), "og-theme");
  }
});
