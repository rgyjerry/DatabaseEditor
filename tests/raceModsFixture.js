// A made-up mod set, game folder and app data folder in a temporary directory. The files are short
// made-up texts; nothing here comes from the real game or the real mods.

const assert = require("assert/strict");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createRaceMods } = require("../electron/raceMods.js");
const { countingFs } = require("./raceModsFaults.js");

const EXTENSIONS = ["pak", "ucas", "utoc"];
const IDS = ["following", "tyres", "ers", "consistent", "failures"];
const SWITCHES = [
  ["following", "Following and overtaking", "Made-up description of following.", "Made-up note."],
  ["tyres", "Tyres and strategy", "Made-up description of tyres.", ""],
  ["ers", "Weaker ERS", "Made-up description of ERS.", ""],
  ["consistent", "Consistent drivers", "Made-up description of drivers.", ""],
  ["failures", "Mechanical failures", "Made-up description of failures.", "Not raced yet in this form."],
].map(([id, name, description, note]) => ({ id, name, description, note }));

// The same shape as the real set: nine archives, one of them in three versions.
const ARCHIVES = [
  ["DirtyAir", [["dirtyair", { following: true }]]],
  ["Confidence", [["confidence", { following: true }]]],
  ["Slipstream", [
    ["both", { following: true, ers: true }],
    ["close_range", { following: true, ers: false }],
    ["ers_only", { following: false, ers: true }],
  ]],
  ["Wear", [["wear", { tyres: true }]]],
  ["Compound", [["compound", { tyres: true }]]],
  ["JeddahWear", [["track_wear", { tyres: true }]]],
  ["TyreGrip", [["grip", { tyres: true }]]],
  ["Accuracy", [["accuracy", { consistent: true }]]],
  ["Faults", [["faults", { failures: true }]]],
];

const sha256 = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");

function write(target, contents) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
}

// As in the real set, every .pak has the same contents.
function contentsOf(folder, extension) {
  return extension === "pak" ? "made-up pak" : `made-up ${folder} ${extension}`;
}

function writeSet(setDir) {
  const archives = ARCHIVES.map(([short, variants]) => {
    const name = `zzz_Realism_${short}_P`;
    return {
      name,
      variants: variants.map(([folder, when]) => ({
        when,
        files: EXTENSIONS.map((extension) => {
          const contents = contentsOf(folder, extension);
          const source = `files/${folder}/${name}.${extension}`;
          write(path.join(setDir, source), contents);
          return { name: `${name}.${extension}`, source, size: contents.length, sha256: sha256(contents) };
        }),
      })),
    };
  });
  const manifest = { format: 1, created: "2000-01-01T00:00:00+00:00", switches: SWITCHES, archives };
  write(path.join(setDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  return manifest;
}

function writeGame(home, bottle = "Made-up bottle") {
  const gameDir = path.join(home, "Library", "Application Support", "CrossOver", "Bottles", bottle, "drive_c",
    "Program Files (x86)", "Steam", "steamapps", "common", "F1 Manager 2024");
  const paks = path.join(gameDir, "F1Manager24", "Content", "Paks");
  write(path.join(gameDir, "F1Manager24.exe"), "made-up game");
  write(path.join(paks, "global.utoc"), "made-up");
  write(path.join(paks, "pakchunk0-Windows.pak"), "made-up");
  return { gameDir, paks, modsDir: path.join(paks, "~mods") };
}

// What should be in "~mods" for a mix of switches, worked out without the module under test.
function expectedFiles(states) {
  const files = {};
  for (const [short, variants] of ARCHIVES) {
    const match = variants.find(([, when]) => Object.entries(when).every(([id, wanted]) => Boolean(states[id]) === wanted));
    if (!match) continue;
    for (const extension of EXTENSIONS) files[`zzz_Realism_${short}_P.${extension}`] = contentsOf(match[0], extension);
  }
  return files;
}

function states(...on) {
  return Object.fromEntries(IDS.map((id) => [id, on.includes(id)]));
}

const allMixes = () => Array.from({ length: 32 }, (_, bits) =>
  Object.fromEntries(IDS.map((id, index) => [id, Boolean(bits & (1 << index))])));

// Every file below a folder, hidden ones too, as { relative path: contents }.
function readTree(root) {
  const tree = {};
  const visit = (folder) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const target = path.join(folder, entry.name);
      if (entry.isDirectory()) visit(target);
      else if (entry.isSymbolicLink()) tree[path.relative(root, target)] = `link to ${fs.readlinkSync(target)}`;
      else tree[path.relative(root, target)] = fs.readFileSync(target, "utf8");
    }
  };
  if (fs.existsSync(root)) visit(root);
  return tree;
}

function makeWorld(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "race-mods-test-")));
  t?.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const setDir = path.join(root, "app", "race-mods");
  const dataDir = path.join(root, "app", "race-mods-data");
  const home = path.join(root, "home");
  const bottlesDir = path.join(home, "Library", "Application Support", "CrossOver", "Bottles");
  const game = writeGame(home);
  const manifest = writeSet(setDir);
  const running = { value: false };

  return {
    root, setDir, dataDir, home, bottlesDir, manifest, running, ...game,
    service: (options = {}) => createRaceMods({ setDir, dataDir, bottlesDir, isGameRunning: async () => running.value, fs: countingFs(), ...options }),
    writeManifest: (next) => write(path.join(setDir, "manifest.json"), typeof next === "string" ? next : JSON.stringify(next)),
    writeMod: (name, contents) => write(path.join(game.modsDir, name), contents),
    install: (mix) => {
      fs.rmSync(game.modsDir, { recursive: true, force: true });
      fs.mkdirSync(game.modsDir);
      for (const [name, contents] of Object.entries(expectedFiles(mix))) write(path.join(game.modsDir, name), contents);
    },
    mods: () => readTree(game.modsDir),
    backups: () => {
      const base = path.join(dataDir, "backups");
      const [folder] = fs.existsSync(base) ? fs.readdirSync(base) : [];
      return folder ? path.join(base, folder) : null;
    },
  };
}

const stateList = (status) => Object.fromEntries(status.switches.map(({ id, state }) => [id, state]));
const asOnOff = (mix) => Object.fromEntries(IDS.map((id) => [id, mix[id] ? "on" : "off"]));

async function applyOk(service, switches, extra = {}) {
  const result = await service.apply({ switches, ...extra });
  assert.equal(result.ok, true, `apply failed: ${result.code}`);
  return result;
}

// Runs independent cases eight at a time.
async function inParallel(cases, run) {
  const waiting = [...cases];
  const worker = async () => {
    while (waiting.length > 0) await run(waiting.shift());
  };
  await Promise.all(Array.from({ length: 8 }, worker));
}

module.exports = {
  IDS, allMixes, applyOk, asOnOff, expectedFiles, inParallel, makeWorld, readTree, sha256, stateList, states, write, writeGame, writeSet,
};
