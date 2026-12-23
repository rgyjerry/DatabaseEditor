// Switches the look of the game's interface between Paper, Pit wall and the game's own, by copying one
// style's files into the game's "~Interface2025" folder and taking the other's out.
// This file knows the style set and reads which look is installed; fileSwitch.js does the copying.
//
// The set is made outside this app (it holds data of the game's maker, so it is never part of this
// repository or the app): manifest.json and files/. The manifest:
//   format    1
//   styles    exactly "paper" and "pitwall", each with name, description and files
//             (name in the game folder, source inside the set, size, sha256)
//   earlier   name and sha256 of the files of earlier sets, so that updating them needs no question

const { createFileSwitch, fail, isPlainObject, SHA256, SOURCE_PART } = require("./fileSwitch");

const FORMAT = 1;
const MAX_FILES = 100;
const MAX_EARLIER = 5000;
const GAME_LOOK = "game";

const STYLE_FILES = {
  paper: /^zzz_Interface_Paper_\d{1,3}(?:_[A-Za-z0-9]+)+_P\.pak$/,
  pitwall: /^zzz_Interface_PitWall_\d{1,3}(?:_[A-Za-z0-9]+)+_P\.pak$/,
};
const STYLE_IDS = Object.keys(STYLE_FILES);
// Every file that belongs to an interface style, also ones made after this version of the editor.
const INTERFACE_FILE = /^zzz_Interface_[^/\\]+$/;
const INTERFACE_FILE_ANY_CASE = /^zzz_Interface_/i;

const styleOf = (name) => STYLE_IDS.find((id) => STYLE_FILES[id].test(name)) ?? null;

/* ---- The style set ----------------------------------------------------------------------- */

// Checks a parsed manifest strictly and returns it in the shape the rest of the module uses.
function parseManifest(raw) {
  const bad = (detail) => fail("set-damaged", { detail });
  const isText = (value, max) => typeof value === "string" && value.length <= max;
  const isSum = (value) => typeof value === "string" && SHA256.test(value);

  if (!isPlainObject(raw)) bad("The list of styles can't be read.");
  if (raw.format !== FORMAT) fail("set-unknown-format");
  if (!Array.isArray(raw.styles) || raw.styles.length !== STYLE_IDS.length) bad("The list of styles is missing or has the wrong length.");

  const seen = new Set();
  const styles = raw.styles.map((style) => {
    if (!isPlainObject(style) || !STYLE_IDS.includes(style.id)) bad("The list names a style the editor doesn't know.");
    if (seen.has(style.id)) bad("The same style is listed twice.");
    seen.add(style.id);
    if (!isText(style.name, 100) || !style.name.trim() || !isText(style.description, 1000)) bad("A style has no usable name or description.");
    if (!Array.isArray(style.files) || style.files.length < 1 || style.files.length > MAX_FILES) bad("A style has no files, or too many.");

    const names = new Set();
    const files = style.files.map((file) => {
      if (!isPlainObject(file) || typeof file.name !== "string" || typeof file.source !== "string") bad("A file entry is incomplete.");
      if (styleOf(file.name) !== style.id) bad("A file has a name that isn't allowed.");
      if (names.has(file.name.toLowerCase())) bad("Two files have the same name.");
      names.add(file.name.toLowerCase());
      const parts = file.source.split("/");
      if (parts.length < 2 || parts[0] !== "files" || !parts.every((part) => SOURCE_PART.test(part))) {
        bad("A file's place in the set isn't allowed.");
      }
      if (!Number.isSafeInteger(file.size) || file.size < 0 || !isSum(file.sha256)) bad("A file has no usable size or checksum.");
      return { name: file.name, parts, size: file.size, sha256: file.sha256 };
    });
    return { id: style.id, name: style.name, description: style.description, files };
  });

  const earlier = raw.earlier ?? [];
  if (!Array.isArray(earlier) || earlier.length > MAX_EARLIER) bad("The list of earlier files can't be read.");
  for (const file of earlier) {
    if (!isPlainObject(file) || typeof file.name !== "string" || !styleOf(file.name) || !isSum(file.sha256)) {
      bad("The list of earlier files can't be read.");
    }
  }

  const known = new Set([...styles.flatMap((style) => style.files), ...earlier].map((file) => `${file.name} ${file.sha256}`));
  return { styles, known };
}

/* ---- What fileSwitch.js needs to know ----------------------------------------------------- */

const setFiles = (set) => set.styles.flatMap((style) => style.files);
const recognises = (set, name, sum) => set.known.has(`${name} ${sum}`);

// Which look the files in the folder make. The names are enough, so this also works without a set.
function lookOf(names) {
  if (names.length === 0) return GAME_LOOK;
  const styles = new Set(names.map(styleOf));
  const [only] = styles;
  return styles.size === 1 && only ? only : "mixed";
}

const INTERFACE_STYLES = {
  folder: "~Interface2025",
  tempTag: "interface",
  fileName: INTERFACE_FILE,
  words: { set: "The style set", list: "The list of styles" },
  parseManifest,
  setFiles,
  recognises,

  // Files of both styles, and every other interface file that is there: only one look may be in the folder.
  async managedNames(set, list) {
    const present = (await list()).filter((name) => INTERFACE_FILE_ANY_CASE.test(name));
    return [...new Set([...setFiles(set).map((file) => file.name), ...present])].sort();
  },

  // "wanted" is the look's id.
  wantedFiles(set, wanted) {
    if (wanted === GAME_LOOK) return [];
    return set.styles.find((style) => style.id === wanted)?.files ?? null;
  },

  noState: () => ({ look: "unknown", upToDate: false, styles: [], unrecognisedFiles: [] }),

  async readState(set, folder) {
    const present = (await folder.list()).filter((name) => INTERFACE_FILE_ANY_CASE.test(name)).sort();
    const look = lookOf(present);
    if (!set) return { look, upToDate: false, styles: [], unrecognisedFiles: [] };

    const found = await folder.read(present);
    const wanted = INTERFACE_STYLES.wantedFiles(set, look);
    return {
      look,
      // The very files of the set, no more and no fewer
      upToDate: wanted !== null && wanted.length === present.length
        && wanted.every((file) => found.get(file.name)?.sha256 === file.sha256),
      styles: set.styles.map(({ id, name, description }) => ({ id, name, description })),
      unrecognisedFiles: present.filter((name) => !recognises(set, name, found.get(name)?.sha256)),
    };
  },
};

/**
 * The interface styles' switch. The options are those of createFileSwitch in fileSwitch.js.
 * status() adds: look ("paper", "pitwall", "game", "mixed" or "unknown"), upToDate, styles and unrecognisedFiles.
 */
function createInterfaceStyles(options) {
  const { status, apply, resolveInterrupted, chooseGameFolder } = createFileSwitch(INTERFACE_STYLES, options);
  return {
    status,
    resolveInterrupted,
    chooseGameFolder,
    apply(request) {
      const look = request?.look;
      return apply(look === GAME_LOOK || STYLE_IDS.includes(look) ? look : null, request?.replaceUnrecognised === true);
    },
  };
}

module.exports = { createInterfaceStyles };
