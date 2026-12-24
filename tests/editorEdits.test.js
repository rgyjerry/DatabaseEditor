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

/* ---- Calendar --------------------------------------------------------------------------------- */

const WEATHER = [1, 2, 4, 8, 16, 32];

/** The season's races as the save holds them, and the calendar as the page sends it. */
function calendar(db) {
  const names = ["RaceID", "Day", "TrackID", "State", "WeekendType", "RainPractice", "TemperaturePractice", "WeatherStatePractice", "RainQualifying",
    "TemperatureQualifying", "WeatherStateQualifying", "RainRace", "TemperatureRace", "WeatherStateRace"];
  const races = db.rows(`SELECT ${names.join(", ")} FROM Races WHERE SeasonID = (SELECT CurrentSeason FROM Player_State) ORDER BY Day, RaceID`)
    .map((row) => Object.fromEntries(row.map((value, i) => [names[i], value])));
  const page = races.map((race) => {
    const [f2, f3] = db.row(`SELECT isF2Race, IsF3Race FROM Races_Tracks WHERE TrackID = ?`, [race.TrackID]);
    return {
      trackId: String(race.TrackID), type: String(race.WeekendType), state: String(race.State), isF2Race: f2 ?? 0, isF3Race: f3 ?? 0,
      rainPractice: String(WEATHER.indexOf(race.WeatherStatePractice)), rainQuali: String(WEATHER.indexOf(race.WeatherStateQualifying)),
      rainRace: String(WEATHER.indexOf(race.WeatherStateRace)),
    };
  });
  return { races, page };
}
const byTrack = (races) => Object.fromEntries(races.map((race) => [race.TrackID, race]));
const details = ({ RaceID, Day, ...rest }) => rest;
const newRace = (trackId) => ({ trackId: String(trackId), type: "0", state: "0", isF2Race: 0, isF3Race: 0, rainPractice: "0", rainQuali: "3", rainRace: "5" });
const sunday = (day) => day + ((8 - (day % 7)) % 7);

/** Opens the save with no race weekend under way, and at least six races left. */
async function openBetweenRaces() {
  const db = await open();
  db.run(`UPDATE Races SET State = 0 WHERE State = 1`);
  const { races } = calendar(db);
  const left = races.filter((race) => race.State === 0).length;
  if (left < 6) {
    const reopened = races.slice(-6);
    db.run(`UPDATE Races SET State = 0 WHERE RaceID IN (${reopened.map((race) => race.RaceID).join(", ")})`);
    db.run(`UPDATE Player_State SET Day = ?`, [reopened[0].Day - 5]);
  }
  return db;
}

function assertSoundCalendar(db, races, page) {
  assert.deepEqual(races.map((race) => String(race.TrackID)), page.map((race) => race.trackId), "the order asked for");
  assert.equal(new Set(races.map((race) => sunday(race.Day))).size, races.length, "one race a weekend");
  const waiting = races.filter((race) => race.State === 0);
  assert.deepEqual(waiting.map((race) => race.RaceID), waiting.map((race) => race.RaceID).sort((a, b) => a - b), "numbered by date");
  assert.equal(db.one(`SELECT COUNT(*) FROM Races WHERE RaceID < 0`), 0);
}

test("saving the calendar unchanged writes nothing, and a weather edit only that weather", { skip }, async () => {
  const db = await open();
  const before = contents(db);
  const { races, page } = calendar(db);
  await edit("editCalendar", { racesData: page });
  assert.deepEqual(changedTables(before, contents(db)), []);

  // Also while a race weekend is under way
  const i = races.findIndex((race) => race.State !== 2);
  db.run(`UPDATE Races SET State = 1 WHERE RaceID = ?`, [races[i].RaceID]);
  const underWay = calendar(db).races;
  const value = page[i].rainRace === "4" ? 5 : 4;
  await edit("editCalendar", { racesData: page.with(i, { ...page[i], rainRace: String(value) }) });
  assert.deepEqual(calendar(db).races, underWay.with(i, { ...underWay[i], RainRace: 1, WeatherStateRace: WEATHER[value] }));
});

test("a moved race keeps its weather and temperatures, and the others their dates", { skip }, async () => {
  const db = await openBetweenRaces();
  const { races, page } = calendar(db);
  // The last race goes before the third from the end
  const last = races.length - 1;
  const moved = page.toSpliced(last, 1).toSpliced(last - 2, 0, page[last]);
  const message = notice(await edit("editCalendar", { racesData: moved }));
  const after = calendar(db).races;
  assertSoundCalendar(db, after, moved);
  const old = byTrack(races);
  for (const race of after) assert.deepEqual(details(race), details(old[race.TrackID]), "weather, temperatures, format and state");
  const dated = after.filter((race) => race.Day !== old[race.TrackID].Day);
  assert.ok(dated.length >= 1 && dated.length <= 3, `${dated.length} new dates`);
  for (const race of after.slice(0, last - 3)) assert.equal(race.Day, old[race.TrackID].Day);
  for (const race of dated) assert.equal(race.Day % 7, old[race.TrackID].Day % 7, "a Saturday race stays on Saturday");
  assert.match(message, /new dates: /);

  const again = contents(db);
  await edit("editCalendar", { racesData: moved });
  assert.deepEqual(changedTables(again, contents(db)), [], "the same calendar again changes nothing");
});

test("a race goes into a free weekend without moving any other", { skip }, async () => {
  const db = await openBetweenRaces();
  const { races, page } = calendar(db);
  const gap = races.findIndex((race, i) => i > 0 && races[i - 1].State === 0 && i < races.length - 1 && sunday(race.Day) - sunday(races[i - 1].Day) > 7);
  assert.ok(gap > 0, "the save has a free weekend");
  const last = races.length - 1;
  const moved = page.toSpliced(last, 1).toSpliced(gap, 0, page[last]);
  await edit("editCalendar", { racesData: moved });
  const after = byTrack(calendar(db).races);
  assert.deepEqual(races.filter((race) => after[race.TrackID].Day !== race.Day).map((race) => race.TrackID), [races[last].TrackID]);
});

test("removing and adding a race leaves the others' dates alone", { skip }, async () => {
  const db = await openBetweenRaces();
  const { races, page } = calendar(db);
  const old = byTrack(races);
  const fewer = page.toSpliced(page.length - 3, 1);
  await edit("editCalendar", { racesData: fewer });
  let after = calendar(db).races;
  assertSoundCalendar(db, after, fewer);
  for (const race of after) assert.deepEqual({ ...race, RaceID: 0 }, { ...old[race.TrackID], RaceID: 0 });

  const more = fewer.toSpliced(page.length - 3, 0, newRace(page[page.length - 3].trackId));
  await edit("editCalendar", { racesData: more });
  after = calendar(db).races;
  assertSoundCalendar(db, after, more);
  const added = after[page.length - 3];
  assert.deepEqual([added.State, added.WeatherStatePractice, added.RainPractice, added.WeatherStateQualifying, added.RainQualifying, added.WeatherStateRace],
    [0, 1, 0, 8, 1, 32]);
  assert.ok(added.TemperatureRace > 0);
  for (const race of after) if (race !== added) assert.equal(race.Day, old[race.TrackID].Day);
});

test("a calendar that can't be is refused", { skip }, async () => {
  const db = await openBetweenRaces();
  const { races, page } = calendar(db);
  const send = (racesData, message) => refused(db, "editCalendar", { racesData }, message);
  const last = page.length - 1;
  await send([...page, page[last]], /in the calendar twice/);
  await send([...page.slice(0, last), newRace(page[last - 1].trackId)], /in the calendar twice/);
  await send([...page, newRace(9999)], /Track 9999 isn't in this save/);
  await send([], /at least one race/);
  await send(page.with(last, { ...page[last], rainRace: "9" }), /Sunday's weather isn't valid/);
  await send(page.with(last, { ...page[last], type: "7" }), /format: enter a whole number from 0 to 2/);
  if (races[0].State === 2) {
    await send(page.slice(1), /already run must stay first/);
    await send([page[last], ...page.slice(0, last)], /already run must stay first/);
    await send(page.with(0, { ...page[0], type: page[0].type === "0" ? "1" : "0" }), /already been run/);
  }
  // Races further away than the season has weekends left
  db.run(`UPDATE Player_State SET Day = ?`, [races[last].Day - 1]);
  await send(page.toSpliced(last, 1).toSpliced(last - 2, 0, page[last]), /aren't enough free weekends/);
});

test("the calendar can't be rearranged during a race weekend", { skip }, async () => {
  const db = await openBetweenRaces();
  const { races, page } = calendar(db);
  db.run(`UPDATE Races SET State = 1 WHERE RaceID = ?`, [races.find((race) => race.State === 0).RaceID]);
  const last = page.length - 1;
  const message = /race weekend is under way/;
  await refused(db, "editCalendar", { racesData: page.toSpliced(last, 1) }, message);
  await refused(db, "editCalendar", { racesData: [...page.slice(0, last - 1), page[last], page[last - 1]] }, message);
  await refused(db, "editCalendar", { racesData: page.with(last, { ...page[last], type: page[last].type === "0" ? "1" : "0" }) }, message);
});

/* ---- Limits ------------------------------------------------------------------------------------ */

test("regulations outside the game's limits are refused", { skip }, async () => {
  const db = await open();
  const { fetchRegulationsData } = await import(SRC("backend/scriptUtils/regulationsUtils.js"));
  const page = (change) => { const data = fetchRegulationsData(); change?.(data); return data; };
  const send = (change, message) => refused(db, "editRegulations", page(change), message);
  const before = contents(db);
  await edit("editRegulations", page());
  assert.deepEqual(changedTables(before, contents(db)), [], "saving it unchanged writes nothing");

  await send((data) => { data.enumChanges.EngineLimit.CurrentValue = 99; }, /Engine limit: enter a whole number from 2 to 6/);
  await send((data) => { data.enumChanges.EngineLimit.CurrentValue = 5; data.enumChanges.SpendingCap.CurrentValue = 1; }, /Spending cap/);
  await send((data) => { data.enumChanges.FastestLapBonusPoint.CurrentValue = 2; }, /from 0 to 1/);
  await send((data) => { data.enumChanges.PointScheme.CurrentValue = 77; }, /Point scheme 77 doesn't exist/);
  await send((data) => { data.enumChanges.Refuelling = { CurrentValue: 1 }; }, /isn't a regulation of this save/);
  await send((data) => { data.pointSchemes[1][0].Points = -5; }, /Points scheme 1, position 1: enter a whole number from 0 to/);
  await send((data) => { data.partResources[1][0].CfdBlocks = "many"; }, /Resource package 1, position 1/);

  // A points scheme the page adds, and uses, in one save
  const rows = Array.from({ length: 11 }, (_, i) => ({ RacePos: i + 1, Points: 11 - i }));
  await edit("editRegulations", page((data) => {
    data.enumChanges.EngineLimit.CurrentValue = 5;
    data.enumChanges.PointScheme.CurrentValue = 9;
    data.pointSchemes[9] = rows;
  }));
  assert.deepEqual(db.rows(`SELECT Name, CurrentValue FROM Regulations_Enum_Changes WHERE Name IN ('EngineLimit', 'PointScheme') ORDER BY Name`),
    [["EngineLimit", 5], ["PointScheme", 9]]);
  assert.deepEqual(fetchRegulationsData().pointSchemes[9], rows);
});

test("counts and conditions outside their limits are refused", { skip }, async () => {
  const db = await open();
  const team = 1;
  const [item, condition] = db.row(`SELECT i.ItemID, i.Condition FROM Parts_Items i JOIN Parts_Designs d ON d.DesignID = i.DesignID
    WHERE d.TeamID = ? AND d.PartType = 0 ORDER BY i.ItemID`, [team]);
  const wrongItem = db.one(`SELECT i.ItemID FROM Parts_Items i JOIN Parts_Designs d ON d.DesignID = i.DesignID WHERE d.TeamID = 2 AND d.PartType = 0`);
  await refused(db, "setAllFittedPartsCount", { count: 100, selectedTeamID: team }, /Fitted parts: enter a whole number from 2 to 99/);
  await refused(db, "setAllFittedPartsCount", { count: "x", selectedTeamID: team }, /Fitted parts/);
  await refused(db, "setAllPowerUnitCondition", { condition: 1.4 }, /Condition: enter a number from 0 to 1/);
  await refused(db, "editEngineCondition", { teamID: team, items: [{ itemID: item, condition: 0.5 }, { itemID: item, condition: -1 }] }, /Condition/);
  await refused(db, "editEngineCondition", { teamID: team, items: [{ itemID: wrongItem, condition: 0.5 }] }, /isn't one of this team's/);

  const before = contents(db);
  await edit("editEngineCondition", { teamID: team, items: [{ itemID: item, condition: Number((condition * 100).toFixed(1)) / 100 }] });
  assert.deepEqual(changedTables(before, contents(db)), [], "the condition as the page shows it isn't an edit");
});

test("the set-up button takes only the set-up's share of the garage's time", { skip }, async () => {
  const db = await open();
  const player = db.one(`SELECT TeamID FROM Player`);
  const race = db.one(`SELECT RaceID FROM Races WHERE SeasonID = (SELECT CurrentSeason FROM Player_State) AND State != 2 ORDER BY Day LIMIT 1`);
  // A practice session under way, with the garage at work on both cars
  db.run(`UPDATE Races SET State = 0 WHERE State = 1`);
  db.run(`UPDATE Races SET State = 1 WHERE RaceID = ?`, [race]);
  db.run(`DELETE FROM Save_Weekend`);
  const weekend = { ID: 0, RaceID: race, WeekendStage: 1, TimeRemaining: 2484 };
  fillRow(db, "Save_Weekend", weekend);
  db.run(`DELETE FROM Save_CarConfig`);
  const car = { TeamID: player, PerfectSetupToe: 0.25, CurrentSetupToe: 0.5 };
  fillRow(db, "Save_CarConfig", { ...car, LoadoutID: 0, ConfigTimeCarSetup: 6, ConfigTimeComponent: 20, ConfigTimeTyres: 8, ConfigTimeTotal: 34, ConfigTimeRemaining: 30 });
  fillRow(db, "Save_CarConfig", { ...car, LoadoutID: 1, ConfigTimeCarSetup: 6, ConfigTimeComponent: 0, ConfigTimeTyres: 0, ConfigTimeTotal: 6, ConfigTimeRemaining: 2 });
  await edit("optimiseSetup");
  assert.deepEqual(db.rows(`SELECT CurrentSetupToe, ConfigTimeCarSetup, ConfigTimeComponent, ConfigTimeTyres, ConfigTimeTotal, ConfigTimeRemaining
    FROM Save_CarConfig ORDER BY LoadoutID`), [[0.25, 0, 20, 8, 28, 24], [0.25, 0, 0, 0, 0, 0]]);
  assert.equal(db.one(`SELECT TimeRemaining FROM Save_Weekend`), 2484, "the session's time is left alone");
});

/** Inserts a row, with 0 in every column that isn't given. */
function fillRow(db, table, values) {
  const columns = db.rows(`PRAGMA table_info(${table})`).map((column) => column[1]);
  db.run(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`, columns.map((column) => values[column] ?? 0));
}

/* ---- Parts -------------------------------------------------------------------------------------- */

// A fitted front wing whose item is gone, with two spares in the state given
function brokenLoadout(db, spares) {
  const [team, loadout, design, item] = db.row(`SELECT TeamID, LoadoutID, DesignID, ItemID FROM Parts_CarLoadout WHERE PartType = 4 ORDER BY TeamID, LoadoutID LIMIT 1`);
  db.run(`DELETE FROM Parts_Items WHERE DesignID = ? AND ItemID NOT IN (SELECT ItemID FROM Parts_CarLoadout WHERE ItemID IS NOT NULL)`, [design]);
  const highest = db.one(`SELECT MAX(ItemID) FROM Parts_Items`);
  spares.forEach(([condition, state], i) => db.run(`INSERT INTO Parts_Items (ItemID, DesignID, BuildWork, Condition, ManufactureNumber, InspectionState)
    VALUES (?, ?, 500, ?, ?, ?)`, [highest + 1 + i, design, condition, 90 + i, state]));
  db.run(`UPDATE Parts_CarLoadout SET ItemID = NULL WHERE TeamID = ? AND LoadoutID = ? AND PartType = 4`, [team, loadout]);
  db.run(`DELETE FROM Parts_Items WHERE ItemID = ?`, [item]);
  return { highest, fitted: () => db.row(`SELECT i.ItemID, i.DesignID = ${design}, i.Condition, i.InspectionState FROM Parts_CarLoadout l
    JOIN Parts_Items i ON i.ItemID = l.ItemID WHERE l.TeamID = ? AND l.LoadoutID = ? AND l.PartType = 4`, [team, loadout]) };
}

test("a repair fits only a sound spare, or makes a new part", { skip }, async () => {
  const { repairCarLoadoutItemAssociations } = await import(SRC("backend/scriptUtils/carAnalysisUtils.js"));
  let db = await open();
  let car = brokenLoadout(db, [[0, 3], [1, 3], [1, 2], [0, 0], [0.04, 0], [0.9, 0], [1, 0]]);
  repairCarLoadoutItemAssociations();
  assert.deepEqual(car.fitted(), [car.highest + 6, 1, 0.9, 0], "the first sound one");

  db = await open();
  car = brokenLoadout(db, [[0, 3], [1, 3], [1, 2], [0, 0], [0.04, 0]]);
  const { createdItems } = repairCarLoadoutItemAssociations();
  assert.ok(createdItems >= 1);
  assert.deepEqual(car.fitted().slice(1), [1, 1, 0], "a new part, when no spare is sound");
  assert.ok(car.fitted()[0] > car.highest + 5);
});

/* ---- Engines ------------------------------------------------------------------------------------ */

test("an engine edit writes what was changed, and names every team it reaches", { skip }, async () => {
  const db = await open();
  const { fetchEngines } = await import(SRC("backend/scriptUtils/dbUtils.js"));
  const { combined_dict } = await import(SRC("frontend/config.js"));
  // The page sends all four manufacturers, to one decimal
  const page = () => Object.fromEntries(fetchEngines()[0].filter(([id]) => id <= 10)
    .map(([id, stats]) => [id, Object.fromEntries(Object.entries(stats).map(([stat, value]) => [stat, value.toFixed(1)]))]));
  db.run(`UPDATE Custom_Engines_Stats SET unitValue = 83.4567 WHERE designId = 1 AND partStat = 10`);
  let before = contents(db);
  const same = await edit("editEngine", { engines: page() });
  assert.equal(notice(same), "The manufacturers' engines already had these stats");
  assert.deepEqual(changedTables(before, contents(db)), []);

  const engine = db.one(`SELECT engineId FROM Custom_Engine_Allocations WHERE teamId <= 10 GROUP BY engineId ORDER BY COUNT(*) DESC, engineId LIMIT 1`);
  const teams = db.rows(`SELECT teamId FROM Custom_Engine_Allocations WHERE engineId = ? AND teamId <= 10 ORDER BY teamId`, [engine]).map((row) => row[0]);
  assert.ok(teams.length > 1);
  const engines = page();
  engines[engine][18] = "71.3";
  const powerOf = () => db.rows(`SELECT d.TeamID, d.PartType, s.PartStat, s.Value, s.UnitValue FROM Parts_Designs d
    JOIN Parts_Designs_StatValues s ON s.DesignID = d.DesignID WHERE d.PartType <= 2 AND d.TeamID <= 10 ORDER BY 1, 2, 3`);
  const old = powerOf();
  const message = notice(await edit("editEngine", { engines }));
  assert.equal(message, `Updated the manufacturers' engines, in the cars of ${teams.map((team) => combined_dict[team]).join(", ")}`);
  const changed = powerOf().filter((row, i) => JSON.stringify(row) !== JSON.stringify(old[i]));
  assert.deepEqual(changed.map(([team, partType, stat, , unitValue]) => [team, partType, stat, unitValue]), teams.map((team) => [team, 1, 15, 71.3]),
    "only the ERS, and only of the teams named");
  assert.equal(db.one(`SELECT unitValue FROM Custom_Engines_Stats WHERE designId = 1 AND partStat = 10`), 83.4567, "a value that wasn't typed keeps its decimals");

  before = contents(db);
  await edit("editEngine", { engines });
  assert.deepEqual(changedTables(before, contents(db)), [], "the same edit again changes nothing");
  engines[engine][10] = "fast";
  await refused(db, "editEngine", { engines }, /enter a number of at least 0/);
  await refused(db, "editEngine", { engines: { 777: { 10: 80 } } }, /Engine 777 doesn't exist/);
});

test("a custom engine no team uses changes no car", { skip }, async () => {
  const db = await open();
  const stats = { 6: "70.0", 10: "90.0", 11: "75.0", 12: "77.0", 14: "70.0", 18: "60.0", 19: "61.0" };
  const send = (name, changes = {}) => edit("customEngines", { enginesData: { 901: { name, stats: { ...stats, ...changes } } } });
  assert.equal(notice(await send("test engine")), "Updated the custom engines; no team uses the ones changed");
  assert.equal(db.one(`SELECT Name FROM Custom_Engines_List WHERE engineId = 901`), "Test engine");
  assert.equal(notice(await send("test engine")), "The custom engines already had these stats");
  db.run(`UPDATE Custom_Engine_Allocations SET engineId = 901 WHERE teamId = 6`);
  assert.match(notice(await send("test engine", { 10: "91" })), /^Updated the custom engines, in the cars of [^,]+$/);
});

/* ---- The original editor's development freeze ---------------------------------------------------- */

// Its main parts, as version 3.6 of the original editor stores them in a save
function addOriginalFreeze(db) {
  for (const [name] of db.rows(`SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'freeze_development%'`)) db.run(`DROP TRIGGER ${name}`);
  db.run(`CREATE TABLE Custom_Frozen_Car_Development (TeamID INTEGER, PartType INTEGER, PartStat INTEGER, Value decimal(8, 4), UnitValue decimal(8, 4),
    PRIMARY KEY (TeamID, PartType, PartStat))`);
  db.run(`INSERT OR IGNORE INTO Custom_Frozen_Car_Development SELECT d.TeamID, d.PartType, s.PartStat, s.Value, s.UnitValue
    FROM Parts_Designs d JOIN Parts_Designs_StatValues s ON s.DesignID = d.DesignID WHERE d.PartType BETWEEN 3 AND 8 ORDER BY d.DesignID DESC`);
  const body = `WHEN EXISTS (SELECT 1 FROM Parts_Designs d JOIN Custom_Frozen_Car_Development f ON f.TeamID = d.TeamID AND f.PartType = d.PartType
      AND f.PartStat = NEW.PartStat WHERE d.DesignID = NEW.DesignID AND NEW.Value != f.Value)
    BEGIN UPDATE Parts_Designs_StatValues SET Value = (SELECT f.Value FROM Parts_Designs d JOIN Custom_Frozen_Car_Development f ON f.TeamID = d.TeamID
      AND f.PartType = d.PartType AND f.PartStat = NEW.PartStat WHERE d.DesignID = NEW.DesignID) WHERE DesignID = NEW.DesignID AND PartStat = NEW.PartStat; END`;
  db.run(`CREATE TRIGGER freeze_development AFTER INSERT ON Parts_Designs_StatValues ${body}`);
  db.run(`CREATE TRIGGER freeze_development_stats_update AFTER UPDATE OF Value ON Parts_Designs_StatValues ${body}`);
}

test("opening a save keeps the original editor's freeze and says so; a car edit replaces it", { skip }, async () => {
  const db = await open();
  addOriginalFreeze(db);
  const freeze = () => db.rows(`SELECT name, tbl_name FROM sqlite_master WHERE name LIKE 'freeze_development%' OR name = 'Custom_Frozen_Car_Development' ORDER BY name`);
  const original = freeze();
  assert.equal(original.length, 3);

  const opened = await edit("saveSelected");
  assert.match(notice(opened), /has the original editor's development freeze\. It stays until you edit a car/);
  assert.deepEqual(freeze(), original);

  await edit("setTeamOverallPerformance", { teamID: "6", teamName: "Williams", overall: 40 });
  assert.deepEqual(freeze(), [["freeze_development", "Parts_Designs"]], "this app's freeze, and nothing left of the other");
  const second = await edit("setTeamOverallPerformance", { teamID: "6", teamName: "Williams", overall: 40 });
  assert.match(notice(second), /to 40\.00% \((39\.9|40\.0)\d% applied\)/, "the edit wasn't put back");
  assert.doesNotMatch(notice(await edit("saveSelected")), /original editor's/);
});
