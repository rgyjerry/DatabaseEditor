import { queryDB } from "../dbManager.js";
import { checkWholeNumber } from "../../frontend/numberCheck.js";

// Checks the worker makes itself before an edit writes anything, and what it reads back after.
// A refused value throws: the command's savepoint then undoes the whole edit.

/** A number from min to max, or an error naming the field. */
export function checkNumber(raw, { label, min = -Infinity, max = Infinity }) {
  const text = String(raw ?? "").trim();
  const value = text === "" ? NaN : Number(text);
  if (Number.isFinite(value) && value >= min && value <= max) return value;
  const range = Number.isFinite(min) && Number.isFinite(max) ? ` from ${min} to ${max}`
    : Number.isFinite(min) ? ` of at least ${min}` : "";
  throw new Error(`${label}: enter a number${range}`);
}

/** A whole number from min to max, or an error naming the field. */
export function checkWhole(raw, options) {
  const { value, error } = checkWholeNumber(raw, options);
  if (error) throw new Error(error.replace(/\.$/, ""));
  return value;
}

/**
 * True when a typed value is only the stored one as the page shows it. Pages show rounded values
 * and send every box, so such a value must not replace the exact one in the save.
 */
export function isShownValue(typed, stored, decimals) {
  if (stored === null || stored === undefined || typed === null || typed === undefined || typed === "") return false;
  return Number(typed).toFixed(decimals) === Number(stored).toFixed(decimals);
}

// Rules stored in a save that put values back after an edit, by the start of their triggers' names
const FREEZE_NAMES = [
  ["mod_statfreeze", "driver ratings freeze"],
  ["update_Opinion", "mentality freeze"],
  ["clear_Staff_Mentality", "mentality freeze"],
  ["reset_Staff_State", "mentality freeze"],
  ["refurbish_fix", "AI refurbishment rule"],
];

/** Names what in the save puts back values of a table: a known freeze, or the triggers themselves. */
export function describeFreeze(table) {
  const triggers = (queryDB(`SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ? COLLATE NOCASE ORDER BY name`,
    [table], "allRows") || []).map((row) => row[0]);
  const names = new Set(triggers.map((trigger) => FREEZE_NAMES.find(([start]) => trigger.startsWith(start))?.[1] ?? `trigger ${trigger}`));
  return names.size ? `the ${[...names].join(" and the ")}` : "the save";
}
