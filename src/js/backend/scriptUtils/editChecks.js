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
