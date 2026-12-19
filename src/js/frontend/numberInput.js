import { new_update_notifications } from "./renderer";
import { checkWholeNumber, parseWholeNumber } from "./numberCheck.js";

export { parseWholeNumber };

/**
 * Reads a whole number from a box for an edit. If the text isn't a whole number between
 * min and max, it shows an error naming the field and returns null, so the edit isn't sent.
 * @returns {number|null}
 */
export function readWholeNumber(raw, options = {}) {
    const { value, error } = checkWholeNumber(raw, options);
    if (error) {
        new_update_notifications(error, "error");
        return null;
    }
    return value;
}
