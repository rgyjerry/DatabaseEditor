import { new_update_notifications } from "./renderer";

/**
 * Parses a whole number typed into a box. Money boxes may use $, commas and spaces as
 * thousands separators ("$45,000,000", "45 000 000"). Anything else ("45m", "1.5", an empty
 * box) is not a whole number.
 * @returns {number|null}
 */
export function parseWholeNumber(raw, { money = false } = {}) {
    let text = String(raw ?? "").trim();
    if (money) text = text.replace(/[$,\s]/g, "");
    if (!/^[-+]?\d+$/.test(text)) return null;
    const value = Number(text);
    return Number.isSafeInteger(value) ? value : null;
}

/**
 * Reads a whole number from a box for an edit. If the text isn't a whole number between
 * min and max, it shows an error naming the field and returns null, so the edit isn't sent.
 * @returns {number|null}
 */
export function readWholeNumber(raw, { label, min = -Infinity, max = Infinity, money = false } = {}) {
    const value = parseWholeNumber(raw, { money });
    const range = Number.isFinite(min) && Number.isFinite(max)
        ? ` from ${min.toLocaleString("en-US")} to ${max.toLocaleString("en-US")}`
        : Number.isFinite(min) ? ` of at least ${min.toLocaleString("en-US")}`
        : Number.isFinite(max) ? ` of at most ${max.toLocaleString("en-US")}` : "";
    if (value === null || value < min || value > max) {
        new_update_notifications(`${label}: enter a whole number${range}.`, "error");
        return null;
    }
    return value;
}
