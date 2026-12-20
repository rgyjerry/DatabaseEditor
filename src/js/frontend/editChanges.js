// Which values on a page the user actually changed, so a save writes only those. It has no
// page dependencies, so the tests can run it in Node.

/**
 * True when the box's code differs from the code shown when the person was opened. The page
 * shows codes in capitals ("NOR" for the game's [DriverCode_Nor]), so case and spaces at the
 * ends don't count as a change.
 */
export function driverCodeChanged(typed, shown) {
    const norm = (value) => String(value ?? "").trim().toUpperCase();
    return norm(typed) !== norm(shown);
}

/**
 * True when the mentality levels on the page differ from the ones loaded with the person.
 * Both are lists of numbers (or number strings), one per area.
 */
export function mentalityChanged(levels, loaded) {
    if (levels.length !== loaded.length) return true;
    return levels.some((value, i) => Number(value) !== Number(loaded[i]));
}
