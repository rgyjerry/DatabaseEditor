// The editor's one check for numbers typed into boxes. It has no page dependencies, so the
// tests can run it in Node; numberInput.js shows its messages on the page.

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
 * Checks a typed whole number against a range.
 * @returns {{ value: number|null, error: string|null }} error names the field when the text
 *   isn't a whole number between min and max
 */
export function checkWholeNumber(raw, { label, min = -Infinity, max = Infinity, money = false } = {}) {
    const value = parseWholeNumber(raw, { money });
    if (value !== null && value >= min && value <= max) return { value, error: null };
    const range = Number.isFinite(min) && Number.isFinite(max)
        ? ` from ${min.toLocaleString("en-US")} to ${max.toLocaleString("en-US")}`
        : Number.isFinite(min) ? ` of at least ${min.toLocaleString("en-US")}`
        : Number.isFinite(max) ? ` of at most ${max.toLocaleString("en-US")}` : "";
    return { value: null, error: `${label}: enter a whole number${range}.` };
}
