const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { createRaceMods } = require("../electron/raceMods.js");
const { countingFs } = require("./raceModsFaults.js");
const { readTree, sha256, write, writeGame } = require("./raceModsFixture.js");
const { LOOKS, fileName, makeStyleWorld, styleFiles, writeStyleSet } = require("./interfaceStylesFixture.js");

const clone = (value) => JSON.parse(JSON.stringify(value));

async function applyOk(service, look, extra = {}) {
  const result = await service.apply({ look, ...extra });
  assert.equal(result.ok, true, `apply failed: ${result.code}`);
  assert.equal(result.status.look, look);
  assert.equal(result.status.upToDate, true);
  return result;
}

/* ---- Switching --------------------------------------------------------------------------- */

test("every look can follow every other, with six files in one style and eight in the other", async (t) => {
  for (const [paper, pitwall] of [[6, 8], [8, 6], [1, 12]]) {
    const world = makeStyleWorld(t, { paper, pitwall });
    const rest = world.rest();
    const service = world.service();
    for (const from of LOOKS) {
      for (const to of LOOKS) {
        world.install(world.expected(from));
        const result = await applyOk(service, to);
        assert.equal(result.changed, from !== to);
        assert.deepEqual(world.installed(), world.expected(to), `${from} to ${to}`);
        assert.deepEqual(world.rest(), rest, `${from} to ${to}`);
        // A fresh start has no memory, so this can only come from the folder.
        assert.equal((await world.service().status()).look, to);
      }
    }
  }
});

test("a missing folder is the game's own look, and is made only when needed", async (t) => {
  const world = makeStyleWorld(t);
  const service = world.service();
  assert.equal((await service.status()).look, "game");
  await applyOk(service, "game");
  assert.equal(fs.existsSync(world.styleDir), false);
  await applyOk(service, "pitwall");
  assert.deepEqual(world.installed(), world.contents.pitwall);
  await applyOk(service, "game");
  assert.deepEqual(world.installed(), {});
});

test("files with other names in the folder are never touched", async (t) => {
  const world = makeStyleWorld(t);
  const others = {
    "SomeoneElse_P.pak": "theirs",
    "Interface_Paper_1_Colours_9_P.pak": "not ours",
    "zzz_InterfacePaper_1_Colours_9_P.pak": "not ours either",
    "zzz_Realism_Wear_P.pak": "a race mod in the wrong folder",
    ".DS_Store": "the Mac's",
    [path.join("below", fileName("paper", 1))]: "in a folder of its own",
  };
  for (const [name, text] of Object.entries(others)) world.writeStyleFile(name, text);
  const service = world.service();
  assert.equal((await service.status()).look, "game");
  for (const look of ["paper", "pitwall", "game"]) {
    await applyOk(service, look);
    assert.deepEqual(world.installed(), { ...others, ...world.expected(look) });
  }
});

/* ---- Older and newer sets ------------------------------------------------------------------ */

test("a newer set replaces an older one, without a question if it knows the older files", async (t) => {
  const older = { paper: styleFiles("paper", 6, "v1", [3]), pitwall: styleFiles("pitwall", 6, "v1") };
  const newer = { paper: styleFiles("paper", 8, "v2", [3]), pitwall: styleFiles("pitwall", 8, "v2") };
  const world = makeStyleWorld(t);
  const service = world.service();
  const everyLook = { paper: newer.paper, pitwall: newer.pitwall, game: {} };

  for (const from of ["paper", "pitwall"]) {
    for (const [to, files] of Object.entries(everyLook)) {
      writeStyleSet(world.setDir, newer, [older.paper, older.pitwall]);
      world.install(older[from]);
      const status = await service.status();
      assert.equal(status.look, from);
      assert.equal(status.upToDate, false);
      assert.deepEqual(status.unrecognisedFiles, []);
      await applyOk(service, to);
      assert.deepEqual(world.installed(), files);
    }
  }

  // The older set doesn't know the newer files, so going back asks.
  writeStyleSet(world.setDir, older);
  world.install(newer.paper);
  assert.equal((await service.status()).look, "paper");
  const asked = await service.apply({ look: "paper" });
  assert.equal(asked.code, "confirm-unrecognised");
  assert.deepEqual(asked.files.map(({ action }) => action), ["replace", "replace", "replace", "replace", "replace", "remove", "remove"]);
  assert.deepEqual(world.installed(), newer.paper);
  await applyOk(service, "paper", { replaceUnrecognised: true });
  assert.deepEqual(world.installed(), older.paper);
});

test("a file that left the style in a newer set is taken out", async (t) => {
  const world = makeStyleWorld(t);
  const older = styleFiles("paper", 8);
  const newer = { paper: styleFiles("paper", 6), pitwall: styleFiles("pitwall", 8) };
  writeStyleSet(world.setDir, newer, [older]);
  world.install(older);
  const service = world.service();
  assert.equal((await service.status()).upToDate, false);
  await applyOk(service, "paper");
  assert.deepEqual(world.installed(), newer.paper);
});

/* ---- Which look is installed ---------------------------------------------------------------- */

test("reads the look from the folder: complete, incomplete, changed, mixed or unknown", async (t) => {
  const world = makeStyleWorld(t);
  const { paper, pitwall } = world.contents;
  const first = fileName("paper", 1);
  const cases = [
    [paper, "paper", true, []],
    [{ [first]: paper[first] }, "paper", false, []],
    [{ ...paper, [first]: "newer" }, "paper", false, [first]],
    [{ ...paper, [fileName("paper", 8)]: "extra" }, "paper", false, [fileName("paper", 8)]],
    [{ ...paper, ...pitwall }, "mixed", false, []],
    [{ zzz_Interface_Other_P: "?" }, "mixed", false, ["zzz_Interface_Other_P"]],
    [{}, "game", true, []],
    [null, "game", true, []],
  ];
  for (const [files, look, upToDate, unrecognisedFiles] of cases) {
    world.install(files);
    const status = await world.service().status();
    assert.deepEqual([status.look, status.upToDate, status.unrecognisedFiles], [look, upToDate, unrecognisedFiles]);
  }
});

test("still tells the installed look when there is no style set", async (t) => {
  const world = makeStyleWorld(t);
  world.install(world.contents.pitwall);
  fs.rmSync(world.setDir, { recursive: true });
  const status = await world.service().status();
  assert.equal(status.setProblem.code, "set-missing");
  assert.equal(status.look, "pitwall");
  assert.deepEqual(status.styles, []);
  assert.equal((await world.service().apply({ look: "game" })).code, "set-missing");
  assert.deepEqual(world.installed(), world.contents.pitwall);
});

test("says that the look is unknown when the game isn't found", async (t) => {
  const world = makeStyleWorld(t);
  fs.renameSync(world.gameDir, `${world.gameDir} gone`);
  const status = await world.service().status();
  assert.equal(status.gameProblem.code, "game-not-found");
  assert.equal(status.look, "unknown");
});

/* ---- Files it doesn't recognise ------------------------------------------------------------- */

test("asks before replacing or removing an interface file it doesn't know", async (t) => {
  const world = makeStyleWorld(t);
  const service = world.service();
  const files = {
    ...world.contents.paper,
    [fileName("paper", 1)]: "newer version",
    "zzz_Interface_Other_1_P.pak": "somebody's own style",
    "zzz_Interface_Other_1_P.ucas": "with more files",
  };
  world.install(files);

  for (const [look, first] of [["paper", "replace"], ["pitwall", "remove"], ["game", "remove"]]) {
    const asked = await service.apply({ look });
    assert.equal(asked.code, "confirm-unrecognised");
    assert.deepEqual(asked.files, [
      { name: "zzz_Interface_Other_1_P.pak", action: "remove" },
      { name: "zzz_Interface_Other_1_P.ucas", action: "remove" },
      { name: fileName("paper", 1), action: first },
    ]);
    assert.deepEqual(world.installed(), files);
  }

  // The last question was about "game", so a yes for "paper" doesn't count.
  assert.equal((await service.apply({ look: "paper", replaceUnrecognised: true })).code, "confirm-unrecognised");
  await applyOk(service, "paper", { replaceUnrecognised: true });
  assert.deepEqual(world.installed(), world.contents.paper);
  const kept = readTree(path.join(world.backups(), "previous", "files"));
  assert.equal(kept["zzz_Interface_Other_1_P.pak"], "somebody's own style");
  assert.equal(kept[fileName("paper", 1)], "newer version");
});

test("refuses links, folders and names that differ only in capitals", async (t) => {
  const outsideText = "precious";
  const cases = {
    "a link": (world, name) => {
      write(path.join(world.root, "outside"), outsideText);
      fs.rmSync(path.join(world.styleDir, name));
      fs.symlinkSync(path.join(world.root, "outside"), path.join(world.styleDir, name));
      return name;
    },
    "a folder": (world, name) => {
      fs.rmSync(path.join(world.styleDir, name));
      fs.mkdirSync(path.join(world.styleDir, name));
      return name;
    },
    "other capitals": (world, name) => {
      fs.renameSync(path.join(world.styleDir, name), path.join(world.styleDir, name.toUpperCase()));
      return name.toUpperCase();
    },
  };
  for (const [what, spoil] of Object.entries(cases)) {
    const world = makeStyleWorld(t);
    world.install(world.contents.paper);
    const name = spoil(world, fileName("paper", 2));
    const before = fs.readdirSync(world.styleDir).sort();
    for (const look of LOOKS) {
      const result = await world.service().apply({ look, replaceUnrecognised: true });
      assert.equal(result.code, "not-ordinary-files", `${what}, ${look}`);
      assert.ok(result.files.some((file) => file.name === name), `${what}, ${look}`);
    }
    assert.deepEqual(fs.readdirSync(world.styleDir).sort(), before, what);
    if (what === "a link") assert.equal(fs.readFileSync(path.join(world.root, "outside"), "utf8"), outsideText);
  }

  const world = makeStyleWorld(t);
  const elsewhere = path.join(world.root, "elsewhere");
  fs.mkdirSync(elsewhere);
  fs.symlinkSync(elsewhere, world.styleDir);
  assert.equal((await world.service().apply({ look: "paper" })).code, "mods-folder-unusable");
  assert.deepEqual(fs.readdirSync(elsewhere), []);
});

/* ---- The game running ----------------------------------------------------------------------- */

test("refuses while the game is running, or when that can't be checked", async (t) => {
  const world = makeStyleWorld(t);
  world.install(world.contents.paper);
  const checks = [
    [async () => true, "game-running"],
    [async () => { throw new Error("no pgrep"); }, "game-check-failed"],
    [async () => undefined, "game-check-failed"],
  ];
  for (const [isGameRunning, code] of checks) {
    for (const look of ["pitwall", "game"]) {
      assert.equal((await world.service({ isGameRunning }).apply({ look })).code, code);
      assert.deepEqual(world.installed(), world.contents.paper);
    }
  }

  // Closed at the first check, then started while the change was being prepared
  let checksMade = 0;
  const result = await world.service({ isGameRunning: async () => (checksMade += 1) > 1 }).apply({ look: "pitwall" });
  assert.equal(result.code, "game-running");
  assert.equal(result.status.interrupted, false);
  assert.deepEqual(world.installed(), world.contents.paper);
});

/* ---- The style set -------------------------------------------------------------------------- */

test("explains a missing, damaged or unknown set and changes nothing", async (t) => {
  const file = (world) => path.join(world.setDir, world.manifest.styles[1].files[7].source);
  const cases = {
    "no set": ["set-missing", (world) => fs.rmSync(world.setDir, { recursive: true })],
    "empty folder": ["set-missing", (world) => { fs.rmSync(world.setDir, { recursive: true }); fs.mkdirSync(world.setDir); }],
    "no list": ["set-damaged", (world) => fs.unlinkSync(path.join(world.setDir, "manifest.json"))],
    "unreadable list": ["set-damaged", (world) => world.writeManifest("{ not json")],
    "newer format": ["set-unknown-format", (world) => world.writeManifest({ ...world.manifest, format: 2 })],
    "missing file": ["set-damaged", (world) => fs.unlinkSync(file(world))],
    "wrong size": ["set-damaged", (world) => fs.appendFileSync(file(world), "x")],
    "wrong checksum": ["set-damaged", (world) => fs.writeFileSync(file(world), fs.readFileSync(file(world), "utf8").replace("made", "Made"))],
    "a link in place of a file": ["set-damaged", (world) => {
      fs.renameSync(file(world), path.join(world.root, "copy"));
      fs.symlinkSync(path.join(world.root, "copy"), file(world));
    }],
  };
  for (const [name, [code, spoil]] of Object.entries(cases)) {
    const world = makeStyleWorld(t);
    world.install(world.contents.paper);
    spoil(world);
    const result = await world.service().apply({ look: "game" });
    assert.equal(result.code, code, name);
    assert.equal(result.status.setProblem.code, code, name);
    assert.equal(result.status.look, "paper", name);
    assert.deepEqual(world.installed(), world.contents.paper, name);
  }
});

test("rejects a list whose names or places could lead outside the set or the folder", async (t) => {
  const world = makeStyleWorld(t);
  // Files that do exist at the places the bad entries point to, so only the check can stop them
  write(path.join(world.setDir, "outside.pak"), "made-up paper 1 v1");
  write(path.join(world.root, "app", "outside.pak"), "made-up paper 1 v1");
  const before = readTree(world.gameDir);
  const entry = (manifest) => manifest.styles[0].files[0];
  const spoilers = {
    "source above the set": (m) => { entry(m).source = "files/../../outside.pak"; },
    "source outside files/": (m) => { entry(m).source = "outside.pak"; },
    "absolute source": (m) => { entry(m).source = path.join(world.root, "app", "outside.pak"); },
    "name above the folder": (m) => { entry(m).name = `../${entry(m).name}`; },
    "name in a folder": (m) => { entry(m).name = "zzz_Interface_Paper_1_a/b_P.pak"; },
    "one of the game's files": (m) => { entry(m).name = "pakchunk0-Windows.pak"; },
    "a race mod": (m) => { entry(m).name = "zzz_Realism_Wear_P.pak"; },
    "the other style's file": (m) => { entry(m).name = fileName("pitwall", 1); },
    "other file type": (m) => { entry(m).name = "zzz_Interface_Paper_1_Colours_9_P.exe"; },
    "same file twice": (m) => { m.styles[0].files.push(clone(entry(m))); },
    "no files": (m) => { m.styles[0].files = []; },
    "one style only": (m) => { m.styles.pop(); },
    "same style twice": (m) => { m.styles[1] = clone(m.styles[0]); },
    "a third style": (m) => { m.styles.push({ ...clone(m.styles[0]), id: "third" }); },
    "an unknown style": (m) => { m.styles[0].id = "constructor"; },
    "no checksum": (m) => { delete entry(m).sha256; },
    "no name": (m) => { m.styles[0].name = " "; },
    "earlier files that aren't a list": (m) => { m.earlier = {}; },
    "an earlier file of somebody else": (m) => { m.earlier = [{ name: "Other_P.pak", sha256: sha256("x") }]; },
  };
  for (const [name, spoil] of Object.entries(spoilers)) {
    const manifest = clone(world.manifest);
    spoil(manifest);
    world.writeManifest(manifest);
    assert.equal((await world.service().apply({ look: "paper" })).code, "set-damaged", name);
    assert.deepEqual(readTree(world.gameDir), before, name);
  }
});

test("accepts only the three looks from the page", async (t) => {
  const world = makeStyleWorld(t);
  const service = world.service();
  for (const request of [undefined, null, "paper", {}, { look: "" }, { look: "Paper" }, { look: "mixed" }, { look: ["paper"] }, { look: "constructor" }]) {
    assert.equal((await service.apply(request)).code, "bad-request", JSON.stringify(request));
  }
  assert.equal(fs.existsSync(world.styleDir), false);
});

/* ---- Together with the race mods -------------------------------------------------------------- */

test("the game folder is chosen once for both pages", async (t) => {
  const world = makeStyleWorld(t);
  const second = writeGame(world.home, "Second bottle");
  const raceMods = createRaceMods({
    setDir: path.join(world.root, "app", "race-mods"), dataDir: world.settingsDir, bottlesDir: world.bottlesDir, isGameRunning: async () => false,
  });
  assert.equal((await world.service().status()).gameProblem.code, "several-games");
  assert.equal((await raceMods.status()).gameProblem.code, "several-games");

  await raceMods.chooseGameFolder(second.gameDir);
  assert.equal((await world.service().status()).gameDir, second.gameDir);
  await world.service().chooseGameFolder(world.gameDir);
  assert.equal((await raceMods.status()).gameDir, world.gameDir);
});

/* ---- One change at a time ---------------------------------------------------------------------- */

test("two changes can't run at once", async (t) => {
  const world = makeStyleWorld(t);
  const service = world.service();
  const results = await Promise.all([service.apply({ look: "paper" }), service.apply({ look: "pitwall" })]);
  assert.deepEqual(results.map((result) => result.code ?? "ok"), ["ok", "busy"]);
  assert.deepEqual(world.installed(), world.contents.paper);
});

test("stops if an interface file appears or changes while the new files are being prepared", async (t) => {
  for (const name of ["zzz_Interface_Other_1_P.pak", fileName("paper", 1)]) {
    const world = makeStyleWorld(t);
    world.install(world.contents.paper);
    let done = false;
    const meddling = countingFs((_count, step, [target]) => {
      if (done || step !== "open" || !String(target).includes("-interface-")) return;
      done = true;
      world.writeStyleFile(name, "somebody else's change");
    });
    const result = await world.service({ fs: meddling }).apply({ look: "pitwall" });
    assert.equal(done, true);
    assert.equal(result.code, "folder-changed");
    assert.deepEqual(world.installed(), { ...world.contents.paper, [name]: "somebody else's change" });
  }
});
