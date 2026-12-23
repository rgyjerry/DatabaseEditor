// A made-up style set, game folder and app data folder in a temporary directory. The files are short
// made-up texts; nothing here comes from the real game or the real styles.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { createInterfaceStyles } = require("../electron/interfaceStyles.js");
const { countingFs } = require("./raceModsFaults.js");
const { readTree, sha256, write, writeGame } = require("./raceModsFixture.js");

const LOOKS = ["paper", "pitwall", "game"];
const TOKENS = { paper: "Paper", pitwall: "PitWall" };
const PARTS = ["Colours", "Menu", "Home", "Cars", "Drivers", "Weekend", "Race", "PitStop"];

const fileName = (style, number) => `zzz_Interface_${TOKENS[style]}_${number}_${PARTS[number - 1]}_9_P.pak`;

// One version of a style as { file name: contents }. "same" lists the numbers that every version shares.
function styleFiles(style, count, version = "v1", same = []) {
  return Object.fromEntries(Array.from({ length: count }, (_, index) => index + 1).map((number) =>
    [fileName(style, number), `made-up ${style} ${number} ${same.includes(number) ? "always" : version}`]));
}

// Writes a set from { paper: {...}, pitwall: {...} } and returns its manifest.
function writeStyleSet(setDir, contents, earlier = []) {
  fs.rmSync(setDir, { recursive: true, force: true });
  const styles = Object.entries(contents).map(([id, files]) => ({
    id,
    name: { paper: "Paper", pitwall: "Pit wall" }[id],
    description: `Made-up description of ${id}.`,
    files: Object.entries(files).map(([name, text]) => {
      const source = `files/${id}/${name}`;
      write(path.join(setDir, source), text);
      return { name, source, size: text.length, sha256: sha256(text) };
    }),
  }));
  const manifest = {
    format: 1,
    created: "2000-01-01T00:00:00+00:00",
    styles,
    earlier: earlier.flatMap((files) => Object.entries(files).map(([name, text]) => ({ name, sha256: sha256(text) }))),
  };
  write(path.join(setDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  return manifest;
}

function makeStyleWorld(t, { paper = 6, pitwall = 8 } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "interface-styles-test-")));
  t?.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const app = path.join(root, "app");
  const setDir = path.join(app, "interface-styles");
  const dataDir = path.join(app, "interface-styles-data");
  const settingsDir = path.join(app, "race-mods-data");
  const home = path.join(root, "home");
  const bottlesDir = path.join(home, "Library", "Application Support", "CrossOver", "Bottles");
  const { gameDir, paks } = writeGame(home);
  const styleDir = path.join(paks, "~Interface2025");
  const contents = { paper: styleFiles("paper", paper), pitwall: styleFiles("pitwall", pitwall) };
  const manifest = writeStyleSet(setDir, contents);
  const running = { value: false };

  // The folders beside "~Interface2025" that hold other people's files, the race mods and the car shapes
  const neighbours = {
    "~mods/zzz_Realism_Wear_P.pak": "made-up race mod",
    "~mods/zzz_Interface_Paper_1_Colours_9_P.pak": "a style file in the wrong folder",
    "~Season2025/season.pak": "made-up season",
    "~Season2025/below/season.ucas": "made-up season data",
    "~CarShapes2025/car.pak": "made-up car",
  };
  for (const [name, text] of Object.entries(neighbours)) write(path.join(paks, name), text);

  return {
    root, setDir, dataDir, settingsDir, home, bottlesDir, gameDir, paks, styleDir, contents, manifest, running,
    options: { setDir, dataDir, settingsDir, bottlesDir },
    service: (options = {}) => createInterfaceStyles({
      setDir, dataDir, settingsDir, bottlesDir, isGameRunning: async () => running.value, fs: countingFs(), ...options,
    }),
    writeManifest: (next) => write(path.join(setDir, "manifest.json"), typeof next === "string" ? next : JSON.stringify(next)),
    writeStyleFile: (name, text) => write(path.join(styleDir, name), text),
    // Puts exactly these files into the folder; null means there is no folder.
    install: (files) => {
      fs.rmSync(styleDir, { recursive: true, force: true });
      if (!files) return;
      fs.mkdirSync(styleDir);
      for (const [name, text] of Object.entries(files)) write(path.join(styleDir, name), text);
    },
    installed: () => readTree(styleDir),
    // Everything in the game's folder except the styles
    rest: () => Object.fromEntries(Object.entries(readTree(gameDir)).filter(([name]) => !path.join(gameDir, name).startsWith(styleDir + path.sep))),
    expected: (look) => (look === "game" ? {} : contents[look]),
    backups: () => {
      const base = path.join(dataDir, "backups");
      const [folder] = fs.existsSync(base) ? fs.readdirSync(base) : [];
      return folder ? path.join(base, folder) : null;
    },
  };
}

module.exports = { LOOKS, fileName, makeStyleWorld, styleFiles, writeStyleSet };
