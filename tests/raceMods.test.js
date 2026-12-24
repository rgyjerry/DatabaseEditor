const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { crossOverBottlesDir } = require("../electron/raceMods.js");
const { countingFs } = require("./raceModsFaults.js");
const {
  IDS, allMixes, applyOk, asOnOff, expectedFiles, inParallel, makeWorld, readTree, sha256, stateList, states, write, writeGame,
} = require("./raceModsFixture.js");

const ALL = states(...IDS);
const NONE = states();
const clone = (value) => JSON.parse(JSON.stringify(value));

/* ---- Switching --------------------------------------------------------------------------- */

test("every mix of switches gives the right files and is read back from the folder", async (t) => {
  const world = makeWorld(t);
  const service = world.service();
  for (const mix of allMixes()) {
    const { status } = await applyOk(service, mix);
    assert.deepEqual(world.mods(), expectedFiles(mix));
    assert.deepEqual(stateList(status), asOnOff(mix));
    // A fresh start has no memory, so this can only come from the folder.
    assert.deepEqual(stateList(await world.service().status()), asOnOff(mix));
  }
  assert.equal(Object.keys(expectedFiles(ALL)).length, 27);
});

test("any mix can follow any other", async (t) => {
  await inParallel(allMixes(), async (from) => {
    const world = makeWorld(t);
    const service = world.service();
    for (const to of allMixes()) {
      world.install(from);
      const result = await applyOk(service, to);
      assert.equal(result.changed, JSON.stringify(from) !== JSON.stringify(to));
      assert.deepEqual(world.mods(), expectedFiles(to));
    }
  });
});

test("a missing ~mods folder means everything is off, and is made only when needed", async (t) => {
  const world = makeWorld(t);
  const service = world.service();
  assert.deepEqual(stateList(await service.status()), asOnOff(NONE));
  await applyOk(service, NONE);
  assert.equal(fs.existsSync(world.modsDir), false);
  await applyOk(service, ALL);
  assert.deepEqual(world.mods(), expectedFiles(ALL));
  await applyOk(service, NONE);
  assert.deepEqual(world.mods(), {});
  assert.deepEqual(stateList(await service.status()), asOnOff(NONE));
});

test("other people's mods and the rest of the game are left alone", async (t) => {
  const world = makeWorld(t);
  const others = {
    "SomeoneElse_P.pak": "theirs",
    "zzz_Other_P.ucas": "theirs too",
    "zzz_Realism_Old_P.pak": "not in the list",
    [path.join("folder", "zzz_Realism_Wear_P.pak")]: "in a folder of their own",
  };
  for (const [name, contents] of Object.entries(others)) world.writeMod(name, contents);
  const gameBefore = readTree(world.gameDir);
  const service = world.service();

  for (const mix of [ALL, states("ers"), NONE]) {
    const { status } = await applyOk(service, mix);
    assert.deepEqual(world.mods(), { ...others, ...expectedFiles(mix) });
    assert.deepEqual(status.otherFiles, ["zzz_Realism_Old_P.pak"]);
  }
  assert.deepEqual(readTree(world.gameDir), gameBefore);
});

test("a switch is 'changed' when its files are incomplete, mixed or not the set's", async (t) => {
  const world = makeWorld(t);
  const service = world.service();

  world.install(ALL);
  fs.unlinkSync(path.join(world.modsDir, "zzz_Realism_Wear_P.ucas"));
  assert.deepEqual(stateList(await service.status()), { ...asOnOff(ALL), tyres: "changed" });

  world.install(ALL);
  world.writeMod("zzz_Realism_Faults_P.ucas", "newer version");
  assert.deepEqual(stateList(await service.status()), { ...asOnOff(ALL), failures: "changed" });

  // The file that two switches share is unknown, so neither can be read.
  world.install(ALL);
  world.writeMod("zzz_Realism_Slipstream_P.ucas", "newer version");
  assert.deepEqual(stateList(await service.status()), { ...asOnOff(ALL), following: "changed", ers: "changed" });

  // Two of "following"'s three mods are in, but the shared one is the ERS-only version.
  world.install(ALL);
  for (const [name, contents] of Object.entries(expectedFiles(states("ers")))) world.writeMod(name, contents);
  assert.deepEqual(stateList(await service.status()), { ...asOnOff(ALL), following: "changed" });

  // All of these files are the set's own, so no question is needed.
  await applyOk(service, ALL);
  assert.deepEqual(world.mods(), expectedFiles(ALL));
});

/* ---- Files it doesn't recognise ----------------------------------------------------------- */

test("asks before replacing or removing a file it doesn't recognise", async (t) => {
  const world = makeWorld(t);
  const service = world.service();
  world.install(ALL);
  world.writeMod("zzz_Realism_Faults_P.ucas", "newer version");
  world.writeMod("zzz_Realism_Slipstream_P.utoc", "newer version");
  const before = world.mods();

  const asked = await service.apply({ switches: states("following", "ers") });
  assert.equal(asked.code, "confirm-unrecognised");
  assert.deepEqual(asked.files, [
    { name: "zzz_Realism_Slipstream_P.utoc", action: "replace" },
    { name: "zzz_Realism_Faults_P.ucas", action: "remove" },
  ]);
  assert.deepEqual(world.mods(), before);

  await applyOk(service, states("following", "ers"), { replaceUnrecognised: true });
  assert.deepEqual(world.mods(), expectedFiles(states("following", "ers")));
  const previous = readTree(path.join(world.backups(), "previous", "files"));
  assert.equal(previous["zzz_Realism_Faults_P.ucas"], "newer version");
});

test("a yes counts only for the files that were asked about", async (t) => {
  const world = makeWorld(t);
  const service = world.service();
  world.install(ALL);
  world.writeMod("zzz_Realism_Faults_P.ucas", "version 2");

  const unasked = await service.apply({ switches: NONE, replaceUnrecognised: true });
  assert.equal(unasked.code, "confirm-unrecognised");
  world.writeMod("zzz_Realism_Faults_P.ucas", "version 3");
  const changed = await service.apply({ switches: NONE, replaceUnrecognised: true });
  assert.equal(changed.code, "confirm-unrecognised");
  assert.equal(world.mods()["zzz_Realism_Faults_P.ucas"], "version 3");
  await applyOk(service, NONE, { replaceUnrecognised: true });
  assert.deepEqual(world.mods(), {});
});

test("links are not followed in ~mods", async (t) => {
  const world = makeWorld(t);
  const service = world.service();
  const outside = path.join(world.root, "outside.txt");
  write(outside, "precious");

  world.install(ALL);
  const linked = path.join(world.modsDir, "zzz_Realism_Wear_P.pak");
  fs.unlinkSync(linked);
  fs.symlinkSync(outside, linked);
  assert.equal(stateList(await service.status()).tyres, "changed");
  for (const replaceUnrecognised of [false, true]) {
    const result = await service.apply({ switches: NONE, replaceUnrecognised });
    assert.equal(result.code, "not-ordinary-files");
    assert.deepEqual(result.files, [{ name: "zzz_Realism_Wear_P.pak" }]);
  }
  assert.equal(fs.readFileSync(outside, "utf8"), "precious");

  const elsewhere = path.join(world.root, "elsewhere");
  fs.mkdirSync(elsewhere);
  fs.rmSync(world.modsDir, { recursive: true });
  fs.symlinkSync(elsewhere, world.modsDir);
  const result = await service.apply({ switches: ALL });
  assert.equal(result.code, "mods-folder-unusable");
  assert.equal(result.status.gameProblem.code, "mods-folder-unusable");
  assert.deepEqual(fs.readdirSync(elsewhere), []);
});

/* ---- The game running --------------------------------------------------------------------- */

test("refuses while the game is running, or when that can't be checked", async (t) => {
  const world = makeWorld(t);
  world.install(ALL);
  const checks = [
    [async () => true, "game-running", "yes"],
    [async () => { throw new Error("no pgrep"); }, "game-check-failed", "unknown"],
    [async () => undefined, "game-check-failed", "unknown"],
  ];
  for (const [isGameRunning, code, shown] of checks) {
    const result = await world.service({ isGameRunning }).apply({ switches: NONE });
    assert.equal(result.code, code);
    assert.equal(result.status.gameRunning, shown);
    assert.deepEqual(world.mods(), expectedFiles(ALL));
  }
});

test("checks again immediately before writing", async (t) => {
  const world = makeWorld(t);
  let checks = 0;
  // Closed at the first check, then started while the change was being prepared.
  const service = world.service({ isGameRunning: async () => (checks += 1) > 1 });
  const result = await service.apply({ switches: ALL });
  assert.equal(result.code, "game-running");
  assert.equal(fs.existsSync(world.modsDir), false);
  assert.equal(result.status.interrupted, false);
});

/* ---- The mod set -------------------------------------------------------------------------- */

test("explains a missing, damaged or unknown mod set and changes nothing", async (t) => {
  const firstFile = (world) => path.join(world.setDir, world.manifest.archives[8].variants[0].files[1].source);
  const cases = {
    "no set": ["set-missing", (world) => fs.rmSync(world.setDir, { recursive: true })],
    "empty folder": ["set-missing", (world) => { fs.rmSync(world.setDir, { recursive: true }); fs.mkdirSync(world.setDir); }],
    "no list": ["set-damaged", (world) => fs.unlinkSync(path.join(world.setDir, "manifest.json"))],
    "unreadable list": ["set-damaged", (world) => world.writeManifest("{ not json")],
    "newer format": ["set-unknown-format", (world) => world.writeManifest({ ...world.manifest, format: 2 })],
    "missing file": ["set-damaged", (world) => fs.unlinkSync(firstFile(world))],
    "wrong size": ["set-damaged", (world) => fs.appendFileSync(firstFile(world), "x")],
    "wrong checksum": ["set-damaged", (world) => {
      const text = fs.readFileSync(firstFile(world), "utf8");
      fs.writeFileSync(firstFile(world), text.replace("made", "Made"));
    }],
    "a link in place of a file": ["set-damaged", (world) => {
      const copy = path.join(world.root, "copy");
      fs.renameSync(firstFile(world), copy);
      fs.symlinkSync(copy, firstFile(world));
    }],
    "a link in place of a folder": ["set-damaged", (world) => {
      const folder = path.dirname(firstFile(world));
      fs.renameSync(folder, path.join(world.root, "moved"));
      fs.symlinkSync(path.join(world.root, "moved"), folder);
    }],
  };
  for (const [name, [code, spoil]] of Object.entries(cases)) {
    const world = makeWorld(t);
    world.install(states("tyres"));
    spoil(world);
    // "failures" is off in both states: the whole set is checked, not only the files in use.
    const result = await world.service().apply({ switches: NONE });
    assert.equal(result.code, code, name);
    assert.equal(result.status.setProblem.code, code, name);
    assert.deepEqual(result.status.switches, [], name);
    assert.deepEqual(world.mods(), expectedFiles(states("tyres")), name);
  }
});

test("rejects a list whose names or places could lead outside the set or ~mods", async (t) => {
  const world = makeWorld(t);
  world.install(NONE);
  // Files that do exist at the places the bad entries point to, so only the check can stop them.
  write(path.join(world.setDir, "outside.pak"), "made-up pak");
  write(path.join(world.root, "app", "outside.pak"), "made-up pak");
  const before = readTree(world.gameDir);

  const entry = (manifest) => manifest.archives[0].variants[0].files[0];
  const rename = (name) => (manifest) => {
    manifest.archives[0].name = name;
    manifest.archives[0].variants[0].files.forEach((file, index) => { file.name = `${name}.${["pak", "ucas", "utoc"][index]}`; });
  };
  const spoilers = {
    "source above the set": (m) => { entry(m).source = "files/../../outside.pak"; },
    "source outside files/": (m) => { entry(m).source = "outside.pak"; },
    "source back out of files/": (m) => { entry(m).source = "files/../outside.pak"; },
    "absolute source": (m) => { entry(m).source = path.join(world.root, "app", "outside.pak"); },
    "source with a backslash": (m) => { entry(m).source = "files\\..\\outside.pak"; },
    "source with an empty part": (m) => { entry(m).source = "files//dirtyair/zzz_Realism_DirtyAir_P.pak"; },
    "name above ~mods": (m) => { entry(m).name = "../zzz_Realism_DirtyAir_P.pak"; },
    "archive above ~mods": rename("../zzz_Realism_DirtyAir_P"),
    "archive in a folder": rename("zzz_Realism_a/b"),
    "one of the game's files": rename("pakchunk0-Windows"),
    "somebody else's mod": rename("SomeoneElse_P"),
    "name that isn't the archive's": (m) => { entry(m).name = "zzz_Realism_Wear_P.pak"; },
    "other file type": (m) => { entry(m).name = "zzz_Realism_DirtyAir_P.exe"; },
    "two files only": (m) => { m.archives[0].variants[0].files.pop(); },
    "same mod twice": (m) => { m.archives.push(clone(m.archives[0])); },
    "unknown switch": (m) => { m.archives[0].variants[0].when = { other: true }; },
    "inherited switch name": (m) => { m.archives[0].variants[0].when = { constructor: true }; },
    "no switch": (m) => { m.archives[0].variants[0].when = {}; },
    "two versions at once": (m) => { m.archives[2].variants[0].when = { following: true }; },
    "a switch that does nothing": (m) => { m.archives.pop(); },
    "no checksum": (m) => { delete entry(m).sha256; },
  };
  for (const [name, spoil] of Object.entries(spoilers)) {
    const manifest = clone(world.manifest);
    spoil(manifest);
    world.writeManifest(manifest);
    const result = await world.service().apply({ switches: ALL });
    assert.equal(result.code, "set-damaged", name);
    assert.deepEqual(readTree(world.gameDir), before, name);
  }
});

test("accepts only switch states and yes/no answers from the page", async (t) => {
  const world = makeWorld(t);
  const service = world.service();
  const requests = [
    undefined, null, "all", {}, { switches: null }, { switches: [] }, { switches: { ...ALL, tyres: "yes" } },
    { switches: { tyres: true } }, { switches: { ...ALL, "../other": true } },
  ];
  for (const request of requests) {
    assert.equal((await service.apply(request)).code, "bad-request", JSON.stringify(request));
  }
  for (const request of [undefined, {}, { putBack: "yes" }]) {
    assert.equal((await service.resolveInterrupted(request)).code, "bad-request");
  }
  assert.equal(fs.existsSync(world.modsDir), false);
});

/* ---- The game folder ---------------------------------------------------------------------- */

test("finds the game, or lets it be chosen once and remembers it", async (t) => {
  const world = makeWorld(t);
  assert.equal((await world.service().status()).gameDir, world.gameDir);

  const away = path.join(world.root, "another disk", "F1 Manager 2024");
  fs.mkdirSync(path.dirname(away));
  fs.renameSync(world.gameDir, away);
  const service = world.service();
  assert.equal((await service.status()).gameProblem.code, "game-not-found");
  assert.equal((await service.apply({ switches: ALL })).code, "game-not-found");

  const wrong = await service.chooseGameFolder(world.root);
  assert.equal(wrong.code, "not-game-folder");
  assert.equal(wrong.status.gameProblem.code, "game-not-found");

  // Choosing a folder inside the game is fine too.
  const right = await service.chooseGameFolder(path.join(away, "F1Manager24", "Content"));
  assert.equal(right.ok, true);
  assert.equal((await world.service().status()).gameDir, away);
  await applyOk(world.service(), ALL);
  assert.deepEqual(readTree(path.join(away, "F1Manager24", "Content", "Paks", "~mods")), expectedFiles(ALL));

  // If the chosen folder goes away, say so rather than quietly using another copy of the game.
  writeGame(world.home);
  fs.renameSync(away, `${away} gone`);
  assert.deepEqual((await world.service().status()).gameProblem, { code: "game-not-found", chosen: true });
});

test("asks for a choice when there are two copies of the game", async (t) => {
  const world = makeWorld(t);
  const second = writeGame(world.home, "Second bottle");
  assert.equal((await world.service().status()).gameProblem.code, "several-games");
  const service = world.service();
  assert.equal((await service.chooseGameFolder(second.gameDir)).status.gameDir, second.gameDir);
});

test("the folder for trying things out is ignored in the packaged app", () => {
  const env = { F1DB_TEST_HOME: "/made-up" };
  const tail = path.join("Library", "Application Support", "CrossOver", "Bottles");
  assert.equal(crossOverBottlesDir({ home: "/home", env, isPackaged: false }), path.join("/made-up", tail));
  assert.equal(crossOverBottlesDir({ home: "/home", env, isPackaged: true }), path.join("/home", tail));
  assert.equal(crossOverBottlesDir({ home: "/home", env: {}, isPackaged: false }), path.join("/home", tail));
});

/* ---- Backups ------------------------------------------------------------------------------ */

test("keeps ~mods as it was at first, and the state before the last change", async (t) => {
  const world = makeWorld(t);
  world.install(states("tyres"));
  world.writeMod("SomeoneElse_P.pak", "theirs");
  const original = world.mods();
  const service = world.service();

  await applyOk(service, states("tyres"));
  assert.equal(world.backups(), null, "nothing changed, so nothing to keep");

  for (const mix of [ALL, states("ers"), NONE]) {
    const before = world.mods();
    await applyOk(service, mix);
    const info = JSON.parse(fs.readFileSync(path.join(world.backups(), "previous", "info.json"), "utf8"));
    const kept = readTree(path.join(world.backups(), "previous", "files"));
    for (const { name, before: sum } of info.files) {
      assert.equal(kept[name], before[name]);
      assert.equal(sum, before[name] === undefined ? null : sha256(before[name]));
    }
    assert.deepEqual(readTree(path.join(world.backups(), "first", "mods")), original);
    assert.deepEqual(fs.readdirSync(world.backups()).sort(), ["first", "previous"]);
  }
  assert.equal(world.dataDir.startsWith(world.gameDir), false);
});

test("changes nothing if the backup can't be made", async (t) => {
  const world = makeWorld(t);
  world.install(ALL);
  const fsWithoutCopy = countingFs((_count, name) => {
    if (name === "cp") throw Object.assign(new Error("disk full"), { code: "ENOSPC" });
  });
  const result = await world.service({ fs: fsWithoutCopy }).apply({ switches: NONE });
  assert.equal(result.code, "failed-nothing-changed");
  assert.deepEqual(world.mods(), expectedFiles(ALL));
});

/* ---- One change at a time ----------------------------------------------------------------- */

test("two changes can't run at once", async (t) => {
  const world = makeWorld(t);
  const service = world.service();
  const results = await Promise.all([service.apply({ switches: ALL }), service.apply({ switches: NONE })]);
  assert.deepEqual(results.map((result) => result.code ?? "ok"), ["ok", "busy"]);
  assert.deepEqual(world.mods(), expectedFiles(ALL));
});

test("a second copy of the app waits its turn, but a lock left by a dead one doesn't count", async (t) => {
  const world = makeWorld(t);
  const lock = path.join(world.dataDir, "apply.lock");
  write(lock, String(process.ppid));
  assert.equal((await world.service().apply({ switches: ALL })).code, "busy");
  assert.equal(fs.existsSync(world.modsDir), false);

  const dead = spawnSync(process.execPath, ["-e", ""]).pid;
  write(lock, String(dead));
  await applyOk(world.service(), ALL);
  assert.equal(fs.existsSync(lock), false);
});

test("stops if the folder changes while the new files are being prepared", async (t) => {
  const world = makeWorld(t);
  world.install(ALL);
  let done = false;
  const meddling = countingFs((_count, name, [target]) => {
    if (done || name !== "open" || !String(target).includes("-racemods-")) return;
    done = true;
    world.writeMod("zzz_Realism_Faults_P.ucas", "newer version");
  });
  // Following off keeps ERS on, so one new version has to be prepared.
  const result = await world.service({ fs: meddling }).apply({ switches: states("ers") });
  assert.equal(done, true);
  assert.equal(result.code, "folder-changed");
  assert.deepEqual(world.mods(), { ...expectedFiles(ALL), "zzz_Realism_Faults_P.ucas": "newer version" });
});

/* ---- The game's program -------------------------------------------------------------------- */

const PROGRAM = path.join("F1Manager24", "Binaries", "Win64", "F1Manager24.exe");
const PROGRAMS = [
  { sha256: sha256("made-up play program"), name: "Play program", requires: ["following"], note: "Made-up note." },
  { sha256: sha256("made-up original"), name: "Original program", requires: [], note: "" },
];

test("the status names the installed program and the switches it needs", async (t) => {
  const world = makeWorld(t);
  const service = world.service();
  assert.equal("program" in (await service.status()), false, "nothing is said when the set has no list of programs");

  world.writeManifest({ ...world.manifest, programs: PROGRAMS });
  const unknown = { known: false, name: "", requires: [], note: "" };
  assert.deepEqual((await service.status()).program, unknown, "the program isn't there");
  write(path.join(world.gameDir, PROGRAM), "made-up play program");
  assert.deepEqual((await service.status()).program, { known: true, name: "Play program", requires: ["following"], note: "Made-up note." });
  write(path.join(world.gameDir, PROGRAM), "made-up original");
  assert.equal((await service.status()).program.name, "Original program");
  write(path.join(world.gameDir, PROGRAM), "some other build");
  assert.deepEqual((await service.status()).program, unknown);

  // A switch the program needs can still be switched off: the page asks, the switching doesn't refuse
  write(path.join(world.gameDir, PROGRAM), "made-up play program");
  const before = readTree(path.join(world.gameDir, "F1Manager24", "Binaries"));
  await applyOk(service, NONE);
  assert.deepEqual(readTree(path.join(world.gameDir, "F1Manager24", "Binaries")), before);
});

test("the program is read again only when its size or date changes", async (t) => {
  const world = makeWorld(t);
  world.writeManifest({ ...world.manifest, programs: PROGRAMS });
  const program = path.join(world.gameDir, PROGRAM);
  write(program, "made-up play program");
  let reads = 0;
  const service = world.service({ fs: countingFs((_count, name, args) => { if (name === "open" && args[0] === program) reads += 1; }) });
  for (let i = 0; i < 3; i += 1) assert.equal((await service.status()).program.known, true);
  assert.equal(reads, 1);
  fs.utimesSync(program, new Date(), new Date(Date.now() + 5000));
  assert.equal((await service.status()).program.known, true);
  assert.equal(reads, 2);
  write(program, "a longer, other program");
  assert.equal((await service.status()).program.known, false);
  assert.equal(reads, 3);
});

test("a list of programs that can't be right damages the set", async (t) => {
  const world = makeWorld(t);
  const service = world.service();
  const [play] = PROGRAMS;
  const wrong = [
    "none", null, {}, [null], [{ ...play, sha256: "abc" }], [{ ...play, name: " " }], [{ ...play, requires: "following" }],
    [{ ...play, requires: ["unknown"] }], [{ ...play, note: 5 }], [play, play],
  ];
  for (const programs of wrong) {
    world.writeManifest({ ...world.manifest, programs });
    assert.equal((await service.status()).setProblem?.code, "set-damaged", JSON.stringify(programs));
  }
  const { note, ...noNote } = play;
  for (const programs of [[], [noNote], [{ ...play, extra: 1 }]]) {
    world.writeManifest({ ...world.manifest, programs });
    assert.equal((await service.status()).setProblem, null, JSON.stringify(programs));
  }
});
