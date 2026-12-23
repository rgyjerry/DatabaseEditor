// Which theme the editor shows, given the look of the game's interface that is installed.
//
// - Paper or Pit wall installed: the matching theme, until the user picks another one by hand. That pick
//   holds until the next Apply, or until another look is found in the game folder.
// - The game's own look installed: the theme the user has chosen for the editor.
//
// Kept apart from the page, so the rules can be tested without a browser (tests/styleTheme.test.js).

const OWN_KEY = "theme"; // The user's own choice, as before there were styles
const LOOK_KEY = "interfaceTheme"; // { look, byHand }: the look last found, and a theme picked while it was installed

export const STYLE_THEMES = { paper: "paper-theme", pitwall: "pitwall-theme" };
const isStyle = (look) => Object.hasOwn(STYLE_THEMES, look);

function readLook(storage) {
    try {
        const { look, byHand } = JSON.parse(storage.getItem(LOOK_KEY)) ?? {};
        if (isStyle(look)) return { look, byHand: typeof byHand === "string" ? byHand : null };
    } catch {
        // Unreadable: as if nothing had been found yet
    }
    return { look: "game", byHand: null };
}

const writeLook = (storage, state) => storage.setItem(LOOK_KEY, JSON.stringify(state));

/** The theme to show. "own" is the user's own theme, already checked by the caller. */
export function themeToShow(storage, own) {
    const { look, byHand } = readLook(storage);
    return isStyle(look) ? byHand ?? STYLE_THEMES[look] : own;
}

/** Notes the look found in the game folder. "applied" is true right after an Apply. */
export function noteInstalledLook(storage, look, { applied = false } = {}) {
    // "mixed" and "unknown" say nothing about a theme, so everything stays as it is.
    if (!isStyle(look) && look !== "game") return;
    if (applied || look !== readLook(storage).look) writeLook(storage, { look, byHand: null });
}

/** Notes a theme the user picked by hand. */
export function noteThemePicked(storage, theme) {
    const { look } = readLook(storage);
    // Picking the installed style's own theme means following the style again.
    if (isStyle(look) && theme === STYLE_THEMES[look]) {
        writeLook(storage, { look, byHand: null });
        return;
    }
    storage.setItem(OWN_KEY, theme);
    if (isStyle(look)) writeLook(storage, { look, byHand: theme });
}
