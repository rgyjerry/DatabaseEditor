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

/* ---- Messages say what the save holds --------------------------------------------------------- */

// A driver with an F1 seat, and what the Attributes page sends for them
function driverPage(db) {
  const id = db.one(`SELECT c.StaffID FROM Staff_Contracts c JOIN Staff_GameData g ON g.StaffID = c.StaffID
    WHERE g.StaffType = 0 AND c.ContractType = 0 AND c.TeamID = 6 AND c.PosInTeam = 1`);
  const stats = db.rows(`SELECT Val FROM Staff_PerformanceStats WHERE StaffID = ? AND StatID BETWEEN 2 AND 10 ORDER BY StatID`, [id]).map((row) => row[0]);
  const [improvability, aggression, marketability, superLicense, wants1] = db.row(`SELECT Improvability, Aggression, Marketability,
    HasSuperLicense, WantsChampionDriverNumber FROM Staff_DriverData WHERE StaffID = ?`, [id]);
  const [retirement, isRetired] = db.row(`SELECT RetirementAge, Retired FROM Staff_GameData WHERE StaffID = ?`, [id]);
  const page = (newStats = stats) => ({
    driverID: String(id), driver: "Test Driver", typeStaff: "0", age: 0, newName: "-1", newCode: "-1", mentality: "-1", isGeneratedStaff: "0",
    statsArray: [...newStats, improvability, aggression].join(" "), retirement: String(retirement), isRetired, superLicense, wants1,
    marketability: String(marketability), driverNum: String(db.one(`SELECT Number FROM Staff_DriverNumbers WHERE CurrentHolder = ?`, [id])),
  });
  return { id, stats, page };
}

function dropStaffTriggers(db) {
  for (const [name] of db.rows(`SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name LIKE 'Staff_%'`)) db.run(`DROP TRIGGER "${name}"`);
}

function freezeStat(db, staffId, stat) {
  db.run(`CREATE TRIGGER mod_statfreeze_test AFTER UPDATE ON Staff_PerformanceStats
    WHEN NEW.StaffID = ${staffId} AND NEW.StatID ${stat ? `= ${stat}` : "> 0"} AND NEW.Val != OLD.Val
    BEGIN UPDATE Staff_PerformanceStats SET Val = OLD.Val WHERE StaffID = NEW.StaffID AND StatID = NEW.StatID; END`);
}

test("an attributes edit reports what a freeze put back", { skip }, async () => {
  const db = await open();
  dropStaffTriggers(db);
  const { id, stats, page } = driverPage(db);
  const main = (value) => ({ driverID: String(id), driver: "Test Driver", typeStaff: "0", value });

  assert.equal(notice(await edit("setMainAttributes", main(51))), "Updated 9 main attributes for Test Driver");
  assert.equal(notice(await edit("setMainAttributes", main(51))), "Test Driver already had these stats");
  await edit("editStats", page());

  freezeStat(db, id, 5);
  let replies = await edit("setMainAttributes", main(stats[3] === 40 ? 41 : 40));
  assert.equal(notice(replies), "Edited Test Driver's stats, but the driver ratings freeze put back 1 attribute");
  assert.ok(replies.some((reply) => reply.unlocksDownload), "the other eight were changed");
  assert.ok(replies.some((reply) => reply.responseMessage === "Drivers fetched"), "the page gets the drivers as the save has them");

  db.run(`DROP TRIGGER mod_statfreeze_test`);
  freezeStat(db, id);
  const frozen = contents(db);
  replies = await edit("setMainAttributes", main(77));
  assert.equal(notice(replies), "Nothing changed for Test Driver: the driver ratings freeze put back 9 attributes");
  assert.ok(!replies.some((reply) => reply.unlocksDownload), "nothing to save");
  replies = await edit("editStats", page(Array(9).fill(78)));
  assert.match(notice(replies), /^Nothing changed for Test Driver: the driver ratings freeze put back 9 attributes$/);
  assert.deepEqual(changedTables(frozen, contents(db)), []);
});

test("an attributes edit reports a mentality freeze", { skip }, async () => {
  const db = await open();
  dropStaffTriggers(db);
  const { id, page } = driverPage(db);
  const { editFreezeMentality } = await import(SRC("backend/scriptUtils/triggerUtils.js"));
  await edit("editStats", { ...page(), mentality: "2 2 2" });
  editFreezeMentality(1);
  const replies = await edit("editStats", { ...page(), mentality: "0 0 0" });
  assert.match(notice(replies), /^(Nothing changed for Test Driver: |Edited Test Driver's stats, but )the mentality freeze put back the mentality$/);
  assert.equal(db.one(`SELECT SUM(Opinion) FROM Staff_Mentality_AreaOpinions WHERE StaffID = ?`, [id]), 6);
});

test("attribute values outside 0 to 100 are refused", { skip }, async () => {
  const db = await open();
  const { id, stats, page } = driverPage(db);
  await refused(db, "setMainAttributes", { driverID: String(id), driver: "x", typeStaff: "0", value: 101 }, /from 0 to 100/);
  await refused(db, "setMainAttributes", { driverID: String(id), driver: "x", typeStaff: "9", value: 50 }, /no main attributes/);
  await refused(db, "editStats", page([...stats.slice(0, 8), 300]), /from 0 to 100/);
});

/* ---- All or nothing --------------------------------------------------------------------------- */

test("a list of targets is checked whole before the first team changes", { skip }, async () => {
  const db = await open();
  const target = (teamID, targetOverall = 50) => ({ teamID, teamName: `Team ${teamID}`, targetOverall });
  const send = (targets, message) => refused(db, "editTargetOveralls", { targets }, message);
  await send([target(1), target(999)], /Team 999 isn't on this save's grid/);
  await send([target(1), target(32)], /Team 32 isn't on this save's grid/);
  await send([target(1), target(2, "")], /Team 2's target: enter a number from 0 to 100/);
  await send([target(1), target(2, 101)], /from 0 to 100/);
  await send([target(1), target(1)], /twice/);
  await send([], /No teams/);
  await refused(db, "editTargetOveralls", { mode: "speed", targets: [target(1)] }, /isn't a car overall/);
  await refused(db, "setTeamOverallPerformance", { teamID: "1", teamName: "Ferrari", overall: 120 }, /from 0 to 100/);
  await refused(db, "setTeamOverallPerformance", { teamID: "1", teamName: "Ferrari", overall: undefined }, /from 0 to 100/);
  await refused(db, "editTargetOverall", { teamID: "0", teamName: "x", targetOverall: 50 }, /isn't on this save's grid/);
});

test("a list of targets reports the teams it changed", { skip }, async () => {
  const db = await open();
  const targets = [1, 2, 6].map((teamID) => ({ teamID: String(teamID), teamName: `Team ${teamID}`, targetOverall: 50 }));
  await edit("editTargetOveralls", { targets });
  targets[1].targetOverall = 60;
  assert.equal(notice(await edit("editTargetOveralls", { targets })), "Changed the aero score of 1 team");
  assert.equal(notice(await edit("editTargetOveralls", { targets })), "Every team already had its aero score");
});

// What the Teams page sends when nothing was touched
function teamPage(db, teamID, changes = {}) {
  const season = db.one(`SELECT CurrentSeason FROM Player_State`);
  const [longTermObj, longTermYear] = db.row(`SELECT Type, TargetEndYear FROM Board_Objectives WHERE TeamID = ? ORDER BY TargetEndYear DESC LIMIT 1`, [teamID]);
  return {
    teamID, teamName: "x", facilities: [], pitCrew: {}, costCapEdit: 0, confidence: "-1", longTermObj, longTermYear,
    seasonObj: db.one(`SELECT TargetPos FROM Board_SeasonObjectives WHERE TeamID = ? AND SeasonID = ?`, [teamID, season]),
    teamBudget: db.one(`SELECT Balance FROM Finance_TeamBalance WHERE TeamID = ?`, [teamID]),
    engine: String(db.one(`SELECT engineId FROM Custom_Engine_Allocations WHERE teamId = ?`, [teamID])),
    ...changes,
  };
}

test("a Teams edit is checked whole, and reports a condition the save changed again", { skip }, async () => {
  const db = await open();
  const team = db.one(`SELECT TeamID FROM Buildings_HQ WHERE TeamID != (SELECT TeamID FROM Player) ORDER BY TeamID LIMIT 1`);
  const facility = String(db.one(`SELECT BuildingID FROM Buildings_HQ WHERE TeamID = ? ORDER BY BuildingID LIMIT 1`, [team]));
  await refused(db, "editTeam", teamPage(db, team, { seasonObj: 0 }), /Season objective.* from 1 to 11/);
  await refused(db, "editTeam", teamPage(db, team, { facilities: [[facility, 1.2]] }), /condition.* from 0 to 1/);
  await refused(db, "editTeam", teamPage(db, team, { facilities: [["999", 1]] }), /Facility 999 doesn't exist/);
  await refused(db, "editTeam", teamPage(db, team, { pitCrew: { 32: 140 } }), /Pit crew.* from 0 to 100/);
  await refused(db, "editTeam", teamPage(db, team, { teamBudget: 1, engine: "777" }), /Engine 777 doesn't exist/);
  await refused(db, "editTeam", teamPage(db, 6, { teamID: 999 }), /isn't on this save's grid/);

  const { manageRefurbishTrigger } = await import(SRC("backend/scriptUtils/triggerUtils.js"));
  manageRefurbishTrigger(0);
  assert.doesNotMatch(notice(await edit("editTeam", teamPage(db, team, { facilities: [[facility, 0.5]] }))), /but/);
  manageRefurbishTrigger(1);
  assert.match(notice(await edit("editTeam", teamPage(db, team, { facilities: [[facility, 0.6]] }))),
    /, but the AI refurbishment rule changed the condition of 1 facility$/);
});
