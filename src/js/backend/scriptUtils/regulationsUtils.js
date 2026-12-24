import { queryDB } from "../dbManager.js";
import { checkWhole } from "./editChecks.js";

export function fetchRegulationsData() {
  const enumRows = queryDB(
    `SELECT ChangeID, Name, CurrentValue, MinValue, MaxValue FROM Regulations_Enum_Changes`,
    [],
    "allRows"
  ) || [];

  const enumChanges = {};
  for (const [ChangeID, Name, CurrentValue, MinValue, MaxValue] of enumRows) {
    enumChanges[Name] = {
      ChangeID,
      Name,
      CurrentValue,
      MinValue,
      MaxValue,
    };
  }

  const pointRows = queryDB(
    `SELECT PointScheme, RacePos, Points
     FROM Regulations_NonTechnical_PointSchemes
     ORDER BY PointScheme ASC, RacePos ASC`,
    [],
    "allRows"
  ) || [];

  const pointSchemes = {};
  for (const [PointScheme, RacePos, Points] of pointRows) {
    if (!pointSchemes[PointScheme]) pointSchemes[PointScheme] = [];
    pointSchemes[PointScheme].push({ RacePos, Points });
  }

  const resourceRows = queryDB(
    `SELECT ResourcePackage, StandingPos, WindTunnelBlocks, CfdBlocks
     FROM Regulations_NonTechnical_PartResources
     ORDER BY ResourcePackage ASC, StandingPos ASC`,
    [],
    "allRows"
  ) || [];

  const partResources = {};
  for (const [ResourcePackage, StandingPos, WindTunnelBlocks, CfdBlocks] of resourceRows) {
    if (!partResources[ResourcePackage]) partResources[ResourcePackage] = [];
    partResources[ResourcePackage].push({
      StandingPos,
      WindTunnelBlocks,
      CfdBlocks,
    });
  }

  return { enumChanges, pointSchemes, partResources };
}

/** Checks the changed regulations against the game's own limits; returns them as [name, value]. */
function checkRegulations(enumChanges, current, schemes, packages) {
  const changes = [];
  for (const [name, row] of Object.entries(enumChanges)) {
    if (!row || row.CurrentValue === undefined || row.CurrentValue === null) continue;
    const stored = current[name];
    if (!stored) {
      // The page fills in a 0 for a regulation an older game doesn't have
      if (Number(row.CurrentValue) === 0) continue;
      throw new Error(`${regulationName(name)} isn't a regulation of this save`);
    }
    if (Number(row.CurrentValue) === Number(stored.CurrentValue)) continue;
    const label = regulationName(name);
    // The page can add points schemes and resource packages, so these two go by what exists
    const listed = { PointScheme: schemes, PartDevResourceLimit: packages }[name];
    if (listed) {
      const value = checkWhole(row.CurrentValue, { label });
      if (!listed.has(value)) throw new Error(`${label} ${value} doesn't exist`);
      changes.push([name, value]);
      continue;
    }
    const limits = Number(stored.MaxValue) > Number(stored.MinValue) ? { min: Number(stored.MinValue), max: Number(stored.MaxValue) } : { min: 0 };
    changes.push([name, checkWhole(row.CurrentValue, { label, ...limits })]);
  }
  return changes;
}

const regulationName = (name) => name.replace(/([a-z])([A-Z])/g, (_, a, b) => `${a} ${b.toLowerCase()}`);

/** The rows of a table of points or blocks that differ from the save's, checked. */
function checkRows(sent, stored, label, position, columns) {
  const changes = [];
  for (const [id, rows] of Object.entries(sent)) {
    if (!Array.isArray(rows)) continue;
    const group = checkWhole(id, { label, min: 1, max: 999 });
    const known = new Map((stored[id] || []).map((row) => [Number(row[position]), row]));
    for (const row of rows) {
      const place = checkWhole(row?.[position], { label: `${label} ${id}'s position`, min: 1, max: 99 });
      const old = known.get(place);
      if (old && columns.every((column) => Number(old[column]) === Number(row[column] ?? 0))) continue;
      const values = columns.map((column) => checkWhole(row[column] ?? 0, { label: `${label} ${id}, position ${place}`, min: 0, max: 1000 }));
      changes.push({ group, place, values, isNew: !old });
    }
  }
  return changes;
}

/** Writes the regulations the page sends; all of it is checked before the first change. */
export function updateRegulations(data) {
  const current = fetchRegulationsData();
  const pointSchemes = data?.pointSchemes || {};
  const partResources = data?.partResources || {};
  const idsOf = (...groups) => new Set(groups.flatMap((group) => Object.keys(group).filter((id) => group[id]?.length).map(Number)));

  const regulations = checkRegulations(data?.enumChanges || {}, current.enumChanges,
    idsOf(current.pointSchemes, pointSchemes), idsOf(current.partResources, partResources));
  const points = checkRows(pointSchemes, current.pointSchemes, "Points scheme", "RacePos", ["Points"]);
  const resources = checkRows(partResources, current.partResources, "Resource package", "StandingPos", ["WindTunnelBlocks", "CfdBlocks"]);

  for (const [name, value] of regulations) {
    queryDB(`UPDATE Regulations_Enum_Changes SET CurrentValue = ? WHERE Name = ?`, [value, name], "run");
  }
  for (const { group, place, values, isNew } of points) {
    queryDB(isNew
      ? `INSERT INTO Regulations_NonTechnical_PointSchemes (Points, PointScheme, RacePos) VALUES (?, ?, ?)`
      : `UPDATE Regulations_NonTechnical_PointSchemes SET Points = ? WHERE PointScheme = ? AND RacePos = ?`,
    [...values, group, place], "run");
  }
  for (const { group, place, values, isNew } of resources) {
    queryDB(isNew
      ? `INSERT INTO Regulations_NonTechnical_PartResources (WindTunnelBlocks, CfdBlocks, ResourcePackage, StandingPos) VALUES (?, ?, ?, ?)`
      : `UPDATE Regulations_NonTechnical_PartResources SET WindTunnelBlocks = ?, CfdBlocks = ? WHERE ResourcePackage = ? AND StandingPos = ?`,
    [...values, group, place], "run");
  }
}
