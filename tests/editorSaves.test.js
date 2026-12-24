// Tests for the editor's handling of saves: the repository guard, the compatibility layer,
// number checks and atomic file writes run everywhere. The save round trips, the engine
// trigger and atomic edits need a real F1 Manager 2024 save, which can't be part of this
// public repository: set F1DB_TEST_SAVE to the path of a copy of one, or they are skipped.
//
//   F1DB_TEST_SAVE=/path/to/copy/of/save1.sav npm test

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");
const zlib = require("node:zlib");
const initSqlJs = require("sql.js");

const { unpackSave, snapshot, differences } = require("./support/saveFile.js");
const worker = require("./support/editorWorker.js");
const { writeFileAtomic } = require("../electron/atomicWrite.js");

const ROOT = path.join(__dirname, "..");
const SRC = (relative) => pathToFileURL(path.join(ROOT, "src", "js", relative)).href;
const TEST_SAVE = process.env.F1DB_TEST_SAVE;
const NO_SAVE = TEST_SAVE ? false : "set F1DB_TEST_SAVE to a copy of an F1 Manager 2024 save";
const ENGINE_TRIGGER = "trg_sync_engine_stats_on_first_full_season_day";

let SQL;
const sql = async () => (SQL ??= await initSqlJs());

/* ---- Everywhere ----------------------------------------------------------------------------- */

test("the repository holds no game files, saves or mod sets", (t) => {
  const listed = spawnSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" });
  if (listed.status !== 0) return t.skip("not a git checkout");
  const files = listed.stdout.split("\n").filter(Boolean);
  const gameFiles = files.filter((file) => /\.(pak|ucas|utoc|sig|sav|exe)$/i.test(file) || /zzz_Realism/i.test(file));
  assert.deepEqual(gameFiles, []);

  const packaged = require("../package.json").build.files;
  assert.ok(packaged.includes("!node_modules/**/*"), "the app must not ship node_modules");
});

test("the compatibility layer works only in TEMP and never reaches the exported database", async () => {
  const SQL = await sql();
  const { applySchemaCompat, sqlJsAdapter } = await import(SRC("backend/compat/schemaCompat.js"));
  const db = new SQL.Database();
  // A 2022-like database: the 2024 game has CountryID and more in Countries, and many more tables
  db.exec(`CREATE TABLE Countries(Name TEXT); INSERT INTO Countries VALUES('Spain');
           CREATE TABLE Races_Tracks(TrackID INTEGER, Country TEXT, Name TEXT);`);
  const mainBefore = snapshot(SQL, db.export());

  const applied = applySchemaCompat(sqlJsAdapter(db));
  assert.ok(applied.length > 0, "an older layout gets shims");
  const shadowed = db.exec("SELECT CountryID FROM Countries");
  assert.equal(shadowed[0].values.length, 1, "the 2024 column can be read while the save is open");
  const tempObjects = db.exec("SELECT COUNT(*) FROM temp.sqlite_master")[0].values[0][0];
  assert.ok(tempObjects > 0);

  const exported = snapshot(SQL, db.export());
  assert.deepEqual(differences(mainBefore, exported), { addedEntries: [], removedEntries: [], changedTables: [] });
  db.close();
});

test("typed numbers: whole numbers only, money boxes may use $ and separators, ranges are kept", async () => {
  const { parseWholeNumber, checkWholeNumber } = await import(SRC("frontend/numberCheck.js"));
  assert.equal(parseWholeNumber("42"), 42);
  assert.equal(parseWholeNumber(" -7 "), -7);
  for (const bad of ["", "  ", "1.5", "45m", "1e3", "0x10", "12 000", "$5", null, undefined, "9007199254740993"]) {
    assert.equal(parseWholeNumber(bad), null, `"${bad}" is not a whole number`);
  }
  assert.equal(parseWholeNumber("$45,000,000", { money: true }), 45000000);
  assert.equal(parseWholeNumber("45 000 000", { money: true }), 45000000);
  assert.equal(parseWholeNumber("45m", { money: true }), null);

  assert.deepEqual(checkWholeNumber("5", { label: "Confidence", min: 0, max: 100 }), { value: 5, error: null });
  assert.deepEqual(checkWholeNumber("101", { label: "Confidence", min: 0, max: 100 }),
    { value: null, error: "Confidence: enter a whole number from 0 to 100." });
  assert.equal(checkWholeNumber("x", { label: "Year", min: 2000 }).error, "Year: enter a whole number of at least 2,000.");
});

test("an atomic write replaces the file whole and leaves nothing behind when it fails", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "f1db-atomic-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const target = path.join(dir, "save.sav");
  fs.writeFileSync(target, "old contents");
  await writeFileAtomic(target, Buffer.from("new contents"));
  assert.equal(fs.readFileSync(target, "utf8"), "new contents");
  assert.deepEqual(fs.readdirSync(dir), ["save.sav"]);

  await assert.rejects(writeFileAtomic(path.join(dir, "missing", "save.sav"), Buffer.from("x")), { code: "ENOENT" });
  assert.deepEqual(fs.readdirSync(dir), ["save.sav"]);
});

test("an export over an existing save keeps it as <name>.bak, and stops if it can't", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "f1db-backup-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const target = path.join(dir, "save1.sav");
  await writeFileAtomic(target, Buffer.from("first"), { backup: true });
  assert.deepEqual(fs.readdirSync(dir), ["save1.sav"], "nothing to keep for a new file");
  await writeFileAtomic(target, Buffer.from("second"), { backup: true });
  await writeFileAtomic(target, Buffer.from("third"), { backup: true });
  assert.equal(fs.readFileSync(target, "utf8"), "third");
  assert.equal(fs.readFileSync(`${target}.bak`, "utf8"), "second", "one backup, the file just replaced");
  assert.deepEqual(fs.readdirSync(dir).sort(), ["save1.sav", "save1.sav.bak"]);

  fs.rmSync(`${target}.bak`);
  fs.mkdirSync(`${target}.bak`); // a backup can't be written here
  await assert.rejects(writeFileAtomic(target, Buffer.from("fourth"), { backup: true }), { name: "BackupError" });
  assert.equal(fs.readFileSync(target, "utf8"), "third", "the save is not replaced without its backup");
  assert.deepEqual(fs.readdirSync(dir).sort(), ["save1.sav", "save1.sav.bak"]);
});

test("the checksum is the MD5 the game uses", async () => {
  const { md5Hex } = await import(SRC("backend/md5.js"));
  for (const length of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 1000, 1 << 20]) {
    const bytes = crypto.randomBytes(length + 3).subarray(3); // not aligned to four bytes
    assert.equal(md5Hex(bytes), crypto.createHash("md5").update(bytes).digest("hex"), `${length} bytes`);
  }
});

/* ---- With a save ------------------------------------------------------------------------------ */

const md5 = (bytes) => crypto.createHash("md5").update(bytes).digest("hex");

/** The main database's checksum in a save's header, and where it is. */
function headerChecksum(header) {
  const text = header.toString("latin1");
  const name = text.indexOf("Checksum\0");
  const at = text.slice(name).search(/[0-9a-f]{32}\0/) + name;
  return { at, value: text.slice(at, at + 32) };
}

/** An export's header is the save's own, with the checksum of the database it now holds. */
function assertHeader(original, exported) {
  const { at, value } = headerChecksum(original.header);
  assert.equal(headerChecksum(exported.header).value, md5(exported.database), "the checksum matches the database");
  const wanted = Buffer.from(original.header);
  wanted.write(md5(exported.database), at, "latin1");
  assert.ok(wanted.equals(exported.header), `header bytes, besides the checksum ${value}`);
}

const query = async () => (await import(SRC("backend/dbManager.js"))).queryDB;

test("loading and exporting a save without opening it changes nothing", { skip: NO_SAVE }, async () => {
  const SQL = await sql();
  const original = fs.readFileSync(TEST_SAVE);
  await worker.send("loadDB", { file: { name: "test.sav", bytes: original } });
  const exported = await worker.exportSave();

  const a = unpackSave(original);
  const b = unpackSave(exported);
  assertHeader(a, b);
  assert.ok(a.part2.equals(b.part2) && a.part3.equals(b.part3), "the two other parts");
  assert.deepEqual(differences(snapshot(SQL, a.database), snapshot(SQL, b.database)),
    { addedEntries: [], removedEntries: [], changedTables: [] });
});

/** Puts a save's parts back together, as the game's own files have them. */
function packSave({ header, database, part2, part3 }, extra = Buffer.alloc(0)) {
  const compressed = zlib.deflateSync(Buffer.concat([database, part2, part3, extra]), { level: 1 });
  const sizes = Buffer.alloc(16);
  [compressed.length, database.length, part2.length, part3.length].forEach((size, i) => sizes.writeInt32LE(size, i * 4));
  return Buffer.concat([header, sizes, compressed]);
}
const load = (bytes) => worker.send("loadDB", { file: { name: "test.sav", bytes } });

test("an export writes the right checksum over an old one", { skip: NO_SAVE }, async () => {
  const parts = unpackSave(fs.readFileSync(TEST_SAVE));
  const header = Buffer.from(parts.header);
  header.write("0".repeat(32), headerChecksum(header).at, "latin1");
  await load(packSave({ ...parts, header }));
  const replies = await worker.send("exportSave", {});
  assert.ok(!replies.some((reply) => reply.error || reply.noti_msg), "no warning");
  const exported = unpackSave(Buffer.from(replies.find((reply) => reply.content?.finalData).content.finalData));
  assertHeader(parts, exported);
});

test("a header without a checksum in its place is left alone, and the message says so", { skip: NO_SAVE }, async () => {
  const parts = unpackSave(fs.readFileSync(TEST_SAVE));
  const { at } = headerChecksum(parts.header);
  const renamed = Buffer.from(parts.header);
  renamed.write("Checksun", renamed.indexOf("Checksum\0"), "latin1");
  const notHex = Buffer.from(parts.header);
  notHex.write("zz", at, "latin1");
  for (const header of [renamed, notHex]) {
    await load(packSave({ ...parts, header }));
    const replies = await worker.send("exportSave", {});
    assert.match(replies.find((reply) => reply.noti_msg).noti_msg, /no checksum where the editor expects it, so the header was left/);
    const exported = unpackSave(Buffer.from(replies.find((reply) => reply.content?.finalData).content.finalData));
    assert.ok(exported.header.equals(header));
  }
});

test("a save with data the editor doesn't know isn't exported", { skip: NO_SAVE }, async () => {
  const parts = unpackSave(fs.readFileSync(TEST_SAVE));
  for (const bytes of [packSave(parts, Buffer.from("more")), Buffer.concat([packSave(parts), Buffer.from("more")])]) {
    await load(bytes);
    const replies = await worker.send("exportSave", {});
    assert.ok(!replies.some((reply) => reply.content?.finalData), "no file");
    assert.match(replies.find((reply) => reply.error).error, /doesn't know and would lose, so nothing was exported/);
  }
});

test("an export that doesn't read back the same is stopped", { skip: NO_SAVE }, async (t) => {
  await load(fs.readFileSync(TEST_SAVE));
  const pako = (await import("pako")).default;
  const { deflate } = pako;
  t.after(() => { pako.deflate = deflate; });
  for (const command of ["exportSave", "panicDownload"]) {
    pako.deflate = (data) => {
      const damaged = Buffer.from(data);
      damaged[damaged.length >> 1] ^= 1;
      return deflate(damaged, { level: 1 });
    };
    const replies = await worker.send(command, {});
    assert.ok(!replies.some((reply) => reply.content?.finalData), "no file");
    assert.match(replies.find((reply) => reply.error).error, /didn't read back the same \(its contents\), so nothing was exported/);
    pako.deflate = deflate;
  }
});

test("opening a save in the editor and exporting it adds only the editor's own tables", { skip: NO_SAVE }, async () => {
  const SQL = await sql();
  const original = fs.readFileSync(TEST_SAVE);
  await worker.openSave(original);

  const { applySchemaCompat, sqlJsAdapter } = await import(SRC("backend/compat/schemaCompat.js"));
  const { getDatabase } = await import(SRC("backend/dbManager.js"));
  assert.deepEqual(applySchemaCompat(sqlJsAdapter(getDatabase())), [], "a 2024 save needs no shims");

  const exported = await worker.exportSave();
  const a = unpackSave(original);
  const b = unpackSave(exported);
  assertHeader(a, b);
  const diff = differences(snapshot(SQL, a.database), snapshot(SQL, b.database));
  assert.deepEqual(diff.removedEntries, []);
  assert.deepEqual(diff.changedTables, [], "every game table keeps its rows");
  const foreign = diff.addedEntries.filter((name) => !/^(sqlite_autoindex_)?Custom_|^idx_Custom_/.test(name));
  assert.deepEqual(foreign, [], "no triggers, no sqlite_stat1, nothing outside the editor's Custom_ tables");
});

test("the engine trigger is stored only after an engine edit, and fills the ERS and gearbox from their own stats",
  { skip: NO_SAVE }, async () => {
    await worker.openSave(fs.readFileSync(TEST_SAVE));
    const q = await query();
    const one = (s, p = []) => q(s, p, "singleValue");
    const triggerCount = () => one(`SELECT COUNT(*) FROM sqlite_master WHERE type = 'trigger' AND name = ?`, [ENGINE_TRIGGER]);
    const hadTrigger = unpackSave(fs.readFileSync(TEST_SAVE)).database.includes(ENGINE_TRIGGER);
    if (!hadTrigger) assert.equal(triggerCount(), 0, "not stored for a save whose engines were never edited");

    const season = one(`SELECT CurrentSeason FROM Player_State`);
    const engineId = one(`SELECT engineId FROM Custom_Engine_Allocations WHERE teamId = 1`);
    const replies = await worker.send("editEngine", { engines: { [engineId]: { 18: 95, 19: 90 } } });
    assert.ok(!replies.some((reply) => reply.error), JSON.stringify(replies));
    assert.equal(triggerCount(), 1);
    assert.equal(one(`SELECT lastSeasonApplied FROM Custom_Engine_Regulation_State WHERE id = 1`), season);

    const wanted = (designId) => one(`SELECT Value FROM Custom_Engines_Stats WHERE engineId = ? AND designId = ? AND partStat = 15`, [engineId, designId]);
    const fitted = (partType) => one(`SELECT sv.Value FROM Parts_Designs_StatValues sv JOIN Parts_Designs pd ON pd.DesignID = sv.DesignID
      WHERE pd.TeamID = 1 AND pd.PartType = ? AND sv.PartStat = 15 ORDER BY pd.DesignID DESC LIMIT 1`, [partType]);

    // A day in the same season changes nothing; the first day of the next season applies the stats
    q(`UPDATE Player_State SET Day = Day + 1`, [], "run");
    assert.equal(one(`SELECT lastSeasonApplied FROM Custom_Engine_Regulation_State WHERE id = 1`), season);
    q(`UPDATE Player_State SET CurrentSeason = CurrentSeason + 1`, [], "run");
    q(`UPDATE Player_State SET Day = Day + 1`, [], "run");
    assert.equal(one(`SELECT lastSeasonApplied FROM Custom_Engine_Regulation_State WHERE id = 1`), season + 1);
    assert.equal(fitted(1), wanted(engineId + 1), "ERS (part type 1) from engineId + 1");
    assert.equal(fitted(2), wanted(engineId + 2), "gearbox (part type 2) from engineId + 2");
  });

test("an edit that fails part-way changes nothing", { skip: NO_SAVE }, async () => {
  await worker.openSave(fs.readFileSync(TEST_SAVE));
  const q = await query();
  const one = (s, p = []) => q(s, p, "singleValue");
  const team = 5;
  const season = one(`SELECT CurrentSeason FROM Player_State`);
  const budget = one(`SELECT Balance FROM Finance_TeamBalance WHERE TeamID = ?`, [team]);
  const transactions = one(`SELECT COUNT(*) FROM Finance_Transactions WHERE TeamID = ?`, [team]);
  const pitCrew = Object.fromEntries(q(`SELECT StatID, Val FROM Staff_PitCrew_PerformanceStats WHERE TeamID = ?`, [team], "allRows"));
  const longTermYear = one(`SELECT MAX(TargetEndYear) FROM Board_Objectives WHERE TeamID = ?`, [team]);

  const replies = await worker.send("editTeam", {
    teamID: team,
    facilities: [],
    seasonObj: one(`SELECT TargetPos FROM Board_SeasonObjectives WHERE TeamID = ? AND SeasonID = ?`, [team, season]),
    longTermObj: one(`SELECT Type FROM Board_Objectives WHERE TeamID = ? AND TargetEndYear = ?`, [team, longTermYear]),
    longTermYear,
    teamBudget: budget + 1000000,
    costCapEdit: -1000,
    confidence: "-1",
    pitCrew,
    engine: "777", // refused only after the budget and the cost cap are written
    teamName: "alpine",
  });
  assert.ok(replies.some((reply) => reply.error), "the edit is refused");
  assert.equal(one(`SELECT Balance FROM Finance_TeamBalance WHERE TeamID = ?`, [team]), budget, "budget kept");
  assert.equal(one(`SELECT COUNT(*) FROM Finance_Transactions WHERE TeamID = ?`, [team]), transactions);
});

/* ---- Saves write only what the user changed ------------------------------------------------- */

/** Every row of every table in the open save, as JSON text per table. */
function allRows(q) {
  const tables = q(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`, [], "allRows").map((r) => r[0]);
  return Object.fromEntries(tables.map((name) => [name,
    q(`SELECT * FROM "${name.replace(/"/g, '""')}"`, [], "allRows").map((row) => JSON.stringify(row))]));
}

/** For each table whose rows differ: the rows that are new or changed (as JSON text). */
function changedRows(before, after) {
  const result = {};
  for (const [name, rows] of Object.entries(after)) {
    const old = new Set(before[name] ?? []);
    const added = rows.filter((row) => !old.has(row));
    const kept = new Set(rows);
    const removed = (before[name] ?? []).filter((row) => !kept.has(row));
    if (added.length || removed.length) result[name] = added.length || removed.length;
  }
  return result;
}

test("the Attributes page sends a driver code and mentality only when they were changed", async () => {
  const { driverCodeChanged, mentalityChanged } = await import(SRC("frontend/editChanges.js"));
  assert.equal(driverCodeChanged("NOR", "NOR"), false);
  assert.equal(driverCodeChanged(" nor ", "NOR"), false, "the page shows codes in capitals");
  assert.equal(driverCodeChanged("LNO", "NOR"), true);
  assert.equal(mentalityChanged(["1", "1", "1"], ["1", "1", "1"]), false);
  assert.equal(mentalityChanged(["1", "0", "1"], ["1", "1", "1"]), true);
  assert.equal(mentalityChanged([1, 1, 1], ["1", "1", "1"]), false);
});

test("saving a driver's attributes writes only what the user changed", { skip: NO_SAVE }, async () => {
  await worker.openSave(fs.readFileSync(TEST_SAVE));
  const q = await query();
  const one = (s, p = []) => q(s, p, "singleValue");
  const { fetchDriverCode } = await import(SRC("backend/scriptUtils/dbUtils.js"));
  // A save may carry a freeze of the drivers' stats; this test is about what the editor writes
  for (const [name] of q(`SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name LIKE 'Staff_%'`, [], "allRows")) q(`DROP TRIGGER "${name}"`, [], "run");
  // A driver with the game's own code form and mentality levels
  const driver = one(`SELECT d.StaffID FROM Staff_DriverData d
    WHERE d.DriverCode LIKE '[DriverCode_%' AND (SELECT COUNT(*) FROM Staff_Mentality_AreaOpinions m WHERE m.StaffID = d.StaffID) = 3
      AND EXISTS (SELECT 1 FROM Staff_DriverNumbers n WHERE n.CurrentHolder = d.StaffID)
    ORDER BY d.StaffID LIMIT 1`);
  assert.ok(driver, "the save has a driver to edit");
  const stat = (id) => one(`SELECT Val FROM Staff_PerformanceStats WHERE StaffID = ? AND StatID = ?`, [driver, id]);
  const [improvability, aggression, marketability, superLicense, wants1] = q(`SELECT Improvability, Aggression, Marketability,
    HasSuperLicense, WantsChampionDriverNumber FROM Staff_DriverData WHERE StaffID = ?`, [driver], "allRows")[0];
  const [retirement, retired] = q(`SELECT RetirementAge, Retired FROM Staff_GameData WHERE StaffID = ?`, [driver], "allRows")[0];
  // What the page sends; the code and mentality as shown, as the page before this fix sent them
  const payload = (stats) => ({
    driverID: String(driver), driver: "test", typeStaff: "0", age: 0, newName: "-1", isGeneratedStaff: "0",
    statsArray: [2, 3, 4, 5, 6, 7, 8, 9, 10].map((id) => stats[id] ?? stat(id)).concat([improvability, aggression]).join(" "),
    retirement: String(retirement), isRetired: retired, superLicense, wants1, marketability: String(marketability),
    driverNum: String(one(`SELECT Number FROM Staff_DriverNumbers WHERE CurrentHolder = ?`, [driver])),
    newCode: fetchDriverCode(driver),
    mentality: q(`SELECT Opinion FROM Staff_Mentality_AreaOpinions WHERE StaffID = ? ORDER BY Category`, [driver], "allRows").map((r) => r[0]).join(" "),
  });

  const before = allRows(q);
  let replies = await worker.send("editStats", payload({}));
  assert.ok(!replies.some((reply) => reply.error), JSON.stringify(replies));
  assert.deepEqual(changedRows(before, allRows(q)), {}, "saving with nothing changed writes nothing");

  const newValue = stat(6) === 99 ? 98 : stat(6) + 1;
  replies = await worker.send("editStats", payload({ 6: newValue }));
  assert.ok(!replies.some((reply) => reply.error), JSON.stringify(replies));
  assert.deepEqual(changedRows(before, allRows(q)), { Staff_PerformanceStats: 1 }, "one stat changed, one row");
  assert.equal(stat(6), newValue);
  assert.match(one(`SELECT DriverCode FROM Staff_DriverData WHERE StaffID = ?`, [driver]), /^\[DriverCode_/, "the code keeps the game's form");
});

test("the Teams page sends only the facilities and pit-crew stats that were changed", async () => {
  const { changedFacilities, changedValues } = await import(SRC("frontend/editChanges.js"));
  const shown = [["11", 0.97], ["22", 0.98], ["160", 1]];
  assert.deepEqual(changedFacilities([["11", 0.97], ["22", 0.98], ["160", 1]], shown), []);
  assert.deepEqual(changedFacilities([["11", 1], ["23", 0.98], ["160", 1]], shown), [["11", 1], ["23", 0.98]],
    "a new condition and a new level count; the shown rounded values don't");
  assert.deepEqual(changedValues({ 32: 61, 38: 409, 39: 60 }, { 32: 61, 38: 409, 39: 60 }), {});
  assert.deepEqual(changedValues({ 32: 65, 38: 409, 39: 60 }, { 32: 61, 38: 409, 39: 60 }), { 32: 65 });
});

test("a Teams save with only the budget changed writes only the budget", { skip: NO_SAVE }, async () => {
  await worker.openSave(fs.readFileSync(TEST_SAVE));
  const q = await query();
  const one = (s, p = []) => q(s, p, "singleValue");
  const team = 1;
  const season = one(`SELECT CurrentSeason FROM Player_State`);
  const longTermYear = one(`SELECT MAX(TargetEndYear) FROM Board_Objectives WHERE TeamID = ?`, [team]);
  const budget = one(`SELECT Balance FROM Finance_TeamBalance WHERE TeamID = ?`, [team]);
  const before = allRows(q);
  // What the page sends now: no facility or pit-crew stat was touched
  const replies = await worker.send("editTeam", {
    teamID: team,
    facilities: [],
    seasonObj: one(`SELECT TargetPos FROM Board_SeasonObjectives WHERE TeamID = ? AND SeasonID = ?`, [team, season]),
    longTermObj: one(`SELECT Type FROM Board_Objectives WHERE TeamID = ? AND TargetEndYear = ?`, [team, longTermYear]),
    longTermYear,
    teamBudget: budget + 1000000,
    costCapEdit: 0,
    confidence: "-1",
    pitCrew: {},
    engine: String(one(`SELECT engineId FROM Custom_Engine_Allocations WHERE teamId = ?`, [team])),
    teamName: "ferrari",
  });
  assert.ok(!replies.some((reply) => reply.error), JSON.stringify(replies));
  assert.deepEqual(changedRows(before, allRows(q)), { Finance_TeamBalance: 1 });
  assert.equal(one(`SELECT Balance FROM Finance_TeamBalance WHERE TeamID = ?`, [team]), budget + 1000000);
});

test("a race-result edit keeps the standings' change columns, or updates them for the race they describe",
  { skip: NO_SAVE }, async (t) => {
    await worker.openSave(fs.readFileSync(TEST_SAVE));
    const q = await query();
    const one = (s, p = []) => q(s, p, "singleValue");
    const season = one(`SELECT CurrentSeason FROM Player_State`);
    const races = q(`SELECT RaceID FROM Races WHERE SeasonID = ? AND State = 2 AND RaceID IN (SELECT RaceID FROM Races_Results)
      ORDER BY Day`, [season], "allRows").map((r) => r[0]);
    if (!races.length) return t.skip("no race run yet in this save");
    const describesLatest = one(`SELECT COUNT(*) FROM Races WHERE SeasonID = ? AND State = 1`, [season]) === 0;
    const changes = () => Object.fromEntries(q(`SELECT DriverID, Points, Position, LastPointsChange, LastPositionChange
      FROM Races_DriverStandings WHERE SeasonID = ? AND RaceFormula = 1`, [season], "allRows").map((r) => [r[0], r.slice(1)]));
    // P2 and P3 change places, as the results editor sends it
    const swap = async (raceId) => {
      const edits = q(`SELECT DriverID, FinishingPos, DNF, Time FROM Races_Results WHERE RaceID = ? ORDER BY FinishingPos`, [raceId], "allRows")
        .map(([driverId, finishingPos, dnf, time]) => ({ driverId, finishingPos, dnf, time }));
      [edits[1].finishingPos, edits[2].finishingPos] = [edits[2].finishingPos, edits[1].finishingPos];
      [edits[1].time, edits[2].time] = [edits[2].time, edits[1].time];
      const replies = await worker.send("editRaceResults", { raceId, edits, sessionKey: "race" });
      assert.ok(replies.some((reply) => reply.responseMessage === "Race results updated"), JSON.stringify(replies));
    };

    if (races.length > 1) {
      const before = changes();
      await swap(races[races.length - 2]);
      const after = changes();
      for (const [driver, [, , pointsChange, posChange]] of Object.entries(before)) {
        assert.deepEqual(after[driver].slice(2), [pointsChange, posChange], `an earlier race keeps driver ${driver}'s change columns`);
      }
    }

    const before = changes();
    await swap(races[races.length - 1]);
    const after = changes();
    for (const [driver, [points, pos, pointsChange, posChange]] of Object.entries(before)) {
      const [newPoints, newPos, newPointsChange, newPosChange] = after[driver];
      if (describesLatest) {
        assert.equal(newPointsChange - pointsChange, newPoints - points, `driver ${driver}: the race's points change follows the edit`);
        assert.equal(newPos - newPosChange, pos - posChange, `driver ${driver}: the position before the race stays`);
      } else {
        assert.deepEqual([newPointsChange, newPosChange], [pointsChange, posChange], `driver ${driver}: kept`);
      }
    }
  });
