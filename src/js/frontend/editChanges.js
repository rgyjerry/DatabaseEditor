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

/**
 * The facilities whose level or condition differs from the values shown when the team was
 * loaded. Each facility is [number, condition], number being the facility id followed by its
 * level ("161"); the id is all but the last character.
 */
export function changedFacilities(current, shown) {
    const before = new Map(shown.map(([number, condition]) => [String(number).slice(0, -1), [String(number), Number(condition)]]));
    return current.filter(([number, condition]) => {
        const was = before.get(String(number).slice(0, -1));
        return !was || was[0] !== String(number) || was[1] !== Number(condition);
    });
}

/** The entries of an { id: value } object whose value differs from the one shown. */
export function changedValues(current, shown) {
    const result = {};
    for (const [key, value] of Object.entries(current)) {
        if (!(key in shown) || Number(shown[key]) !== Number(value)) result[key] = value;
    }
    return result;
}
