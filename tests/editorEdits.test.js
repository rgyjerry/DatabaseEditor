// Tests that an edit changes exactly what the user asked for and that its message says what
// happened. They need a copy of a real F1 Manager 2024 save (see editorSaves.test.js):
//
//   F1DB_TEST_SAVE=/path/to/copy/of/save1.sav npm test

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const worker = require("./support/editorWorker.js");

const SRC = (relative) => pathToFileURL(path.join(__dirname, "..", "src", "js", relative)).href;
const TEST_SAVE = process.env.F1DB_TEST_SAVE;
const skip = TEST_SAVE ? false : "set F1DB_TEST_SAVE to a copy of an F1 Manager 2024 save";

/** Opens the test save and returns ways to look at it. */
async function open() {
  await worker.openSave(fs.readFileSync(TEST_SAVE));
  const { queryDB } = await import(SRC("backend/dbManager.js"));
  return {
    rows: (sql, params = []) => queryDB(sql, params, "allRows"),
    row: (sql, params = []) => queryDB(sql, params, "singleRow"),
    one: (sql, params = []) => queryDB(sql, params, "singleValue"),
    run: (sql, params = []) => queryDB(sql, params, "run"),
  };
}

const errorOf = (replies) => replies.find((reply) => reply.error)?.error;
const notice = (replies) => replies.map((reply) => reply.noti_msg).filter(Boolean).join(" | ");

/** Runs a command that must succeed. */
async function edit(command, data) {
  const replies = await worker.send(command, data);
  assert.equal(errorOf(replies), undefined, JSON.stringify(replies));
  return replies;
}

/** Every row of every table, as text; two of them are equal when nothing changed. */
function contents(db) {
  return Object.fromEntries(db.rows(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
    .map(([name]) => [name, db.rows(`SELECT * FROM "${name.replace(/"/g, '""')}"`).map((row) => JSON.stringify(row)).sort().join("\n")]));
}

function changedTables(before, after) {
  return Object.keys(after).filter((name) => before[name] !== after[name]);
}

/** Runs a command that must be refused with this message, and must change nothing. */
async function refused(db, command, data, message) {
  const before = contents(db);
  const replies = await worker.send(command, data);
  assert.match(errorOf(replies) ?? "(not refused)", message);
  assert.equal(notice(replies), "", "no message of success");
  assert.deepEqual(changedTables(before, contents(db)), []);
}

/* ---- Expertise ------------------------------------------------------------------------------ */

// The value of a team's latest completed design, and its expertise, by "part:stat"
function carAndExpertise(db, team) {
  const values = Object.fromEntries(db.rows(`
    SELECT pd.PartType || ':' || sv.PartStat, sv.Value
    FROM Parts_Designs pd JOIN Parts_Designs_StatValues sv ON sv.DesignID = pd.DesignID
    WHERE pd.TeamID = ? AND pd.PartType BETWEEN 3 AND 8 AND sv.PartStat != 15
      AND pd.ValidFrom = (SELECT CurrentSeason FROM Player_State) AND (pd.DayCompleted > 0 OR pd.DayCreated < 0)
    ORDER BY pd.DesignID`, [team]));
  const expertise = Object.fromEntries(db.rows(`
    SELECT PartType || ':' || PartStat, Expertise FROM Parts_TeamExpertise
    WHERE TeamID = ? AND PartType BETWEEN 3 AND 8 AND PartStat != 15`, [team]));
  return { values, expertise };
}

function assertExpertiseFollows(before, after) {
  for (const [key, value] of Object.entries(after.expertise)) {
    const wanted = before.expertise[key] * Math.max(1, after.values[key]) / Math.max(1, before.values[key]);
    assert.ok(Math.abs(value - wanted) < 1e-6, `${key}: expertise ${value}, wanted ${wanted}`);
  }
}

/** Gives a team an unfinished design of every part, numbered above its finished ones. */
function addUnfinishedDesigns(db, team) {
  for (let part = 3; part <= 8; part++) {
    const latest = db.one(`SELECT MAX(DesignID) FROM Parts_Designs WHERE TeamID = ? AND PartType = ? AND DayCompleted > 0`, [team, part]);
    const id = db.one(`SELECT MAX(DesignID) + 1 FROM Parts_Designs`);
    const columns = db.rows(`PRAGMA table_info(Parts_Designs)`).map((row) => row[1]);
    const taken = { DesignID: id, DesignWork: 0, DayCompleted: -1, DesignNumber: 90, ManufactureCount: 0 };
    db.run(`INSERT INTO Parts_Designs (${columns}) SELECT ${columns.map((c) => taken[c] ?? c)} FROM Parts_Designs WHERE DesignID = ${latest}`);
    db.run(`INSERT INTO Parts_Designs_StatValues (DesignID, PartStat, Value, UnitValue, DesignFocus, ExpertiseGain, ExpertiseEffect)
      SELECT ${id}, PartStat, Value * 0.9, UnitValue * 0.9, DesignFocus, ExpertiseGain, ExpertiseEffect FROM Parts_Designs_StatValues WHERE DesignID = ${latest}`);
  }
}

for (const [name, prepare] of [
  ["as the save has it", () => {}],
  ["with unfinished designs", addUnfinishedDesigns],
  ["with a different design on each car", async (db, team) => {
    const chassis = db.row(`SELECT MAX(DesignID) FROM Parts_Designs WHERE TeamID = ? AND PartType = 3 AND DayCompleted > 0`, [team])[0];
    const stats = Object.fromEntries(db.rows(`SELECT PartStat, UnitValue - 1 FROM Parts_Designs_StatValues WHERE DesignID = ? AND PartStat != 15`, [chassis]));
    const parts = Object.fromEntries(["front_wing", "rear_wing", "sidepods", "underfloor", "suspension"].map((part) => [part, { designEditing: "x" }]));
    const added = db.one(`SELECT MAX(DesignID) + 1 FROM Parts_Designs`);
    await edit("editPerformance", { teamID: team, teamName: "test", n_parts_designs: {},
      parts: { ...parts, chassis: { ...stats, designEditing: "-1" } }, loadouts: { 3: [added, chassis] } });
    const fitted = db.rows(`SELECT DesignID FROM Parts_CarLoadout WHERE TeamID = ? AND PartType = 3 ORDER BY LoadoutID`, [team]).map((row) => row[0]);
    assert.deepEqual(fitted, [added, chassis]);
  }],
]) {
  test(`an Aero edit moves expertise with the car, once (${name})`, { skip }, async () => {
    const db = await open();
    const team = 6;
    await prepare(db, team);
    for (const [command, data] of [
      ["setTeamOverallPerformance", { teamID: String(team), teamName: "Williams", overall: 57.5 }],
      ["setTeamOverallPerformance", { teamID: String(team), teamName: "Williams", overall: 41 }],
      ["editTargetOverall", { teamID: String(team), teamName: "Williams", targetOverall: 63 }],
      ["editTargetOveralls", { targets: [{ teamID: String(team), teamName: "Williams", targetOverall: 48 }] }],
    ]) {
      const before = carAndExpertise(db, team);
      await edit(command, data);
      const after = carAndExpertise(db, team);
      assert.notDeepEqual(after.values, before.values, `${command} changes the car`);
      assertExpertiseFollows(before, after);
      const once = contents(db);
      await edit(command, data);
      assert.deepEqual(changedTables(once, contents(db)), [], `${command} twice changes nothing the second time`);
    }
  });
}

test("an Aero score of 0 and back keeps the expertise", { skip }, async () => {
  const db = await open();
  const team = 6;
  const set = (overall) => edit("setTeamOverallPerformance", { teamID: String(team), teamName: "Williams", overall });
  await set(50);
  const before = carAndExpertise(db, team);
  await set(0);
  await set(50);
  const after = carAndExpertise(db, team);
  for (const key of Object.keys(before.expertise)) {
    assert.ok(Math.abs(after.expertise[key] - before.expertise[key]) < 1e-6, `${key}: ${before.expertise[key]} → ${after.expertise[key]}`);
  }
});

// What the Performance page sends for a team: every box, with the value it shows
async function performancePage(db, team) {
  const replies = await worker.send("performanceRequest", { teamID: team });
  const [stats, lists, , expertise, nextSeason] = replies[0].content;
  const partIds = { chassis: 3, front_wing: 4, rear_wing: 5, sidepods: 6, underfloor: 7, suspension: 8 };
  const shown = (values) => Object.fromEntries(Object.entries(values).filter(([stat]) => stat !== "15").map(([stat, value]) => [stat, Number(value).toFixed(2)]));
  const byPart = (values) => Object.fromEntries(Object.entries(partIds).map(([part, id]) => [id, shown(values[part])]));
  return {
    expertise: byPart(expertise),
    nextSeason: byPart(nextSeason),
    performance: {
      teamID: String(team), teamName: "test",
      parts: Object.fromEntries(Object.keys(partIds).map((part) => [part, { ...shown(stats[part]), designEditing: String(lists[part].at(-1)[0]) }])),
      n_parts_designs: Object.fromEntries(Object.values(lists).flat().map((row) => [row[0], String(row[6])])),
      loadouts: Object.fromEntries(Object.entries(partIds).map(([part, id]) =>
        [id, [4, 5].map((car) => lists[part].find((row) => row[car] === 1)?.[0])])),
    },
  };
}

test("saving a team's performance page writes only the stats the user changed", { skip }, async () => {
  const db = await open();
  const team = 3;
  const page = await performancePage(db, team);
  const untouched = contents(db);
  await edit("editPerformance", page.performance);
  await edit("editExpertise", { teamID: String(team), teamName: "test", expertise: page.expertise });
  await edit("editNextSeasonExpertise", { teamID: String(team), teamName: "test", expertise: page.nextSeason });
  assert.deepEqual(changedTables(untouched, contents(db)), [], "nothing typed, nothing written");

  const before = carAndExpertise(db, team);
  page.performance.parts.underfloor[1] = "55.55";
  await edit("editPerformance", page.performance);
  const after = carAndExpertise(db, team);
  const differ = (field) => Object.keys(before[field]).filter((key) => before[field][key] !== after[field][key]);
  assert.deepEqual(differ("values"), ["7:1"]);
  assert.deepEqual(differ("expertise"), ["7:1"]);
  assertExpertiseFollows(before, after);

  page.performance.parts.underfloor[9] = "9.5";
  await refused(db, "editPerformance", page.performance, /High speed downforce: enter a number from 7 to 8/);
});
