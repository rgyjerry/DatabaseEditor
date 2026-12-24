// Switches the race mods on and off by copying their files into and out of the game's "~mods" folder.
// This file knows the mod set and what each mix of switches needs; fileSwitch.js does the copying.

const { createFileSwitch, crossOverBottlesDir, fail, isPlainObject, SHA256, SOURCE_PART } = require("./fileSwitch");

const FORMAT = 1;
const EXTENSIONS = ["pak", "ucas", "utoc"];
const MAX_SWITCHES = 10;
const MAX_PROGRAMS = 100;
const PROGRAM_PARTS = ["F1Manager24", "Binaries", "Win64", "F1Manager24.exe"];

const ARCHIVE_NAME = /^zzz_Realism_[A-Za-z0-9]+(?:_[A-Za-z0-9]+)*$/;
const MOD_FILE_NAME = /^zzz_Realism_[A-Za-z0-9]+(?:_[A-Za-z0-9]+)*\.(?:pak|ucas|utoc)$/;
const REALISM_FILE = /^zzz_Realism_/i;
const SWITCH_ID = /^[a-z][a-z0-9_-]{0,39}$/;

/* ---- The mod set ------------------------------------------------------------------------- */

function combinations(ids) {
  return Array.from({ length: 2 ** ids.length }, (_, bits) =>
    new Map(ids.map((id, index) => [id, Boolean(bits & (1 << index))])));
}

function matchingVariants(archive, states) {
  return archive.variants.filter((variant) =>
    [...variant.when].every(([id, wanted]) => states.get(id) === wanted));
}

const ABSENT = "absent";

// What an archive's three files look like, in one string: "absent" or their checksums.
function wantedSignature(archive, states) {
  const [variant] = matchingVariants(archive, states);
  return variant ? variant.files.map((file) => file.sha256).join(" ") : ABSENT;
}

// Checks a parsed manifest strictly and returns it in the shape the rest of the module uses.
function parseManifest(raw) {
  const bad = (detail) => fail("set-damaged", { detail });

  if (!isPlainObject(raw)) bad("The list of mods can't be read.");
  if (raw.format !== FORMAT) fail("set-unknown-format");
  if (!Array.isArray(raw.switches) || raw.switches.length < 1 || raw.switches.length > MAX_SWITCHES) {
    bad("The list of switches is missing or has the wrong length.");
  }
  if (!Array.isArray(raw.archives) || raw.archives.length < 1) bad("The list of mod files is missing.");

  const isText = (value, max) => typeof value === "string" && value.length <= max;
  const ids = new Set();
  const switches = raw.switches.map((item) => {
    if (!isPlainObject(item) || typeof item.id !== "string" || !SWITCH_ID.test(item.id)) bad("A switch has no usable id.");
    if (ids.has(item.id)) bad("Two switches have the same id.");
    if (!isText(item.name, 100) || !item.name.trim()) bad("A switch has no name.");
    if (!isText(item.description, 1000) || !isText(item.note ?? "", 1000)) bad("A switch has an unusable description.");
    ids.add(item.id);
    return { id: item.id, name: item.name, description: item.description, note: item.note ?? "" };
  });

  const archiveNames = new Set();
  const archives = raw.archives.map((archive) => {
    if (!isPlainObject(archive) || typeof archive.name !== "string" || !ARCHIVE_NAME.test(archive.name)) {
      bad("A mod has a name that isn't allowed.");
    }
    if (archiveNames.has(archive.name.toLowerCase())) bad("Two mods have the same name.");
    archiveNames.add(archive.name.toLowerCase());
    if (!Array.isArray(archive.variants) || archive.variants.length < 1) bad("A mod has no files.");

    const variants = archive.variants.map((variant) => {
      if (!isPlainObject(variant) || !isPlainObject(variant.when)) bad("A mod doesn't say when it is used.");
      const when = new Map(Object.entries(variant.when));
      if (when.size === 0) bad("A mod doesn't belong to any switch.");
      for (const [id, wanted] of when) {
        if (!ids.has(id) || typeof wanted !== "boolean") bad("A mod refers to a switch that doesn't exist.");
      }
      if (!Array.isArray(variant.files) || variant.files.length !== EXTENSIONS.length) bad("A mod doesn't have three files.");

      const byName = new Map();
      for (const file of variant.files) {
        if (!isPlainObject(file) || typeof file.name !== "string" || typeof file.source !== "string") bad("A file entry is incomplete.");
        const parts = file.source.split("/");
        if (parts.length < 2 || parts[0] !== "files" || !parts.every((part) => SOURCE_PART.test(part))) {
          bad("A file's place in the set isn't allowed.");
        }
        if (!Number.isSafeInteger(file.size) || file.size < 0 || typeof file.sha256 !== "string" || !SHA256.test(file.sha256)) {
          bad("A file has no usable size or checksum.");
        }
        byName.set(file.name, { name: file.name, parts, size: file.size, sha256: file.sha256 });
      }
      // Exactly the archive's own three names, so no entry can point anywhere else in "~mods".
      const files = EXTENSIONS.map((extension) => byName.get(`${archive.name}.${extension}`));
      if (files.some((file) => !file)) bad("A mod's files don't carry its name.");
      return { when, files };
    });
    return { name: archive.name, variants };
  });

  // Every mix of switches must give a different set of files; otherwise the folder couldn't tell us
  // which switches are on.
  const seen = new Set();
  for (const states of combinations([...ids])) {
    if (archives.some((archive) => matchingVariants(archive, states).length > 1)) bad("A mod has two versions for the same switches.");
    const signature = archives.map((archive) => wantedSignature(archive, states)).join("|");
    if (seen.has(signature)) bad("Two mixes of switches use the same files.");
    seen.add(signature);
  }

  return { switches, archives, programs: parsePrograms(raw.programs, { ids, isText, bad }) };
}

// The builds of the game's program the set knows, and the switches each of them needs on. Older sets
// don't have this list; then nothing is said about the program.
function parsePrograms(raw, { ids, isText, bad }) {
  if (raw === undefined) return null;
  if (!Array.isArray(raw) || raw.length > MAX_PROGRAMS) bad("The list of game programs can't be read.");
  const sums = new Set();
  return raw.map((item) => {
    if (!isPlainObject(item) || typeof item.sha256 !== "string" || !SHA256.test(item.sha256)) bad("A game program has no usable checksum.");
    if (sums.has(item.sha256)) bad("Two game programs have the same checksum.");
    sums.add(item.sha256);
    if (!isText(item.name, 100) || !item.name.trim() || !isText(item.note ?? "", 1000)) bad("A game program has no usable name or note.");
    if (!Array.isArray(item.requires) || !item.requires.every((id) => ids.has(id))) bad("A game program needs a switch that doesn't exist.");
    return { sha256: item.sha256, name: item.name, requires: [...new Set(item.requires)], note: item.note ?? "" };
  });
}

// The installed program as the set knows it: "known" is false for a program that isn't in the list,
// or that can't be read.
async function readProgram(programs, folder) {
  const sum = await folder.sumOfGameFile(PROGRAM_PARTS);
  const program = programs.find((item) => item.sha256 === sum);
  return program
    ? { known: true, name: program.name, requires: program.requires, note: program.note }
    : { known: false, name: "", requires: [], note: "" };
}

/* ---- Reading the switches from the folder ------------------------------------------------- */

function archiveSignature(archive, current) {
  const files = EXTENSIONS.map((extension) => current.get(`${archive.name}.${extension}`));
  if (files.every((file) => !file)) return ABSENT;
  return files.every((file) => file?.sha256) ? files.map((file) => file.sha256).join(" ") : "mixed";
}

// "on", "off" or "changed" for each switch. A switch counts as on or off only if every mod it
// affects agrees.
function readSwitchStates(manifest, current) {
  const found = new Map(manifest.switches.map(({ id }) => [id, { values: new Set(), changed: false }]));

  for (const archive of manifest.archives) {
    const ids = [...new Set(archive.variants.flatMap((variant) => [...variant.when.keys()]))];
    const signature = archiveSignature(archive, current);
    const possible = combinations(ids).filter((states) => wantedSignature(archive, states) === signature);

    for (const id of ids) {
      const values = new Set(possible.map((states) => states.get(id)));
      if (values.size === 0) found.get(id).changed = true;
      if (values.size === 1) found.get(id).values.add([...values][0]);
    }
  }

  return new Map([...found].map(([id, { values, changed }]) =>
    [id, changed || values.size !== 1 ? "changed" : values.has(true) ? "on" : "off"]));
}

/* ---- What fileSwitch.js needs to know ----------------------------------------------------- */

const setFileNames = (set) => set.archives.flatMap(({ name }) => EXTENSIONS.map((extension) => `${name}.${extension}`));
const setFiles = (set) => set.archives.flatMap((archive) => archive.variants.flatMap((variant) => variant.files));

const RACE_MODS = {
  folder: "~mods",
  tempTag: "racemods",
  fileName: MOD_FILE_NAME,
  words: { set: "The mod set", list: "The list of mods" },
  parseManifest,
  setFiles,
  managedNames: async (set) => setFileNames(set),

  // "wanted" is a Map of switch id -> true or false, with every switch in it.
  wantedFiles(set, wanted) {
    const ids = set.switches.map((item) => item.id);
    if (wanted.size !== ids.length || !ids.every((id) => wanted.has(id))) return null;
    return set.archives.flatMap((archive) => matchingVariants(archive, wanted)[0]?.files ?? []);
  },

  recognises: (set, name, sum) => setFiles(set).some((file) => file.name === name && file.sha256 === sum),

  noState: () => ({ switches: [], otherFiles: [] }),

  async readState(set, folder) {
    if (!set) return {};
    const names = setFileNames(set);
    const states = readSwitchStates(set, await folder.read(names));
    // zzz_Realism_* files the manifest doesn't name. They are shown on the page but never touched.
    const known = new Set(names.map((name) => name.toLowerCase()));
    const otherFiles = (await folder.list()).filter((name) => REALISM_FILE.test(name) && !known.has(name.toLowerCase())).sort();
    return {
      switches: set.switches.map((item) => ({ ...item, state: states.get(item.id) })),
      otherFiles,
      ...(set.programs && { program: await readProgram(set.programs, folder) }),
    };
  },
};

/** The race mods' switch. The options are those of createFileSwitch in fileSwitch.js. */
function createRaceMods(options) {
  const { status, apply, resolveInterrupted, chooseGameFolder } = createFileSwitch(RACE_MODS, options);
  return {
    status,
    resolveInterrupted,
    chooseGameFolder,
    apply(request) {
      const switches = request?.switches;
      const valid = isPlainObject(switches) && Object.values(switches).every((value) => typeof value === "boolean");
      return apply(valid ? new Map(Object.entries(switches)) : null, request?.replaceUnrecognised === true);
    },
  };
}

module.exports = { createRaceMods, crossOverBottlesDir };
