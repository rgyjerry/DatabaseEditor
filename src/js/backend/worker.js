import {
  fetchSeasonResults, fetchEventsFrom, fetchTeamsStandings,
  fetchTeamsStandingsWithPositionChange,
  fetchDrivers, fetchStaff, fetchEngines, fetchYear, fetchDriverNumbers, checkCustomTables, checkYearSave,
  fetchOneDriverSeasonResults, fetchOneTeamSeasonResults, fetchEventsDoneFrom, planEngineEdit, applyEngineEdit, fetchDriversPerYear, fetchDriverContracts,
  updateCustomConfig, fetchCustomConfig, updateTeamLogos,
  fetch2025ModData, check2025ModCompatibility,
  fetchPointsRegulations,
  fetchSessionResults,
  getDate,
  snapshotEnginePowerProgression,
  fetchCustomSeasonResultsPackage,
  fetchSeasonYearsForRecordsExport,
  exportSeasonsRecordsArchive,
  importSeasonsRecordsArchive,
  getCurrentAndNextSeasonGridLineups,
  setDriverOfTheDay,
  forgetComputedDriverOfTheDay,
  clearSeasonCaches
} from "./scriptUtils/dbUtils";
import { getPerformanceAllTeams, getPerformanceAllTeamsSeason, getAttributesAllTeams, getPerformanceAllCars, getAttributesAllCars, getAttributesAllTeamsExpertise, getAttributesAllCarsExpertise, getAttributesAllTeamsNextSeasonCar, getAttributesAllCarsNextSeasonCar, getEngineEditRaceIds, setMinPowerUnitCondition, setAllPowerUnitCondition } from "./scriptUtils/carAnalysisUtils"
import { setDatabase, getMetadata, getDatabase, queryDB } from "./dbManager";
import { fetchHead2Head, fetchHead2HeadTeam } from "./scriptUtils/head2head";
import { editTeam, fetchTeamData } from "./scriptUtils/editTeamUtils";
import { overwritePerformanceTeam, updateItemsForDesignDict, fitLoadoutsDict, getPartsFromTeam, getUnitValueFromParts, getAllPartsFromTeam, getMaxDesign, getUnitValueFromOnePart, deleteCustomEngineAndReassign, getTeamExpertise, getTeamNextSeasonCarExpertise, updateTeamExpertise, updateTeamNextSeasonExpertise, getTeamPowerUnitConditionData, updateTeamPowerUnitCondition, adjustTeamOverallToTarget, copyTeamPerformance, syncSeasonDesignsToLatest, setOverallPerformanceTeam, setFittedPartsCountAllTeams, fitLatestPartsAllTeams as fitLatestPartsAllTeamsForGrid, repairCarLoadoutItemAssociations, keepChangedPartStats, keepChangedExpertise } from "./scriptUtils/carAnalysisUtils";
import { setGlobals, getGlobals } from "./commandGlobals";
import { editAge, editGeneratedStaffBasicData, editMarketability, editName, editRetirement, editSuperlicense, editCode, editMentality, editStats, setAllDriversStatsTo85, setMainStatsForStaff, staffSnapshot, statsPutBack, mentalityPutBack, describeStatsEdit } from "./scriptUtils/eidtStatsUtils";
import { editCalendar, fetchCalendar, fetchPreviousSeasonCalendar, fetchTrackMetadata } from "./scriptUtils/calendarUtils";
import { fireDriver, hireDriver, swapDrivers, editContract, futureContract, CONTRACT_PLACEHOLDERS_24, fetchJuniorGrid, assignJuniorSeat, bulkUpdateCurrentGridContractEndSeason } from "./scriptUtils/transferUtils";
import {
  change2024Standings, changeDriverLineUps, changeStats, removeFastestLap, timeTravelWithData, manageAffiliates, changeRaces, manageStandings,
  insertStaff2025, manageFeederSeries, changeDriverEngineerPairs, updatePerofmrnace2025, fixes_mod
} from "./scriptUtils/modUtils";
import { fetchSeasonReviewData, getSelectedRecord, getSelectedTeamRecord, editRaceResults } from "./scriptUtils/recordUtils";
import { teamReplaceDict } from "./commandGlobals";
import { excelToDate } from "./scriptUtils/eidtStatsUtils";
import { analyzeFileToDatabase, repack } from "./UESaveHandler";
import { fetchRegulationsData, updateRegulations } from "./scriptUtils/regulationsUtils.js";
import { cleanupBrokenInboxMessages, deleteProblematicTriggers, editFreezeDevelopment, isFreezeDevelopmentActive, findOriginalFreeze } from "./scriptUtils/triggerUtils.js";
import { createDraftStaff, fetchCountryLocaleWithFace, fetchRandomDraftForename, fetchRandomStaffAttributes, fetchRandomStaffDraft } from "./scriptUtils/createStaffUtils.js";
import { buildFaceGalleryEntries } from "./scriptUtils/faceUtils.js";
import { fetchCurrentWeekendSetup, optimiseCurrentWeekendSetup } from "./scriptUtils/setupUtils.js";

import { checkNumber, describeFreeze } from "./scriptUtils/editChecks.js";

import initSqlJs from 'sql.js';
import { combined_dict, loadSaveTracks } from "../frontend/config";

// The freeze trigger reverts changes to AI design progress and dates, so manual edits lift the freeze
// while they run and restore it afterwards. The original editor's freeze would put every edited stat
// back, so after an edit this app's own freeze stands in its place (the page says so on opening).
function editWithFreezeDevelopmentRefresh(edit) {
  const isFrozen = isFreezeDevelopmentActive();
  if (isFrozen || findOriginalFreeze()) editFreezeDevelopment(0);
  try {
    return edit();
  }
  finally {
    if (isFrozen) editFreezeDevelopment(1);
  }
}

function getTeamName(data) {
  return combined_dict[data.teamID] || teamReplaceDict[data.teamName];
}

/** The id of a team on this save's grid; anything else is refused before the first change. */
function checkGridTeam(teamIDRaw, yearData) {
  const teamID = Number(teamIDRaw);
  if ((teamID >= 1 && teamID <= 10 && Number.isInteger(teamID)) || (teamID === 32 && hasCustomTeam(yearData))) return teamID;
  throw new Error(`Team ${teamIDRaw} isn't on this save's grid`);
}

const OVERALL_MODES = { performance: "aero score", expertise: "expertise", nextSeasonCar: "next season car" };

function checkOverallMode(mode = "performance") {
  if (!Object.hasOwn(OVERALL_MODES, mode)) throw new Error(`"${mode}" isn't a car overall`);
  return mode;
}

/** The targets of an edit, all checked before the first team is changed. */
function checkOverallTargets(targets, yearData) {
  if (!Array.isArray(targets) || !targets.length) throw new Error("No teams were given");
  const checked = targets.map((target) => {
    const teamID = checkGridTeam(target?.teamID, yearData);
    const teamName = target.teamName || combined_dict[teamID];
    return { ...target, teamID, teamName, targetOverall: checkNumber(target.targetOverall, { label: `${teamName}'s target`, min: 0, max: 100 }) };
  });
  if (new Set(checked.map((target) => target.teamID)).size !== checked.length) throw new Error("A team is in the list twice");
  return checked;
}

function describeOverallTargets(targets, results, mode) {
  const changed = results.filter((result) => result.changed).length;
  const missed = targets.flatMap((target, i) => Math.abs(results[i].achieved - results[i].requested) > 0.15
    ? [`${target.teamName} reached ${results[i].achieved.toFixed(2)}% instead of ${results[i].requested.toFixed(2)}%`] : []);
  const done = changed ? `Changed the ${OVERALL_MODES[mode]} of ${changed} team${changed === 1 ? "" : "s"}` : `Every team already had its ${OVERALL_MODES[mode]}`;
  return [done, ...missed].join("; ");
}

/** Edits engines and says which teams' cars that changed: a supplier's engine is in several. */
function editEngineStats(engines, label) {
  const plan = planEngineEdit(engines);
  if (!plan.length) return `The ${label} already had these stats`;
  snapshotEnginePowerProgression(plan.map(({ engineId }) => engineId), 'pre_engine_edit');
  const teams = applyEngineEdit(plan).map((teamID) => combined_dict[teamID]);
  return teams.length ? `Updated the ${label}, in the cars of ${teams.join(", ")}` : `Updated the ${label}; no team uses the ones changed`;
}

function getCustomDriverSeasonPoints(driver) {
  const races = driver.races || [];
  return races.reduce((sum, race) => {
    const racePoints = race.points || 0;
    const qualiPoints = race.qualifyingPoints || 0;
    const sprintPoints = race.sprintPoints || 0;
    return sum
      + (racePoints > 0 ? racePoints : 0)
      + (qualiPoints > 0 ? qualiPoints : 0)
      + (sprintPoints > 0 ? sprintPoints : 0);
  }, 0);
}

function getCustomQualifyingPosition(race) {
  return race.qualifyingPos ?? race.startingPos ?? 99;
}

function normalizeCustomHeadToHeadPos(pos) {
  if (pos <= 0 || pos === 99) return 999;
  return pos;
}

function buildCustomQualifyingStageCounts(results, driversStandings) {
  const cutoffQ2 = getGlobals().isCreateATeam ? 16 : 15;
  const standingsByDriverId = new Map(
    driversStandings.map((driver) => [driver.DriverID, driver.Position])
  );

  return results.map((driver) => {
    const races = driver.races || [];
    return {
      id: driver.driverId,
      name: driver.driverName,
      teamId: driver.latestTeamId,
      poleCount: races.filter((race) => getCustomQualifyingPosition(race) === 1).length,
      q3Count: races.filter((race) => {
        const qualiPos = getCustomQualifyingPosition(race);
        return qualiPos > 0 && qualiPos !== 99 && qualiPos <= 10;
      }).length,
      q2Count: races.filter((race) => {
        const qualiPos = getCustomQualifyingPosition(race);
        return qualiPos > 0 && qualiPos !== 99 && qualiPos <= cutoffQ2;
      }).length
    };
  }).filter((entry) => entry.poleCount > 0 || entry.q3Count > 0 || entry.q2Count > 0)
    .sort((a, b) =>
      b.poleCount - a.poleCount
      || b.q3Count - a.q3Count
      || b.q2Count - a.q2Count
      || (standingsByDriverId.get(a.id) ?? 999) - (standingsByDriverId.get(b.id) ?? 999)
    );
}

function buildCustomTeamMateHeadToHead(results, teamsStandings, lastRaceDoneId) {
  const driversByTeamId = new Map();
  const teamPositionById = new Map(
    teamsStandings.map((row) => [row[0], row[1]])
  );

  results.forEach((driver) => {
    const race = driver.races.find((entry) => entry.raceId === lastRaceDoneId);
    if (!race) return;
    const teamId = race?.teamId ?? driver.latestTeamId;
    if (!teamId) return;
    if (!driversByTeamId.has(teamId)) driversByTeamId.set(teamId, []);
    driversByTeamId.get(teamId).push({
      driverId: driver.driverId,
      driverName: driver.driverName,
      finishingPos: normalizeCustomHeadToHeadPos(race.finishingPos)
    });
  });

  return Array.from(driversByTeamId.entries())
    .sort((a, b) => (teamPositionById.get(a[0]) ?? 999) - (teamPositionById.get(b[0]) ?? 999))
    .map(([teamId, drivers]) => {
      const selectedDrivers = [...drivers]
        .sort((a, b) => a.finishingPos - b.finishingPos || a.driverId - b.driverId)
        .slice(0, 2);

      if (selectedDrivers.length < 2) return null;

      const [driver1, driver2] = selectedDrivers;
      const driver1Data = results.find((driver) => driver.driverId === driver1.driverId);
      const driver2Data = results.find((driver) => driver.driverId === driver2.driverId);
      const byRaceId = new Map();

      driver1Data.races.forEach((race) => {
        if (race.teamId !== teamId) return;
        const raceId = race.raceId;
        if (!byRaceId.has(raceId)) byRaceId.set(raceId, new Map());
        byRaceId.get(raceId).set(driver1.driverId, race);
      });

      driver2Data.races.forEach((race) => {
        if (race.teamId !== teamId) return;
        const raceId = race.raceId;
        if (!byRaceId.has(raceId)) byRaceId.set(raceId, new Map());
        byRaceId.get(raceId).set(driver2.driverId, race);
      });

      let raceAhead1 = 0;
      let raceAhead2 = 0;
      let qualiAhead1 = 0;
      let qualiAhead2 = 0;

      byRaceId.forEach((raceMap) => {
        const d1Race = raceMap.get(driver1.driverId);
        const d2Race = raceMap.get(driver2.driverId);
        if (!d1Race || !d2Race) return;

        const fin1 = normalizeCustomHeadToHeadPos(d1Race?.finishingPos);
        const fin2 = normalizeCustomHeadToHeadPos(d2Race?.finishingPos);
        if (fin1 < fin2) raceAhead1++;
        else if (fin2 < fin1) raceAhead2++;

        const quali1 = normalizeCustomHeadToHeadPos(getCustomQualifyingPosition(d1Race));
        const quali2 = normalizeCustomHeadToHeadPos(getCustomQualifyingPosition(d2Race));
        if (quali1 < quali2) qualiAhead1++;
        else if (quali2 < quali1) qualiAhead2++;
      });

      return {
        teamId,
        driver1Id: driver1.driverId,
        driver2Id: driver2.driverId,
        driver1Name: driver1.driverName,
        driver2Name: driver2.driverName,
        raceHeadToHead: `${raceAhead1}-${raceAhead2}`,
        qualiHeadToHead: `${qualiAhead1}-${qualiAhead2}`,
        raceAhead1,
        raceAhead2,
        qualiAhead1,
        qualiAhead2
      };
    })
    .filter(Boolean);
}

function buildSeasonReviewFromCustomPackage(year, formula, customPackage) {
  const events = customPackage.events;
  const results = customPackage.results;
  const teams = customPackage.teams;
  const pointsInfo = fetchPointsRegulations();
  const lastRaceDoneId = [...events]
    .filter((eventRow) => eventRow[3] === 2)
    .map((eventRow) => eventRow[0])
    .pop() ?? events[events.length - 1]?.[0] ?? 0;

  const driversStandings = results.map((driver, index) => ({
    DriverID: driver.driverId,
    DriverName: driver.driverName,
    Position: driver.championshipPosition ?? (index + 1),
    Points: getCustomDriverSeasonPoints(driver),
    TeamID: driver.latestTeamId
  })).sort((a, b) => a.Position - b.Position || b.Points - a.Points);

  const pointsByTeamId = new Map();
  results.forEach((driver) => {
    driver.races.forEach((race) => {
      const teamId = race.teamId ?? driver.latestTeamId;
      if (!teamId) return;
      const total = (race.points > 0 ? race.points : 0)
        + (race.qualifyingPoints > 0 ? race.qualifyingPoints : 0)
        + (race.sprintPoints > 0 ? race.sprintPoints : 0);
      pointsByTeamId.set(teamId, (pointsByTeamId.get(teamId) || 0) + total);
    });
  });

  const teamsStandings = teams.map((teamRow) => {
    const teamId = teamRow[0];
    return [teamId, teamRow[1], pointsByTeamId.get(teamId) || 0];
  });

  const buildDriverRecordList = (predicate) => results.map((driver) => {
    const races = driver.races;
    return {
      name: driver.driverName,
      id: driver.driverId,
      record: "",
      value: races.filter(predicate).length,
      teamId: driver.latestTeamId,
      retired: 0
    };
  }).filter((entry) => entry.value > 0)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));

  const qualifyingStageCounts = buildCustomQualifyingStageCounts(results, driversStandings);

  const driverOfTheDayCounts = results.map((driver) => ({
    name: driver.driverName,
    id: driver.driverId,
    count: driver.races.filter((race) => race.driverOfTheDay).length,
    teamId: driver.latestTeamId
  })).filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const teamMateHeadToHead = buildCustomTeamMateHeadToHead(results, teamsStandings, lastRaceDoneId);

  return {
    year,
    formula,
    teamsStandings,
    driversStandings,
    events,
    pointsInfo,
    lastRaceDoneId,
    qualifyingStageCounts,
    driverOfTheDayCounts,
    teamMateHeadToHead,
    teamWinsTotals: [],
    teamPolesTotals: [],
    teamPodiumsTotals: [],
    polesRecords: buildDriverRecordList((race) => race.qualifyingPos === 1),
    podiumsRecords: buildDriverRecordList((race) => race.finishingPos >= 1 && race.finishingPos <= 3),
    winsRecords: buildDriverRecordList((race) => race.finishingPos === 1)
  };
}

function buildCustomRaceSessionPayload(year, raceId, sessionKey) {
  if (String(sessionKey || "").toLowerCase() !== "race") return null;

  const customPackage = fetchCustomSeasonResultsPackage(year, 1);
  if (!customPackage) return null;

  const event = customPackage.events.find((row) => row[0] === raceId);
  if (!event) return null;

  const results = customPackage.results.map((driver) => {
    const race = driver.races.find((entry) => entry.raceId === raceId);
    if (!race) return null;
    const fastestLap = race.fastestLap || 0;
    return {
      pos: race.finishingPos,
      grid: race.startingPos ?? race.qualifyingPos ?? 0,
      points: race.points,
      dnf: race.dnf ? 1 : 0,
      safetyCar: race.safetyCarDeployments || 0,
      virtualSafetyCar: race.virtualSafetyCarDeployments || 0,
      time: race.time || 0,
      laps: race.laps || 0,
      driverId: driver.driverId,
      teamId: race.teamId ?? driver.latestTeamId,
      raceNumber: 0,
      name: driver.driverName,
      fastestLap: fastestLap > 1 ? fastestLap : 0,
      nationality: driver.nationality || ""
    };
  }).filter(Boolean)
    .sort((a, b) => a.pos - b.pos || a.name.localeCompare(b.name));

  const dotdRow = customPackage.results.find((driver) =>
    driver.races.some((race) => race.raceId === raceId && race.driverOfTheDay)
  );

  return {
    meta: {
      raceId,
      trackId: event[1] ?? 0,
      weekendType: event[2] ?? 0,
      sessionKey: "race",
      dotdDriverId: dotdRow?.driverId ?? 0
    },
    results
  };
}

const createdDraftStaffIds = new Map();

function hasCustomTeam(yearData) {
  return yearData?.[1] !== null && yearData?.[1] !== undefined;
}

function postPerformanceRefresh(postMessage, yearData, selectedTeamId = null, flags = {}, customTeam = hasCustomTeam(yearData)) {
  const globals = getGlobals();
  const [performance, races] = getPerformanceAllTeamsSeason(customTeam, { useHistoricalEnginePower: true });
  const engineUpgradeRaceIds = getEngineEditRaceIds();
  postMessage({
    responseMessage: "Season performance fetched",
    content: [performance, races, engineUpgradeRaceIds],
    noti_msg: flags.noti_msg
  });

  const attributes = getAttributesAllTeams(customTeam);
  const expertiseAttributes = getAttributesAllTeamsExpertise(customTeam, globals.yearIteration);
  const nextSeasonCarAttributes = getAttributesAllTeamsNextSeasonCar(customTeam, globals.yearIteration);
  postMessage({ responseMessage: "Performance fetched", content: [performance[performance.length - 1], attributes, expertiseAttributes, nextSeasonCarAttributes] });

  const carPerformance = getPerformanceAllCars(customTeam);
  const carAttributes = getAttributesAllCars(customTeam);
  const carExpertiseAttributes = getAttributesAllCarsExpertise(customTeam, globals.yearIteration);
  const carNextSeasonAttributes = getAttributesAllCarsNextSeasonCar(customTeam, globals.yearIteration);
  postMessage({
    responseMessage: "Cars fetched",
    content: [carPerformance, carAttributes, carExpertiseAttributes, carNextSeasonAttributes],
    isEditCommand: flags.isEditCommand,
    unlocksDownload: flags.unlocksDownload
  });

  const teamId = Number(selectedTeamId);
  if (Number.isFinite(teamId) && teamId > 0) {
    const designDict = getPartsFromTeam(teamId);
    const unitValues = getUnitValueFromParts(designDict);
    const allParts = getAllPartsFromTeam(teamId);
    const maxDesign = getMaxDesign();
    const expertise = getTeamExpertise(teamId, globals.yearIteration);
    const nextSeasonCar = getTeamNextSeasonCarExpertise(teamId, globals.yearIteration);
    postMessage({ responseMessage: "Parts stats fetched", content: [unitValues, allParts, maxDesign, expertise, nextSeasonCar] });
  }
}

function formatCarLoadoutRepairNotice(result) {
  const changes = Number(result?.totalChanges) || 0;
  const created = Number(result?.createdItems) || 0;
  const createdText = created > 0 ? ` and created ${created} replacement item${created === 1 ? "" : "s"}` : "";
  return `Repaired ${changes} car-part loadout link${changes === 1 ? "" : "s"}${createdText}`;
}

function formatBrokenInboxCleanupNotice(result) {
  const removed = Number(result?.removed) || 0;
  return `Removed ${removed} broken inbox message${removed === 1 ? "" : "s"} with invalid sender data`;
}

function postBrokenInboxCleanup(postMessage, result) {
  if ((Number(result?.removed) || 0) <= 0) return;

  postMessage({
    responseMessage: "Broken inbox messages removed",
    noti_msg: formatBrokenInboxCleanupNotice(result),
    isEditCommand: true,
    unlocksDownload: true,
    autoChange: true
  });
}

function cleanupBrokenInboxAfterEdit(postMessage) {
  const result = cleanupBrokenInboxMessages();
  postBrokenInboxCleanup(postMessage, result);
  return result;
}

/**
 * Runs one of the automatic fixes made before an export. A fix that fails is undone and
 * skipped, so it can never stop the save from being exported. Returns the fix's name if it failed.
 */
function runRepairBeforeExport(name, repair) {
  const db = getDatabase();
  db.run("SAVEPOINT export_repair");
  try {
    repair();
    db.run("RELEASE export_repair");
    return null;
  } catch (error) {
    console.warn(`[Worker] ${name} failed before export, skipped:`, error);
    try {
      db.run("ROLLBACK TO export_repair");
      db.run("RELEASE export_repair");
    } catch (rollbackError) {
      console.error(`[Worker] Could not undo the failed ${name}:`, rollbackError);
    }
    return name;
  }
}

function postExportWarnings(failed, checksumWritten, postMessage) {
  const warnings = [
    failed.length && `Exported without the ${failed.join(" and ")}, which failed on this save.`,
    !checksumWritten && "This save's header has no checksum where the editor expects it, so the header was left as it was.",
  ].filter(Boolean);
  if (!warnings.length) return;
  postMessage({
    responseMessage: "Export warning",
    noti_msg: warnings.join(" "),
    noti_type: "error"
  });
}

// Diccionario de comandos
function postJuniorGridAndDrivers(formula, postMessage) {
  postMessage({ responseMessage: "Junior grid fetched", content: fetchJuniorGrid(formula) });
  const yearData = checkYearSave();
  postMessage({ responseMessage: "Drivers fetched", content: fetchDrivers(yearData[0]) });
}

function postDriversAndStaff(postMessage) {
  const yearData = checkYearSave();
  postMessage({ responseMessage: "Drivers fetched", content: fetchDrivers(yearData[0]) });
  postMessage({ responseMessage: "Staff fetched", content: fetchStaff(yearData[0]) });
}

// Reports an Attributes edit from what the save holds. When a freeze put values back, the page
// still shows what was typed, so it gets the people as the save has them.
function postStatsResult(postMessage, responseMessage, changed, putBack, message) {
  postMessage({
    responseMessage,
    noti_msg: message,
    ...(putBack && { noti_type: "error" }),
    ...(changed && { isEditCommand: true, unlocksDownload: true })
  });
  if (putBack) postDriversAndStaff(postMessage);
}

const workerCommands = {
  loadDB: async (data, postMessage) => {
    const SQL = await initSqlJs({
      // Bundled next to the worker (copied by webpack) so saves can be opened offline
      locateFile: file => new URL(file, self.location.href).href,
      wasmMemory: new WebAssembly.Memory({ initial: 1024, maximum: 2048 })
    });

    const { db, metadata } = await analyzeFileToDatabase(data.file, SQL);


    let day = metadata.careerSaveMetadata.Day;
    let date = excelToDate(day);

    // Set now, before any temp table exists: export sets it too, and changing it later would
    // drop the editor's temp tables (the computed Driver of the Day picks)
    db.exec("PRAGMA temp_store = MEMORY");
    setDatabase(db, metadata);
    clearSeasonCaches();

    postMessage({ responseMessage: "Database loaded", content: date });
  },
  exportSave: async (data, postMessage) => {
    const failed = [
      runRepairBeforeExport("car-part loadout repair", () => repairCarLoadoutItemAssociations()),
      runRepairBeforeExport("inbox cleanup", () => cleanupBrokenInboxMessages()),
    ].filter(Boolean);

    const result = repack(getDatabase(), getMetadata());

    postMessage({ responseMessage: "Database exported", content: result });
    postExportWarnings(failed, result.checksumWritten, postMessage);
  },
  panicDownload: async (data, postMessage) => {
    // The rescue export: only remove the editor's problem triggers, then write the save as it is.
    const failed = [
      runRepairBeforeExport("removal of problem triggers", () => deleteProblematicTriggers()),
    ].filter(Boolean);

    const result = repack(getDatabase(), getMetadata());

    postMessage({ responseMessage: "Database exported", content: result });
    postExportWarnings(failed, result.checksumWritten, postMessage);
  },

  yearSelected: (data, postMessage) => {
    const year = data.year
    const isCurrentYear = data.isCurrentYear ?? true;
    const formula = data.formula ? Number(data.formula) : 1;
    const customPackage = fetchCustomSeasonResultsPackage(year, formula);
    const results = customPackage ? customPackage.results : fetchSeasonResults(year, isCurrentYear, formula === 1, formula);
    const events = customPackage ? customPackage.events : fetchEventsFrom(year, formula);
    const teams = customPackage ? customPackage.teams : fetchTeamsStandingsWithPositionChange(year, formula);
    const pointsInfo = fetchPointsRegulations()

    postMessage({
      responseMessage: "Results fetched",
      content: [events, results, teams, pointsInfo]
    });
  },

  saveSelected: (data, postMessage) => {
    const tracks = fetchTrackMetadata();
    loadSaveTracks(tracks);
    postMessage({ responseMessage: "Tracks fetched", content: tracks });

    const yearData = checkYearSave();
    postMessage({ responseMessage: "Game Year", content: yearData });
    // F1 Manager 2022 runs through the "23" code paths (see compat/), but the UI hides
    // what it can't do. Its staff live in Staff_CommonData, which later games split.
    const isGame22 = Boolean(queryDB(`SELECT 1 FROM main.sqlite_master WHERE name = 'Staff_CommonData'`, [], 'singleValue'));
    postMessage({ responseMessage: "Game edition", content: isGame22 ? "22" : yearData[0] });

    checkCustomTables(yearData[0]);

    if (yearData[1] !== null) {
      setGlobals({ createTeam: true });
    }
    else {
      setGlobals({ createTeam: false });
    }

    setGlobals({ year: yearData[0] });

    const date = getDate();
    setGlobals({ date: date });

    CONTRACT_PLACEHOLDERS_24.endSeason = Number(yearData[0]) + 1;

    const repairResult = repairCarLoadoutItemAssociations(hasCustomTeam(yearData));
    const inboxCleanupResult = cleanupBrokenInboxMessages();

    const drivers = fetchDrivers(yearData[0]);
    postMessage({ responseMessage: "Save loaded successfully", content: drivers, noti_msg: "Save loaded successfully" });

    if (repairResult.totalChanges > 0) {
      postMessage({
        responseMessage: "Car loadouts repaired",
        noti_msg: formatCarLoadoutRepairNotice(repairResult),
        isEditCommand: true,
        unlocksDownload: true,
        autoChange: true
      });
    }

    postBrokenInboxCleanup(postMessage, inboxCleanupResult);

    if (findOriginalFreeze() === "frozen") {
      postMessage({
        responseMessage: "Original freeze found",
        noti_msg: "This save has the original editor's development freeze. It stays until you edit a car or the save's settings; then this app's freeze replaces it.",
        noti_type: "error"
      });
    }

    const staff = fetchStaff(yearData[0]);
    postMessage({ responseMessage: "Staff fetched", content: staff });

    const customConfig = fetchCustomConfig();
    postMessage({ responseMessage: "Config", content: customConfig });

    const engines = fetchEngines();
    postMessage({ responseMessage: "Engines fetched", content: engines });

    const calendar = fetchCalendar();
    postMessage({ responseMessage: "Calendar fetched", content: calendar });

    const regulations = fetchRegulationsData();
    postMessage({ responseMessage: "Regulations fetched", content: regulations });

    const year = fetchYear();
    postMessage({ responseMessage: "Year fetched", content: year });

    const previousYear = Number(year) - 1;
    const standings = fetchTeamsStandings(previousYear, 1);
    postMessage({ responseMessage: "Previous year teams standings fetched", content: { year: previousYear, standings } });


    const numbers = fetchDriverNumbers();
    postMessage({ responseMessage: "Numbers fetched", content: numbers });

    const [performance, races] = getPerformanceAllTeamsSeason(yearData[2], { useHistoricalEnginePower: true });
    const engineUpgradeRaceIds = getEngineEditRaceIds();
    postMessage({ responseMessage: "Season performance fetched", content: [performance, races, engineUpgradeRaceIds] });

    const attributes = getAttributesAllTeams(yearData[2]);
    const expertiseAttributes = getAttributesAllTeamsExpertise(yearData[2], getGlobals().yearIteration);
    const nextSeasonCarAttributes = getAttributesAllTeamsNextSeasonCar(yearData[2], getGlobals().yearIteration);
    postMessage({ responseMessage: "Performance fetched", content: [performance[performance.length - 1], attributes, expertiseAttributes, nextSeasonCarAttributes] });

    const carPerformance = getPerformanceAllCars(yearData[2]);
    const carAttributes = getAttributesAllCars(yearData[2]);
    const carExpertiseAttributes = getAttributesAllCarsExpertise(yearData[2], getGlobals().yearIteration);
    const carNextSeasonAttributes = getAttributesAllCarsNextSeasonCar(yearData[2], getGlobals().yearIteration);
    postMessage({ responseMessage: "Cars fetched", content: [carPerformance, carAttributes, carExpertiseAttributes, carNextSeasonAttributes] });

    postMessage({ responseMessage: "Setup fetched", content: fetchCurrentWeekendSetup() });
    const mod2025Data = fetch2025ModData();
    postMessage({ responseMessage: "Mod data fetched", content: mod2025Data });

    const mod25Compatibility = check2025ModCompatibility(yearData[0]);
    postMessage({ responseMessage: "Mod compatibility", content: mod25Compatibility });

    const wasError2025 = fixes_mod();
    if (wasError2025) {
      postMessage({ responseMessage: "Mod fixes", content: "", noti_msg: "An error in the 2025 DLC has been automatically fixed", unlocksDownload: true, autoChange: true });
    }

    fetchSeasonResults(year, true, true, 1);

    postMessage({ responseMessage: "Save selected finished" });
  },
  recordsExportOptions: (data, postMessage) => {
    const years = fetchSeasonYearsForRecordsExport();
    postMessage({ responseMessage: "Records export options fetched", content: years });
  },
  exportRecordsSeasons: (data, postMessage) => {
    const archive = exportSeasonsRecordsArchive(data.seasons || []);
    postMessage({ responseMessage: "Records seasons exported", content: archive });
  },
  importRecordsSeasons: (data, postMessage) => {
    const { importedSeasons, skippedSeasons } = importSeasonsRecordsArchive(data.archive || {});
    const skippedText = skippedSeasons ? `, skipped ${skippedSeasons} already in this save` : "";
    postMessage({
      responseMessage: "Records seasons imported",
      content: importedSeasons,
      noti_msg: `Imported ${importedSeasons} season(s) to custom records${skippedText}`,
      isEditCommand: true,
      unlocksDownload: true
    });
  },
  configuredH2H: (data, postMessage) => {
    // The page sends h2h: -1 (a number) when fewer than two are ticked for the head-to-head;
    // then only the graph lines are fetched.
    if (Array.isArray(data.h2h) && data.h2h.length === 2) {
      let h2hRes;
      if (data.mode === "driver") {
        h2hRes = fetchHead2Head(data.h2h[0], data.h2h[1], data.year, data.isCurrentYear);
      } else if (data.mode === "team") {
        h2hRes = fetchHead2HeadTeam(data.h2h[0], data.h2h[1], data.year, data.isCurrentYear);
      }

      if (h2hRes) {
        postMessage({ responseMessage: "H2H fetched", content: h2hRes, isEditCommand: true });
      }
    }

    const h2hDrivers = [];
    data.graph.forEach(driver => {
      let res;
      if (data.mode === "driver") {
        res = fetchOneDriverSeasonResults(driver, data.year, data.isCurrentYear);
      } else if (data.mode === "team") {
        res = fetchOneTeamSeasonResults(driver, data.year);
      }
      h2hDrivers.push(res);
    });

    // Consulta eventos y los envía al frontend
    const eventsDone = fetchEventsDoneFrom(data.year);
    const allEvents = fetchEventsFrom(data.year);
    h2hDrivers.push(eventsDone);
    h2hDrivers.unshift(allEvents);

    postMessage({ responseMessage: "H2HDriver fetched", content: h2hDrivers });
  },
  customEngines: (data, postMessage) => {
    const message = editEngineStats(data.enginesData, "custom engines");
    postMessage({
      responseMessage: "Custom engines updated",
      noti_msg: message,
      isEditCommand: true,
      unlocksDownload: true
    });
    const engines = fetchEngines();
    postMessage({ responseMessage: "Engines fetched", content: engines });

    const yearData = checkYearSave();
    const [performance, races] = getPerformanceAllTeamsSeason(yearData[2], { useHistoricalEnginePower: true });
    const engineUpgradeRaceIds = getEngineEditRaceIds();
    postMessage({ responseMessage: "Season performance fetched", content: [performance, races, engineUpgradeRaceIds] });

    const attributes = getAttributesAllTeams(yearData[2]);
    const expertiseAttributes = getAttributesAllTeamsExpertise(yearData[2], getGlobals().yearIteration);
    const nextSeasonCarAttributes = getAttributesAllTeamsNextSeasonCar(yearData[2], getGlobals().yearIteration);
    postMessage({ responseMessage: "Performance fetched", content: [performance[performance.length - 1], attributes, expertiseAttributes, nextSeasonCarAttributes] });
  },
  deleteCustomEngine: (data, postMessage) => {
    const res = deleteCustomEngineAndReassign(data?.engineId, data?.fallbackEngineId);
    if (!res.ok) {
      postMessage({ responseMessage: "Error", error: res.error || "Failed to delete custom engine" });
      return;
    }

    postMessage({
      responseMessage: "Custom engine deleted",
      noti_msg: "Custom engine deleted",
      isEditCommand: true,
      unlocksDownload: true
    });

    const engines = fetchEngines();
    postMessage({ responseMessage: "Engines fetched", content: engines });
  },
  yearSelectedH2H: (data, postMessage) => {
    const drivers = fetchDriversPerYear(data.year);

    postMessage({ responseMessage: "DriversH2H fetched", content: drivers });
  },
  teamRequest: (data, postMessage) => {
    const teamID = data.teamID;
    const teamData = fetchTeamData(teamID);
    postMessage({ responseMessage: "TeamData fetched", content: teamData });
  },
  performanceRequest: (data, postMessage) => {
    const globals = getGlobals();
    const designDict = getPartsFromTeam(data.teamID);
    const unitValues = getUnitValueFromParts(designDict);
    const allParts = getAllPartsFromTeam(data.teamID);
    const maxDesign = getMaxDesign();
    const expertise = getTeamExpertise(data.teamID, globals.yearIteration);
    const nextSeasonCar = getTeamNextSeasonCarExpertise(data.teamID, globals.yearIteration);

    const designResponse = { responseMessage: "Parts stats fetched", content: [unitValues, allParts, maxDesign, expertise, nextSeasonCar] };
    postMessage(designResponse);
  },
  engineConditionRequest: (data, postMessage) => {
    const engineConditions = getTeamPowerUnitConditionData(data.teamID);
    postMessage({ responseMessage: "Engine conditions fetched", content: engineConditions });
  },
  editEngineCondition: (data, postMessage) => {
    updateTeamPowerUnitCondition(data.items, checkGridTeam(data.teamID, checkYearSave()));
    postMessage({
      responseMessage: "Engine conditions updated",
      noti_msg: `Successfully edited ${getTeamName(data)}'s engine part condition`,
      isEditCommand: true,
      unlocksDownload: true
    });

    const engineConditions = getTeamPowerUnitConditionData(data.teamID);
    postMessage({ responseMessage: "Engine conditions fetched", content: engineConditions });
  },
  setAllPowerUnitCondition: (data, postMessage) => {
    checkNumber(data.condition, { label: "Condition", min: 0, max: 1 });
    setAllPowerUnitCondition(data.condition);
    postMessage({
      responseMessage: "Engine conditions updated",
      noti_msg: `Set every engine, ERS and gearbox to ${Math.round(data.condition * 100)}% condition`,
      isEditCommand: true,
      unlocksDownload: true
    });
  },
  editExpertise: (data, postMessage) => {
    const globals = getGlobals();
    const changes = keepChangedExpertise(data.expertise, getTeamExpertise(data.teamID, globals.yearIteration));
    editWithFreezeDevelopmentRefresh(() => updateTeamExpertise(data.teamID, changes, globals.yearIteration));
    postMessage({
      responseMessage: "Expertise updated",
      noti_msg: `Successfully edited ${getTeamName(data)}'s expertise`,
      isEditCommand: true,
      unlocksDownload: true
    });
    const expertise = getTeamExpertise(data.teamID, globals.yearIteration);
    postMessage({ responseMessage: "Team expertise fetched", content: expertise });
  },
  editNextSeasonExpertise: (data, postMessage) => {
    const globals = getGlobals();
    const changes = keepChangedExpertise(data.expertise, getTeamNextSeasonCarExpertise(data.teamID, globals.yearIteration));
    editWithFreezeDevelopmentRefresh(() => updateTeamNextSeasonExpertise(data.teamID, changes, globals.yearIteration));
    postMessage({
      responseMessage: "Next season expertise updated",
      noti_msg: `Successfully edited ${getTeamName(data)}'s ${Number(fetchYear()) + 1} car`,
      isEditCommand: true,
      unlocksDownload: true
    });

    const nextSeasonCar = getTeamNextSeasonCarExpertise(data.teamID, globals.yearIteration);
    postMessage({ responseMessage: "Team next season expertise fetched", content: nextSeasonCar });

    const yearData = checkYearSave();
    const attributes = getAttributesAllTeams(yearData[2]);
    const expertiseAttributes = getAttributesAllTeamsExpertise(yearData[2], globals.yearIteration);
    const nextSeasonCarAttributes = getAttributesAllTeamsNextSeasonCar(yearData[2], globals.yearIteration);
    postMessage({ responseMessage: "Performance fetched", content: [null, attributes, expertiseAttributes, nextSeasonCarAttributes] });

    const carPerformance = getPerformanceAllCars(yearData[2]);
    const carAttributes = getAttributesAllCars(yearData[2]);
    const carExpertiseAttributes = getAttributesAllCarsExpertise(yearData[2], globals.yearIteration);
    const carNextSeasonAttributes = getAttributesAllCarsNextSeasonCar(yearData[2], globals.yearIteration);
    postMessage({ responseMessage: "Cars fetched", content: [carPerformance, carAttributes, carExpertiseAttributes, carNextSeasonAttributes] });
  },
  driverRequest: (data, postMessage) => {
    const contract = fetchDriverContracts(data.driverID);
    postMessage({ responseMessage: "Contract fetched", content: contract });
  },
  partRequest: (data, postMessage) => {
    const partValues = getUnitValueFromOnePart(data.designID);
    postMessage({ responseMessage: "Part values fetched", content: partValues });
  },
  setupRequest: (data, postMessage) => {
    postMessage({ responseMessage: "Setup fetched", content: fetchCurrentWeekendSetup() });
  },
  optimiseSetup: (data, postMessage) => {
    const result = optimiseCurrentWeekendSetup();
    postMessage({
      responseMessage: "Setup fetched",
      content: result.setup,
      noti_msg: result.ok ? `Optimised setup for ${result.updated} car${result.updated === 1 ? "" : "s"}` : undefined,
      unlocksDownload: result.ok ? true : undefined,
      isEditCommand: result.ok
    });
  },
  editTeam: (data, postMessage) => {
    checkGridTeam(data.teamID, checkYearSave());
    const notes = editTeam(data);
    postMessage({
      responseMessage: "Team updated",
      noti_msg: notes.length
        ? `Edited ${getTeamName(data)}'s details, but ${notes.join("; ")}`
        : `Successfully edited ${getTeamName(data)}'s details`,
      ...(notes.length && { noti_type: "error" }),
      isEditCommand: true,
      unlocksDownload: true
    });
  },
  editStats: (data, postMessage) => {
    const globals = getGlobals();
    const before = staffSnapshot(data.driverID);
    editRetirement(data.driverID, data.isRetired);
    if (data.typeStaff === "0") {
      editSuperlicense(data.driverID, data.superLicense);
      if (globals.yearIteration === "24") {
        editMarketability(data.driverID, data.marketability);
      }
    }
    editStats(data.driverID, data.typeStaff, data.statsArray, data.retirement, data.driverNum, data.wants1);
    if (data.mentality !== "-1" && globals.yearIteration == "24") {

      editMentality(data.driverID, data.mentality);
    }
    editAge(data.driverID, data.age);
    if (data.newName !== "-1") {
      editName(data.driverID, data.newName);
    }
    if (data.newCode !== "-1") {
      editCode(data.driverID, data.newCode);
    }
    if (String(data.isGeneratedStaff) === "1") {
      editGeneratedStaffBasicData(data.driverID, data.countryId, data.nationality, data.faceType, data.faceIndex, data.ageType);
    }

    const changed = staffSnapshot(data.driverID) !== before;
    const statsBack = statsPutBack(data.driverID, data.typeStaff, data.statsArray);
    const mentalityBack = globals.yearIteration == "24" && mentalityPutBack(data.driverID, data.mentality);
    postStatsResult(postMessage, "Stats updated", changed, statsBack.length > 0 || mentalityBack,
      describeStatsEdit(data.driver, { changed, statsBack, mentalityBack }));
  },
  setMainAttributes: (data, postMessage) => {
    const { changed, putBack } = setMainStatsForStaff(data.driverID, data.typeStaff, data.value);
    postStatsResult(postMessage, "Main attributes updated", changed > 0, putBack.length > 0,
      changed > 0 && !putBack.length
        ? `Updated ${changed} main attribute${changed === 1 ? "" : "s"} for ${data.driver}`
        : describeStatsEdit(data.driver, { changed: changed > 0, statsBack: putBack }));
  },
  fetchRandomStaffDraft: (data, postMessage) => {
    const yearData = checkYearSave();
    const draft = fetchRandomStaffDraft(data.typeStaff, yearData[0]);

    postMessage({
      responseMessage: "Random staff draft fetched",
      content: draft
    });
  },
  fetchRandomDraftForename: (data, postMessage) => {
    const res = fetchRandomDraftForename(data.gender, data.staffNameLocale);
    postMessage({
      responseMessage: "Random draft forename fetched",
      content: {
        ...res,
        draftId: data.draftId,
        gender: data.gender
      }
    });
  },
  fetchRandomStaffAttributes: (data, postMessage) => {
    const attributes = fetchRandomStaffAttributes(
      data.typeStaff,
      data.name,
      data.driverCode,
      data.driverNumber,
      data.wants1,
      data.superlicense
    );
    postMessage({
      responseMessage: "Random staff attributes fetched",
      content: {
        ...attributes,
        draftId: data.draftId
      }
    });
  },
  fetchCountryLocaleForCode: (data, postMessage) => {
    const res = fetchCountryLocaleWithFace(data.code, data.gender, data.typeStaff);
    postMessage({
      responseMessage: "Draft country locale fetched",
      content: {
        ...res,
        draftId: data.draftId,
        profileId: data.profileId
      }
    });
  },
  createDraftStaff: (data, postMessage) => {
    // A second save of the same draft (e.g. double click before the list refreshes) must not insert it again
    if (createdDraftStaffIds.has(data.draftId)) return;
    if (queryDB(`SELECT 1 FROM main.sqlite_master WHERE name = 'Staff_CommonData'`, [], 'singleValue')) {
      // F1 Manager 2022 stores staff in a different layout: creating people there isn't supported yet
      postMessage({ responseMessage: "ERROR", content: ["ERROR", "Creating new drivers or staff isn't supported for F1 Manager 2022 saves"] });
      return;
    }
    const res = createDraftStaff(data);
    createdDraftStaffIds.set(data.draftId, res.staffId);
    const isDriver = data.typeStaff === "0";
    const yearData = checkYearSave();

    postMessage({
      responseMessage: "Draft basic data created",
      content: res,
      noti_msg: `Created ${isDriver ? "driver" : "staff"}: ${data.firstName} ${data.lastName}`.trim(),
      unlocksDownload: true
    });

    const drivers = fetchDrivers(yearData[0]);
    postMessage({ responseMessage: "Drivers fetched", content: drivers });
    const staff = fetchStaff(yearData[0]);
    postMessage({ responseMessage: "Staff fetched", content: staff });
  },
  getStaffFaceGallery: (data, postMessage) => {
    const faces = buildFaceGalleryEntries(data.gender, data.faceType, data.ageType);

    postMessage({
      responseMessage: "Staff face gallery fetched",
      content: { faces }
    });
  },
  devSetAllDriversStats85: (data, postMessage) => {
    const putBack = setAllDriversStatsTo85();

    postMessage({
      responseMessage: "Dev: driver stats updated",
      noti_msg: putBack
        ? `Driver stats set to 85, but ${describeFreeze("Staff_PerformanceStats")} put back ${putBack}`
        : "All drivers stats set to 85",
      isEditCommand: true,
      unlocksDownload: true
    });

    const yearData = checkYearSave();

    const drivers = fetchDrivers(yearData[0]);
    postMessage({ responseMessage: "Drivers fetched", content: drivers });

    const staff = fetchStaff(yearData[0]);
    postMessage({ responseMessage: "Staff fetched", content: staff });
  },
  devSetMinPowerUnitCondition75: (data, postMessage) => {
    const repairedItems = setMinPowerUnitCondition(0.75);

    postMessage({
      responseMessage: "Dev: power unit condition updated",
      noti_msg: repairedItems > 0
        ? `Raised ${repairedItems} engine, ERS and gearbox item(s) to 75% condition`
        : "All engine, ERS and gearbox items were already at 75% condition or higher",
      isEditCommand: true,
      unlocksDownload: true
    });
  },
  devDownloadDatabase: (data, postMessage) => {
    const db = getDatabase();
    const metadata = getMetadata();

    if (!db || !metadata) {
      throw new Error("No database loaded");
    }

    postMessage({
      responseMessage: "Dev database downloaded",
      content: {
        filename: metadata.filename + ".db",
        fileData: db.export()
      }
    });
  },
  editPerformance: (data, postMessage) => {
    let globals = getGlobals();

    const yearData = checkYearSave();
    const parts = keepChangedPartStats(data.parts, data.teamID);

    editWithFreezeDevelopmentRefresh(() => {
      repairCarLoadoutItemAssociations(globals.isCreateATeam);
      overwritePerformanceTeam(data.teamID, parts, globals.isCreateATeam, globals.yearIteration, data.loadouts);
      updateItemsForDesignDict(data.n_parts_designs, data.teamID)
      fitLoadoutsDict(data.loadouts, data.teamID)
      repairCarLoadoutItemAssociations(globals.isCreateATeam);
    });

    const [performance, races] = getPerformanceAllTeamsSeason(yearData[2], { useHistoricalEnginePower: true });
    const engineUpgradeRaceIds = getEngineEditRaceIds();
    const performanceResponse = { responseMessage: "Season performance fetched", content: [performance, races, engineUpgradeRaceIds], noti_msg: `Successfully edited ${getTeamName(data)}'s car performance` };
    postMessage(performanceResponse);

    const attibutes = getAttributesAllTeams(yearData[2]);
    const expertiseAttributes = getAttributesAllTeamsExpertise(yearData[2], globals.yearIteration);
    const nextSeasonCarAttributes = getAttributesAllTeamsNextSeasonCar(yearData[2], globals.yearIteration);
    const attributesResponse = { responseMessage: "Performance fetched", content: [performance[performance.length - 1], attibutes, expertiseAttributes, nextSeasonCarAttributes] };
    postMessage(attributesResponse);

    const carPerformance = getPerformanceAllCars(yearData[2]);
    const carAttributes = getAttributesAllCars(yearData[2]);
    const carExpertiseAttributes = getAttributesAllCarsExpertise(yearData[2], globals.yearIteration);
    const carNextSeasonAttributes = getAttributesAllCarsNextSeasonCar(yearData[2], globals.yearIteration);
    const carPerformanceResponse = {
      responseMessage: "Cars fetched",
      content: [carPerformance, carAttributes, carExpertiseAttributes, carNextSeasonAttributes],
      isEditCommand: true,
      unlocksDownload: true
    };
    postMessage(carPerformanceResponse);
  },
  setTeamOverallPerformance: (data, postMessage) => {
    const globals = getGlobals();
    const yearData = checkYearSave();
    const teamID = checkGridTeam(data.teamID, yearData);
    const overall = checkNumber(data.overall, { label: "Aero score", min: 0, max: 100 });
    const result = editWithFreezeDevelopmentRefresh(() => setOverallPerformanceTeam(teamID, overall, globals.isCreateATeam, globals.yearIteration));
    const requestedOverall = overall.toFixed(2);
    const projectedOverall = Number(result.projectedOverall).toFixed(2);

    postPerformanceRefresh(postMessage, yearData, data.teamID, {
      noti_msg: `Set ${teamReplaceDict[data.teamName] || data.teamName}'s aero score to ${requestedOverall}% (${projectedOverall}% applied)`,
      isEditCommand: true,
      unlocksDownload: true
    }, yearData[2]);
  },
  setAllFittedPartsCount: (data, postMessage) => {
    const yearData = checkYearSave();
    const customTeam = hasCustomTeam(yearData);
    const result = setFittedPartsCountAllTeams(data.count, customTeam);
    const count = Number(result.requestedCount);
    const minimumNote = result.minimumAdjustedDesigns > 0
      ? ` (${result.minimumAdjustedDesigns} fitted designs kept above ${count} to avoid breaking fitted cars)`
      : "";

    postPerformanceRefresh(postMessage, yearData, data.selectedTeamID, {
      noti_msg: `Set fitted part counts to ${count} across ${result.updatedDesigns} designs${minimumNote}`,
      isEditCommand: true,
      unlocksDownload: true
    }, customTeam);
  },
  fitLatestPartsAllTeams: (data, postMessage) => {
    const yearData = checkYearSave();
    const customTeam = hasCustomTeam(yearData);
    const result = fitLatestPartsAllTeamsForGrid(customTeam);
    postPerformanceRefresh(postMessage, yearData, data.selectedTeamID, {
      noti_msg: `Fitted latest completed parts across the grid (${result.updatedLoadouts} loadouts updated)`,
      isEditCommand: true,
      unlocksDownload: true
    }, customTeam);
  },
  editFreezeDevelopment: (data, postMessage) => {
    editFreezeDevelopment(data.state);
    postMessage({
      responseMessage: "Car development freeze updated",
      noti_msg: parseInt(data.state) === 1 ? "AI car development frozen" : "AI car development active",
      isEditCommand: true,
      unlocksDownload: true
    });
  },
  editTargetOverall: (data, postMessage) => {
    let globals = getGlobals();
    const yearData = checkYearSave();
    const [target] = checkOverallTargets([data], yearData);
    const mode = checkOverallMode(data.mode);
    const result = editWithFreezeDevelopmentRefresh(() => adjustTeamOverallToTarget(
      target.teamID,
      target.targetOverall,
      mode,
      globals.isCreateATeam,
      globals.yearIteration
    ));

    const [performance, races] = getPerformanceAllTeamsSeason(yearData[2], { useHistoricalEnginePower: true });
    const engineUpgradeRaceIds = getEngineEditRaceIds();
    postMessage({ responseMessage: "Season performance fetched", content: [performance, races, engineUpgradeRaceIds] });

    const attributes = getAttributesAllTeams(yearData[2]);
    const expertiseAttributes = getAttributesAllTeamsExpertise(yearData[2], globals.yearIteration);
    const nextSeasonCarAttributes = getAttributesAllTeamsNextSeasonCar(yearData[2], globals.yearIteration);
    postMessage({ responseMessage: "Performance fetched", content: [performance[performance.length - 1], attributes, expertiseAttributes, nextSeasonCarAttributes] });

    const carPerformance = getPerformanceAllCars(yearData[2]);
    const carAttributes = getAttributesAllCars(yearData[2]);
    const carExpertiseAttributes = getAttributesAllCarsExpertise(yearData[2], globals.yearIteration);
    const carNextSeasonAttributes = getAttributesAllCarsNextSeasonCar(yearData[2], globals.yearIteration);
    postMessage({
      responseMessage: "Cars fetched",
      content: [carPerformance, carAttributes, carExpertiseAttributes, carNextSeasonAttributes],
      noti_msg: `Adjusted ${getTeamName(data)}'s ${OVERALL_MODES[mode]} to ${result.achieved.toFixed(2)}%`,
      isEditCommand: true,
      unlocksDownload: true
    });
  },
  editTargetOveralls: (data, postMessage) => {
    let globals = getGlobals();
    const yearData = checkYearSave();
    const mode = checkOverallMode(data.mode);
    const targets = checkOverallTargets(data.targets, yearData);
    const results = [];
    let referenceTeam = null;

    editWithFreezeDevelopmentRefresh(() => {
      if (data.copyFastestCar && mode === "performance" && targets.length) {
        const currentPerformance = getPerformanceAllTeams(null, null, globals.isCreateATeam);
        referenceTeam = targets.reduce((fastest, target) =>
          currentPerformance[target.teamID] > currentPerformance[fastest.teamID] ? target : fastest
        );

        adjustTeamOverallToTarget(
          referenceTeam.teamID,
          referenceTeam.targetOverall,
          mode,
          globals.isCreateATeam,
          globals.yearIteration
        );

        targets.forEach((target) => {
          if (target.teamID === referenceTeam.teamID) return;
          copyTeamPerformance(
            referenceTeam.teamID,
            target.teamID,
            globals.isCreateATeam,
            globals.yearIteration
          );
        });

        if (data.updateOlderParts) {
          targets.forEach((target) => syncSeasonDesignsToLatest(target.teamID));
        }
      }
      else {
        targets.forEach((target) => {
          results.push(adjustTeamOverallToTarget(
            target.teamID,
            target.targetOverall,
            mode,
            globals.isCreateATeam,
            globals.yearIteration
          ));
        });
      }
    });

    const [performance, races] = getPerformanceAllTeamsSeason(yearData[2], { useHistoricalEnginePower: true });
    const engineUpgradeRaceIds = getEngineEditRaceIds();
    postMessage({ responseMessage: "Season performance fetched", content: [performance, races, engineUpgradeRaceIds] });

    const attributes = getAttributesAllTeams(yearData[2]);
    const expertiseAttributes = getAttributesAllTeamsExpertise(yearData[2], globals.yearIteration);
    const nextSeasonCarAttributes = getAttributesAllTeamsNextSeasonCar(yearData[2], globals.yearIteration);
    const currentPerformance = referenceTeam
      ? getPerformanceAllTeams(null, null, globals.isCreateATeam)
      : performance[performance.length - 1];
    postMessage({ responseMessage: "Performance fetched", content: [currentPerformance, attributes, expertiseAttributes, nextSeasonCarAttributes] });

    const carPerformance = getPerformanceAllCars(yearData[2]);
    const carAttributes = getAttributesAllCars(yearData[2]);
    const carExpertiseAttributes = getAttributesAllCarsExpertise(yearData[2], globals.yearIteration);
    const carNextSeasonAttributes = getAttributesAllCarsNextSeasonCar(yearData[2], globals.yearIteration);
    postMessage({
      responseMessage: "Cars fetched",
      content: [carPerformance, carAttributes, carExpertiseAttributes, carNextSeasonAttributes],
      noti_msg: referenceTeam
        ? `Matched ${targets.length} cars to ${referenceTeam.teamName}'s adjusted performance`
        : describeOverallTargets(targets, results, mode),
      isEditCommand: true,
      unlocksDownload: true
    });
  },
  editEngine: (data, postMessage) => {
    const globals = getGlobals();
    const engines = Object.fromEntries(Object.entries(data.engines || {}).map(([engineId, stats]) => [engineId, { stats }]));
    const message = editEngineStats(engines, "manufacturers' engines");
    postMessage({
      responseMessage: "Engines updated",
      noti_msg: message,
      isEditCommand: true,
      unlocksDownload: true
    });

    const yearData = checkYearSave();
    const [performance, races] = getPerformanceAllTeamsSeason(yearData[2], { useHistoricalEnginePower: true });
    const engineUpgradeRaceIds = getEngineEditRaceIds();
    postMessage({ responseMessage: "Season performance fetched", content: [performance, races, engineUpgradeRaceIds] });

    const attributes = getAttributesAllTeams(yearData[2]);
    const expertiseAttributes = getAttributesAllTeamsExpertise(yearData[2], globals.yearIteration);
    const nextSeasonCarAttributes = getAttributesAllTeamsNextSeasonCar(yearData[2], globals.yearIteration);
    const currentPerformance = getPerformanceAllTeams(null, null, globals.isCreateATeam);
    postMessage({ responseMessage: "Performance fetched", content: [currentPerformance, attributes, expertiseAttributes, nextSeasonCarAttributes] });
  },
  editContract: (data, postMessage) => {
    const year = getGlobals().yearIteration;

    editContract(data.driverID, data.salary, data.year,
      data.signBonus, data.raceBonus, data.raceBonusPos);

    futureContract(data.futureTeam, data.driverID, data.futureSalary, data.futureYear,
      data.futureSignBonus, data.futureRaceBonus, data.futureRaceBonusPos, data.futurePosition, year);

    postMessage({
      responseMessage: "Contract updated",
      noti_msg: `Successfully edited ${data.driver}'s contract`,
      isEditCommand: true,
      unlocksDownload: true
    });
  },
  bulkContractEndSeason: (data, postMessage) => {
    const mode = data.mode === "staff" ? "staff" : "drivers";
    const { count, skipped } = bulkUpdateCurrentGridContractEndSeason(data.year, mode);
    const label = mode === "staff" ? "staff" : "drivers";
    const skippedText = skipped ? `; left ${skipped} with a signed future contract unchanged` : "";

    postMessage({
      responseMessage: "Bulk contracts updated",
      noti_msg: `Updated ${count} current-grid ${label} contracts to end in ${data.year}${skippedText}`,
      isEditCommand: true,
      unlocksDownload: true
    });

    const yearData = checkYearSave();
    const drivers = fetchDrivers(yearData[0]);
    postMessage({ responseMessage: "Drivers fetched", content: drivers });

    const staff = fetchStaff(yearData[0]);
    postMessage({ responseMessage: "Staff fetched", content: staff });
  },
  editCalendar: (data, postMessage) => {
    const year = getGlobals().yearIteration;
    const message = editCalendar(year, data.racesData);
    postMessage({
      responseMessage: "Calendar updated",
      noti_msg: message,
      isEditCommand: true,
      unlocksDownload: true
    });
    postMessage({ responseMessage: "Calendar fetched", content: fetchCalendar() });
  },
  editRegulations: (data, postMessage) => {
    updateRegulations(data);
    const regulations = fetchRegulationsData();
    postMessage({
      responseMessage: "Regulations fetched",
      content: regulations,
      noti_msg: "Successfully updated regulations",
      isEditCommand: true,
      unlocksDownload: true
    });
  },
  regulationsRefresh: (data, postMessage) => {
    const regulations = fetchRegulationsData();
    postMessage({ responseMessage: "Regulations fetched", content: regulations });
  },
  configUpdate: (data, postMessage) => {
    updateCustomConfig(data);
    postMessage({
      responseMessage: "Config updated",
      noti_msg: "Successfully updated the configuration",
      unlocksDownload: true
    });
  },
  // Logos older versions kept in the browser, moved into the save the first time it is opened
  moveTeamLogosToSave: (data, postMessage) => {
    updateTeamLogos(data.logos);
    postMessage({ responseMessage: "Team logos moved", unlocksDownload: true, autoChange: true });
  },
  fireDriver: (data, postMessage) => {
    fireDriver(data.driverID, data.teamID);
    postMessage({
      responseMessage: "Driver fired",
      noti_msg: `Successfully fired ${data.driver} from ${data.team}`,
      isEditCommand: true,
      unlocksDownload: true
    });
  },
  hireDriver: (data, postMessage) => {
    hireDriver("hire", data.driverID, data.teamID, data.position, data.salary, data.signBonus, data.raceBonus, data.raceBonusPos, data.year, getGlobals().yearIteration);
    postMessage({
      responseMessage: "Driver hired",
      noti_msg: `Successfully hired ${data.driver} to ${data.team}`,
      isEditCommand: true,
      unlocksDownload: true
    });
  },
  juniorGridRequest(data, postMessage) {
    postMessage({ responseMessage: "Junior grid fetched", content: fetchJuniorGrid(data.formula) });
  },
  juniorSeatAssign(data, postMessage) {
    const result = assignJuniorSeat(data.driverID, data.teamID, data.posInTeam, getGlobals().yearIteration);
    if (!result.ok) {
      postMessage({ responseMessage: "ERROR", content: ["ERROR", result.error] });
      postMessage({ responseMessage: "Junior grid fetched", content: fetchJuniorGrid(data.formula) });
      return;
    }
    postMessage({
      responseMessage: "Junior driver transferred",
      noti_msg: result.swappedWith
        ? `Successfully swapped ${data.driver} and ${data.otherDriver || "the other driver"}`
        : `Successfully transferred ${data.driver} to ${data.team}`,
      isEditCommand: true,
      unlocksDownload: true
    });
    postJuniorGridAndDrivers(data.formula, postMessage);
  },
  juniorSeatRelease(data, postMessage) {
    // Every F2/F3 car must keep a driver, so a seat is only given up by replacing its driver.
    postMessage({ responseMessage: "ERROR", content: ["ERROR", "A seat can't be left empty: drag a driver from the list onto the seat to replace them"] });
    postMessage({ responseMessage: "Junior grid fetched", content: fetchJuniorGrid(data.formula) });
  },
  autoContract: (data, postMessage) => {
    hireDriver("auto", data.driverID, data.teamID, data.position, getGlobals().yearIteration);
    postMessage({
      responseMessage: "Driver hired",
      noti_msg: `Successfully hired ${data.driver} to ${data.team}`,
      isEditCommand: true,
      unlocksDownload: true
    });
  },
  swapDrivers: (data, postMessage) => {
    swapDrivers(data.driver1ID, data.driver2ID);
    postMessage({
      responseMessage: "Drivers swapped",
      noti_msg: `Successfully swapped ${data.driver1} and ${data.driver2}`,
      isEditCommand: true,
      unlocksDownload: true
    });
  },
  timeTravel: (data, postMessage) => {
    editWithFreezeDevelopmentRefresh(() => timeTravelWithData(data.dayNumber));
    cleanupBrokenInboxAfterEdit(postMessage);
    postMessage({
      responseMessage: "Time travel",
      isEditCommand: true,
      unlocksDownload: true
    });
  },
  changeLineUps: (data, postMessage) => {
    changeDriverLineUps();
    manageAffiliates();
    manageFeederSeries();
    changeDriverEngineerPairs();
    cleanupBrokenInboxAfterEdit(postMessage);
    postMessage({
      responseMessage: "Line ups changed",
      isEditCommand: true,
      unlocksDownload: true
    });

    const yearData = checkYearSave();



    const drivers = fetchDrivers(yearData[0]);
    postMessage({ responseMessage: "Drivers fetched", content: drivers });

    const staff = fetchStaff(yearData[0]);
    postMessage({ responseMessage: "Staff fetched", content: staff });
  },
  driversRefresh: (data, postMessage) => {
    const yearData = checkYearSave();

    const drivers = fetchDrivers(yearData[0]);
    postMessage({ responseMessage: "Drivers fetched", content: drivers });
  },
  calendarRefresh: (data, postMessage) => {
    const calendar = fetchCalendar();
    postMessage({ responseMessage: "Calendar fetched", content: calendar });
  },
  previousSeasonCalendarRequest: (data, postMessage) => {
    const calendar = fetchPreviousSeasonCalendar();
    postMessage({
      command: "previousSeasonCalendarRequest",
      responseMessage: "Previous season calendar fetched",
      content: calendar
    });
  },
  changeStats: (data, postMessage) => {
    changeStats();
    cleanupBrokenInboxAfterEdit(postMessage);
    postMessage({
      responseMessage: "Stats changed",
      isEditCommand: true,
      unlocksDownload: true
    });

    const yearData = checkYearSave();

    const drivers = fetchDrivers(yearData[0]);
    postMessage({ responseMessage: "Drivers fetched", content: drivers });

    const staff = fetchStaff(yearData[0]);
    postMessage({ responseMessage: "Staff fetched", content: staff });
  },
  changeCfd: (data, postMessage) => {
    change2024Standings("2025");
    cleanupBrokenInboxAfterEdit(postMessage);
    postMessage({
      responseMessage: "CFD times changed",
      isEditCommand: true,
      unlocksDownload: true
    });
  },
  changeRegulations: (data, postMessage) => {
    removeFastestLap();
    cleanupBrokenInboxAfterEdit(postMessage);
    postMessage({
      responseMessage: "Regulations changed",
      isEditCommand: true,
      unlocksDownload: true
    });
  },
  changeCalendar: (data, postMessage) => {
    changeRaces(data.type);
    cleanupBrokenInboxAfterEdit(postMessage);
    postMessage({
      responseMessage: "Calendar changed",
      isEditCommand: true,
      unlocksDownload: true
    });

    const calendar = fetchCalendar();
    postMessage({ responseMessage: "Calendar fetched", content: calendar });
  },
  extraDrivers: (data, postMessage) => {
    insertStaff2025();
    cleanupBrokenInboxAfterEdit(postMessage);
    postMessage({
      responseMessage: "Extra drivers added",
      isEditCommand: true,
      unlocksDownload: true
    });

    const yearData = checkYearSave();

    const drivers = fetchDrivers(yearData[0]);
    postMessage({ responseMessage: "Drivers fetched", content: drivers });

    const staff = fetchStaff(yearData[0]);
    postMessage({ responseMessage: "Staff fetched", content: staff });
  },
  changePerformance: (data, postMessage) => {
    editWithFreezeDevelopmentRefresh(() => updatePerofmrnace2025());
    cleanupBrokenInboxAfterEdit(postMessage);
    postMessage({
      responseMessage: "Performance changed",
      isEditCommand: true,
      unlocksDownload: true
    });

    const yearData = checkYearSave();

    const [performance, races] = getPerformanceAllTeamsSeason(yearData[2], { useHistoricalEnginePower: true });
    const engineUpgradeRaceIds = getEngineEditRaceIds();
    const performanceResponse = { responseMessage: "Season performance fetched", content: [performance, races, engineUpgradeRaceIds] };
    postMessage(performanceResponse);

    const attibutes = getAttributesAllTeams(yearData[2]);
    const expertiseAttributes = getAttributesAllTeamsExpertise(yearData[2], getGlobals().yearIteration);
    const nextSeasonCarAttributes = getAttributesAllTeamsNextSeasonCar(yearData[2], getGlobals().yearIteration);
    const attributesResponse = { responseMessage: "Performance fetched", content: [performance[performance.length - 1], attibutes, expertiseAttributes, nextSeasonCarAttributes] };
    postMessage(attributesResponse);

    const carPerformance = getPerformanceAllCars(yearData[2]);
    const carAttributes = getAttributesAllCars(yearData[2]);
    const carExpertiseAttributes = getAttributesAllCarsExpertise(yearData[2], getGlobals().yearIteration);
    const carNextSeasonAttributes = getAttributesAllCarsNextSeasonCar(yearData[2], getGlobals().yearIteration);
    const carPerformanceResponse = {
      responseMessage: "Cars fetched",
      content: [carPerformance, carAttributes, carExpertiseAttributes, carNextSeasonAttributes],
      isEditCommand: true,
      unlocksDownload: true
    };

    postMessage(carPerformanceResponse);
  },
  performanceRefresh: (data, postMessage) => {
    const yearData = checkYearSave();

    const [performance, races] = getPerformanceAllTeamsSeason(yearData[2], { useHistoricalEnginePower: true });
    const engineUpgradeRaceIds = getEngineEditRaceIds();
    const performanceResponse = { responseMessage: "Season performance fetched", content: [performance, races, engineUpgradeRaceIds] };
    postMessage(performanceResponse);

    const attibutes = getAttributesAllTeams(yearData[2]);
    const expertiseAttributes = getAttributesAllTeamsExpertise(yearData[2], getGlobals().yearIteration);
    const nextSeasonCarAttributes = getAttributesAllTeamsNextSeasonCar(yearData[2], getGlobals().yearIteration);
    const attributesResponse = { responseMessage: "Performance fetched", content: [performance[performance.length - 1], attibutes, expertiseAttributes, nextSeasonCarAttributes] };
    postMessage(attributesResponse);

    const carPerformance = getPerformanceAllCars(yearData[2]);
    const carAttributes = getAttributesAllCars(yearData[2]);
    const carExpertiseAttributes = getAttributesAllCarsExpertise(yearData[2], getGlobals().yearIteration);
    const carNextSeasonAttributes = getAttributesAllCarsNextSeasonCar(yearData[2], getGlobals().yearIteration);
    const carPerformanceResponse = {
      responseMessage: "Cars fetched",
      content: [carPerformance, carAttributes, carExpertiseAttributes, carNextSeasonAttributes],
      isEditCommand: true,
      unlocksDownload: true
    };

    postMessage(carPerformanceResponse);
  },
  lineupsRequest: (data, postMessage) => {
    const lineups = getCurrentAndNextSeasonGridLineups();
    const season = Number(lineups?.season) || 0;
    const previousSeason = season > 0 ? (season - 1) : 0;
    const previousSeasonStandings = previousSeason > 0
      ? fetchTeamsStandings(previousSeason, 1)
      : [];
    postMessage({
      responseMessage: "Lineups fetched",
      content: {
        ...lineups,
        previousSeason,
        previousSeasonStandings
      }
    });
  },
  updateCombinedDict: (data, postMessage) => {
    const teamId = data.teamID;
    const newName = data.newName;

    combined_dict[teamId] = newName;
    postMessage({ responseMessage: "Combined dict updated", content: combined_dict });
  },
  raceDetailsRequest: (data, postMessage) => {
    const raceId = data.raceid;
    const results = getOneRaceDetails(raceId);

    postMessage({ responseMessage: "Race details fetched", content: results });
  },
  qualiDetailsRequest: (data, postMessage) => {
    const qualiId = data.raceid;
    const results = getOneQualiDetails(qualiId);

    postMessage({ responseMessage: "Quali details fetched", content: results });
  },
  transferRumorRequest: (data, postMessage) => {
    const drivers = data.drivers;
    const date = data.date || null; // New date parameter

    const info = getTransferDetails(drivers, date)

    postMessage({ responseMessage: "Transfer details fetched", content: info });
  },
  teamComparisonRequest: (data, postMessage) => {
    const teamId = data.team;
    const season = data.season;
    const date = data.date;

    const results = getTeamComparisonDetails(teamId, season, date);
    postMessage({ responseMessage: "Team comparison details fetched", content: results });
  },
  fullChampionshipDetailsRequest: (data, postMessage) => {
    const season = data.season;
    const junior = data.junior || false;

    const results = getFullChampionSeasonDetails(season);
    postMessage({ responseMessage: "Full championship details fetched", content: results });
  },
  fullFeederSeriesDetailsRequest: (data, postMessage) => {
    const season = data.season;

    const results = getFullFeederSeriesDetails(season, true);
    postMessage({ responseMessage: "Full feeder series details fetched", content: results });
  },
  recordSelected: (data, postMessage) => {
    const type = data.type;
    const year = data.year;

    const record = getSelectedRecord(type, year);

    postMessage({ responseMessage: "Record fetched", content: record });
  },
  teamRecordRequest: (data, postMessage) => {
    const type = data.type;
    const year = data.year;
    const formula = data.formula ? Number(data.formula) : 1;

    const record = getSelectedTeamRecord(type, year, formula);
    postMessage({ responseMessage: "Team record fetched", content: { type, year, formula, record } });
  },
  seasonReviewSelected: (data, postMessage) => {
    const year = data.year;
    const formula = data.formula ? Number(data.formula) : 1;

    const globals = getGlobals();
    const isCurrentYear = data.isCurrentYear ?? (String(globals?.yearIteration) === String(year));
    const customPackage = fetchCustomSeasonResultsPackage(year, formula);

    const review = customPackage
      ? buildSeasonReviewFromCustomPackage(year, formula, customPackage)
      : fetchSeasonReviewData(year, formula, isCurrentYear);

    postMessage({ responseMessage: "Season review data fetched", content: review });
  },
  enginesRefresh: (data, postMessage) => {
    const engines = fetchEngines();
    postMessage({ responseMessage: "Engines fetched", noti_msg: "Engines updated successfully", content: engines });
  },
  eventsFromRequest: (data, postMessage) => {
    const year = data.year;
    const formula = data.formula ? Number(data.formula) : 1;
    const customPackage = fetchCustomSeasonResultsPackage(year, formula);
    const events = customPackage ? customPackage.events : fetchEventsFrom(year, formula);
    postMessage({ responseMessage: "Events fetched", content: { year, formula, events } });
  },
  sessionResultsRequest: (data, postMessage) => {
    const year = data.year;
    const gameYear = data.gameYear;
    const raceId = data.raceId;
    const sessionKey = data.sessionKey;

    const payload = buildCustomRaceSessionPayload(year, raceId, sessionKey)
      || fetchSessionResults(raceId, sessionKey, gameYear);
    postMessage({ responseMessage: "Session results fetched", content: { year, raceId, sessionKey, ...payload } });
  },
  editRaceResults: (data, postMessage) => {
    const raceId = data.raceId;
    const edits = data.edits;
    const sessionKey = data?.sessionKey;
    const isSprint = data?.isSprint;
    const res = editRaceResults(raceId, edits, { sessionKey, isSprint });
    if (res.ok) {
      // Work the standings and the editor's Driver of the Day picks out again from the new
      // results; a pick the user set by hand stays
      clearSeasonCaches();
      forgetComputedDriverOfTheDay(raceId);
    }
    if (res.ok && data?.dotdDriverId) {
      const dotd = setDriverOfTheDay(raceId, data.dotdDriverId);
      if (!dotd.ok) {
        // Undo the results too (the command's savepoint), so nothing is half-saved.
        throw new Error(dotd.error || "Could not set the Driver of the Day");
      }
    }
    postMessage({
      responseMessage: res.ok ? "Race results updated" : "Error",
      noti_msg: res.ok ? "Race results updated" : (res.error || "Failed to update race results"),
      unlocksDownload: true,
      isEditCommand: true
    });
  },
  setDriverOfTheDay: (data, postMessage) => {
    const res = setDriverOfTheDay(data.raceId, data.driverId);
    if (!res.ok) {
      throw new Error(res.error || "Could not set the Driver of the Day");
    }
    postMessage({
      responseMessage: "Driver of the Day updated",
      noti_msg: "Driver of the Day updated",
      unlocksDownload: true,
      isEditCommand: true
    });
  },
  pointsRegulationsRequest: (data, postMessage) => {
    const pointsInfo = fetchPointsRegulations();
    postMessage({ responseMessage: "Points regulations fetched", content: pointsInfo });
  }


};


// Commands that must not run inside the per-command savepoint: loading replaces the database,
// and sql.js closes and reopens the database when it exports.
const COMMANDS_WITHOUT_SAVEPOINT = new Set(["loadDB", "exportSave", "panicDownload", "devDownloadDatabase"]);

// Commands whose replies go to the page at once: they load, export or show a whole save.
const STREAMING_COMMANDS = new Set([...COMMANDS_WITHOUT_SAVEPOINT, "saveSelected"]);

function runInSavepoint(command, run) {
  const db = getDatabase();
  if (!db || COMMANDS_WITHOUT_SAVEPOINT.has(command)) return run();
  db.run("SAVEPOINT editor_command");
  return Promise.resolve()
    .then(run)
    .then((result) => {
      db.run("RELEASE editor_command");
      return result;
    }, (error) => {
      // Undo everything the command changed, so a failed edit never stays half-applied.
      try {
        db.run("ROLLBACK TO editor_command");
        db.run("RELEASE editor_command");
      } catch (rollbackError) {
        console.error(`[Worker] Could not roll back '${command}':`, rollbackError);
      }
      throw error;
    });
}

// One command at a time, so one command's savepoint never wraps another's statements.
let commandQueue = Promise.resolve();

self.addEventListener('message', (e) => {
  const { command, data } = e.data;
  commandQueue = commandQueue.then(async () => {
    if (workerCommands[command]) {
      try {
        // An edit's replies wait until all of it has worked, so a success is never reported for
        // an edit that is then undone
        const held = STREAMING_COMMANDS.has(command) ? null : [];
        const reply = (response) => held ? held.push(response) : postMessage({ command, ...response });
        await runInSavepoint(command, () => workerCommands[command](data, reply));
        held?.forEach((response) => postMessage({ command, ...response }));
      } catch (error) {
        console.error(`[Worker] Error executing command '${command}':`, error);
        postMessage({ command, responseMessage: "Error", error: error?.message || String(error) });
      }
    } else {
      console.error(`[Worker] Unknown command: '${command}'`);
      postMessage({ responseMessage: "Unknown command", command });
    }
  });
  return commandQueue;
});
