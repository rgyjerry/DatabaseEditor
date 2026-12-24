import { queryDB } from "../dbManager";
import { markCustomEnginesEdited } from "./dbUtils.js";
import { checkNumber, checkWhole, describeFreeze } from "./editChecks.js";

export function fetchTeamData(teamID){
    const levCon = queryDB(`
        SELECT BuildingID, DegradationValue
        FROM Buildings_HQ
        WHERE TeamID = ?
        ORDER BY BuildingID
      `, [teamID], 'allRows') || [];

      const data = levCon.map(row => [row[0], parseFloat(Number(row[1]).toFixed(2))]);
      if (teamID == "32") data.push(["160", 1]);
    
      const daySeason = queryDB(`
        SELECT Day, CurrentSeason
        FROM Player_State
      `, [], 'singleRow');
    
      const days = queryDB(`
        SELECT MIN(Day), MAX(Day)
        FROM Seasons_Deadlines
        WHERE SeasonID = ?
      `, [daySeason[1]], 'singleRow');
    
      const costCap = queryDB(`
        SELECT SUM(value) AS Value
        FROM Finance_Transactions
        WHERE Day >= ?
          AND Day < ?
          AND AffectsCostCap = 1
          AND TeamID = ?
      `, [days[0], days[1], teamID], 'allRows');
    
      const teamBalance = queryDB(`
        SELECT Balance
        FROM Finance_TeamBalance
        WHERE TeamID = ?
      `, [teamID], 'singleRow');
    
      const seasonObj = queryDB(`
        SELECT TargetPos
        FROM Board_SeasonObjectives
        WHERE TeamID = ?
          AND SeasonID = ?
      `, [teamID, daySeason[1]], 'singleRow');
    
      const maxTargetYear = queryDB(`
        SELECT MAX(TargetEndYear)
        FROM Board_Objectives
        WHERE TeamID = ?
      `, [teamID], 'singleRow');
    
      const longTermObj = queryDB(`
        SELECT Type, TargetEndYear
        FROM Board_Objectives
        WHERE TeamID = ?
          AND TargetEndYear = ?
      `, [teamID, maxTargetYear[0]], 'singleRow');
    
      const playerTeam = queryDB(`
        SELECT TeamID
        FROM Player
      `, [], 'singleRow');
    
      let confidence;
      if (playerTeam[0] == Number(teamID)) {
        confidence = queryDB(`
          SELECT Confidence
          FROM Board_Confidence
          WHERE Season = ?
        `, [daySeason[1]], 'singleRow') || [-1];
      } else {
        confidence = [-1];
      }
    
      const pitStats = queryDB(`
        SELECT StatID, Val
        FROM Staff_PitCrew_PerformanceStats
        WHERE TeamID = ?
      `, [teamID], 'allRows') || [];
    
      const pitDict = {};
      pitStats.forEach(stat => {
        pitDict[stat[0]] = parseFloat(Number(stat[1]).toFixed(2));
      });

      const engineId = queryDB(`SELECT engineId FROM Custom_Engine_Allocations WHERE teamId = ?`, [teamID], 'singleValue');
      const allEngines = queryDB(`SELECT * FROM Custom_Engine_Allocations`, [], 'allRows');
    
      data.push(seasonObj, longTermObj, teamBalance, costCap, confidence, daySeason[1], pitDict, engineId);
      return data;
}

// manageCostCap(teamID, amount); returns what's left of the amount when the save has no more
// spending to take it from
export function manageCostCap(teamID, amount) {
  let remaining = Number(amount);
  if (!Number.isSafeInteger(remaining)) {
    throw new Error("The cost cap change must be a whole number");
  }
  // Nothing changed: don't add an empty cost-cap transaction
  if (remaining === 0) return 0;

  if (remaining > 0) {
    while (remaining > 0) {
      // Obtenemos la transacción negativa más reciente
      const transaction = queryDB(`
        SELECT ROWID, Value, Reference
        FROM Finance_Transactions
        WHERE TeamID = ?
          AND AffectsCostCap = 1
          AND Value < 0
        ORDER BY Day DESC, ROWID DESC
        LIMIT 1
      `, [teamID], 'singleRow');

      if (!transaction) {
        break; 
      } else {
        const rowid = transaction[0];
        const value = transaction[1];
        // reference = transaction[2]; // no se usa directamente

        let amountToAdd;
        if ((value + remaining) <= 0) {
          amountToAdd = remaining;
        } else {
          amountToAdd = -value;
        }

        queryDB(`
          UPDATE Finance_Transactions
          SET Value = Value + ?
          WHERE ROWID = ?
        `, [amountToAdd, rowid], 'run');

        remaining -= amountToAdd;
      }
    }
  } 
  // Si remaining <= 0, insertamos una transacción que incremente el CostCap (o lo modifique negativamente)
  else {
    const daySeason = queryDB(`
      SELECT Day, CurrentSeason
      FROM Player_State
    `, [], 'singleRow');
    
    queryDB(`
      INSERT INTO Finance_Transactions
      VALUES (?, ?, ?, 9, -1, 1)
    `, [teamID, daySeason[0], remaining], 'run');
    return 0;
  }
  return remaining;
}

/** Refuses a Teams edit with a value the page itself wouldn't send, before anything is written. */
function checkTeamEdit(info) {
  checkWhole(info.seasonObj, { label: "Season objective", min: 1, max: 11 });
  checkWhole(info.longTermYear, { label: "Long-term objective year", min: 2000, max: 2100 });
  checkWhole(info.teamBudget, { label: "Budget", min: -1e12, max: 1e12 });
  checkWhole(info.costCapEdit, { label: "Cost cap change", min: -2e12, max: 2e12 });
  if (info.confidence !== "-1") checkWhole(info.confidence, { label: "Board confidence", min: 0, max: 100 });
  for (const [buildingID, condition] of info.facilities) {
    const type = queryDB(`SELECT Type FROM Buildings WHERE BuildingID = ?`, [buildingID], 'singleValue');
    if (type === null || type === undefined || String(type) !== String(buildingID).slice(0, -1)) throw new Error(`Facility ${buildingID} doesn't exist`);
    checkNumber(condition, { label: "Facility condition", min: 0, max: 1 });
  }
  for (const [statID, value] of Object.entries(info.pitCrew)) {
    checkNumber(value, { label: "Pit crew", min: 0, max: statID === "38" ? 1000 : 100 });
  }
}

/** What an edit of facilities and pit crew asked for that the save doesn't hold, in words. */
function teamEditPutBack(info) {
  const differs = (stored, typed) => stored !== null && stored !== undefined && Math.abs(Number(stored) - Number(typed)) > 0.005;
  const facilities = info.facilities.filter(([buildingID, condition]) => differs(queryDB(
    `SELECT DegradationValue FROM Buildings_HQ WHERE TeamID = ? AND BuildingID = ?`, [info.teamID, buildingID], 'singleValue'), condition));
  const pitCrew = Object.entries(info.pitCrew).filter(([statID, value]) => differs(queryDB(
    `SELECT Val FROM Staff_PitCrew_PerformanceStats WHERE TeamID = ? AND StatID = ?`, [info.teamID, statID], 'singleValue'), value));
  const count = (number, one, many) => `${number} ${number === 1 ? one : many}`;
  return [
    facilities.length && `${describeFreeze("Buildings_HQ")} changed the condition of ${count(facilities.length, "facility", "facilities")}`,
    pitCrew.length && `${describeFreeze("Staff_PitCrew_PerformanceStats")} put back ${count(pitCrew.length, "pit-crew stat", "pit-crew stats")}`,
  ].filter(Boolean);
}

/** Writes a Teams edit; returns what the save holds differently from it, in words. */
export function editTeam(info) {
  checkTeamEdit(info);
  const daySeason = queryDB(`
    SELECT Day, CurrentSeason
    FROM Player_State
  `, [], 'singleRow');

  const teamID = info.teamID;

  // Actualización de Buildings_HQ
  info.facilities.forEach(facility => {
    const id = facility[0].slice(0, -1); 
    // facility[0] podría ser "160a", por ejemplo, y con slice(0, -1) quitas el último carácter
    
    queryDB(`
      UPDATE Buildings_HQ
      SET BuildingID = ?,
          DegradationValue = ?
      WHERE TeamID = ?
        AND BuildingType = ?
    `, [facility[0], facility[1], teamID, id], 'run');
  });

  // Board_SeasonObjectives
  queryDB(`
    UPDATE Board_SeasonObjectives
    SET TargetPos = ?
    WHERE TeamID = ?
      AND SeasonID = ?
  `, [info.seasonObj, teamID, daySeason[1]], 'run');

  // Board_Objectives (objetivo a largo plazo)
  const maxTargetYear = queryDB(`
    SELECT MAX(TargetEndYear)
    FROM Board_Objectives
    WHERE TeamID = ?
  `, [teamID], 'singleRow');
  
  queryDB(`
    UPDATE Board_Objectives
    SET Type = ?,
        TargetEndYear = ?
    WHERE TeamID = ?
      AND TargetEndYear = ?
  `, [info.longTermObj, info.longTermYear, teamID, maxTargetYear[0]], 'run');

  // Board_Confidence
  if (info.confidence !== "-1") {
    queryDB(`
      UPDATE Board_Confidence
      SET Confidence = ?
      WHERE Season = ?
    `, [info.confidence, daySeason[1]], 'run');
  }

  // Finance_TeamBalance (a bigint in the game: never store text there)
  const teamBudget = Number(info.teamBudget);
  queryDB(`
    UPDATE Finance_TeamBalance
    SET Balance = ?
    WHERE TeamID = ?
  `, [teamBudget, teamID], 'run');

  // Ajuste de CostCap
  const costCapLeft = manageCostCap(teamID, info.costCapEdit);

  // Actualizar Staff_PitCrew_PerformanceStats
  Object.keys(info.pitCrew).forEach(statID => {
    queryDB(`
      UPDATE Staff_PitCrew_PerformanceStats
      SET Val = ?
      WHERE TeamID = ?
        AND StatID = ?
    `, [info.pitCrew[statID], teamID, statID], 'run');
  });

  // Only a real change of supplier touches the power unit: manage_engine_change copies the
  // editor's custom engine stats over the team's engine, ERS and gearbox designs.
  const currentEngine = queryDB(`SELECT engineId FROM Custom_Engine_Allocations WHERE teamId = ?`, [teamID], 'singleValue');
  if (info.engine != null && info.engine !== '' && Number(info.engine) !== Number(currentEngine)) {
    manage_engine_change(teamID, info.engine);
  }

  const notes = teamEditPutBack(info);
  if (costCapLeft > 0) notes.push(`the save has $${costCapLeft.toLocaleString("en-US")} less cost cap spending to take off`);
  return notes;
}

export function manage_engine_change(teamID, engineId) {
  if (!queryDB(`SELECT COUNT(*) FROM Custom_Engines_Stats WHERE designId = ?`, [engineId], 'singleValue')) throw new Error(`Engine ${engineId} doesn't exist`);

  const oldEngineId = queryDB(`SELECT DesignID FROM Parts_Designs WHERE TeamID = ? AND PartType = 0`, [teamID], 'singleValue');
  const oldERSId = queryDB(`SELECT DesignID FROM Parts_Designs WHERE TeamID = ? AND PartType = 1`, [teamID], 'singleValue');
  const oldGearboxId = queryDB(`SELECT DesignID FROM Parts_Designs WHERE TeamID = ? AND PartType = 2`, [teamID], 'singleValue');

  const nmewERSId = parseInt(engineId, 10) + 1;
  const newGearboxId = parseInt(engineId, 10) + 2;

  const newEngineStats = queryDB(`SELECT partStat, unitValue, Value FROM Custom_Engines_Stats WHERE designId = ?`, [engineId], 'allRows');
  const newERSStats = queryDB(`SELECT partStat, unitValue, Value FROM Custom_Engines_Stats WHERE designId = ?`, [nmewERSId], 'singleRow');
  const newGearboxStats = queryDB(`SELECT partStat, unitValue, Value FROM Custom_Engines_Stats WHERE designId = ?`, [newGearboxId], 'singleRow');

  const engineStats = queryDB(`SELECT PartStat FROM Parts_Designs_StatValues WHERE DesignID = ?`, [oldEngineId], 'allRows');

  engineStats.forEach(stat => {
    const newStat = newEngineStats.find(newStat => newStat[0] === stat[0]);
    if (newStat) {
      queryDB(`UPDATE Parts_Designs_StatValues SET Value = ?, UnitValue =  ? WHERE DesignID = ? AND PartStat = ?`, [newStat[2], newStat[1], oldEngineId, stat[0]], 'run');
    }
  });

  queryDB(`UPDATE Parts_Designs_StatValues SET Value = ?, UnitValue =  ? WHERE DesignID = ? AND PartStat = 15`, [newERSStats[2], newERSStats[1], oldERSId], 'run');
  queryDB(`UPDATE Parts_Designs_StatValues SET Value = ?, UnitValue =  ? WHERE DesignID = ? AND PartStat = 15`, [newGearboxStats[2], newGearboxStats[1], oldGearboxId], 'run');

  if (parseInt(engineId) <= 10){
    const year = queryDB(`SELECT CurrentSeason FROM Player_State`, [], 'singleValue');
    const newEngineManufacturer = queryDB(`SELECT Value FROM Parts_Enum_EngineManufacturers WHERE EngineDesignID = ?`, [engineId], 'singleValue');
    if (newEngineManufacturer != null) {
      queryDB(`UPDATE Parts_TeamHistory SET EngineManufacturer = ? WHERE TeamID = ? AND SeasonID = ?`, [newEngineManufacturer, teamID, year], 'run');
    }
  }

  const existingAlloc = queryDB(`SELECT COUNT(1) FROM Custom_Engine_Allocations WHERE teamId = ?`, [teamID], 'singleValue');
  if (Number(existingAlloc) > 0) {
    queryDB(`UPDATE Custom_Engine_Allocations SET engineId = ? WHERE teamId = ?`, [engineId, teamID], 'run');
  }
  else {
    queryDB(`INSERT INTO Custom_Engine_Allocations (teamId, engineId) VALUES (?, ?)`, [teamID, engineId], 'run');
  }
  markCustomEnginesEdited();
}
