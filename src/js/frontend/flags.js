// Country flags are bundled with the app (flag-icons, MIT) so they work offline
// and don't depend on third-party flag services.

// Codes in the editor's country list that flag-icons has no flag for: the Netherlands Antilles (AN),
// dissolved in 2010. They get the same placeholder as an unknown code.
const CODES_WITHOUT_FLAG = new Set(["an"]);

export function getFlagUrl(countryCode) {
    const code = String(countryCode || "").trim().toLowerCase();
    if (!/^[a-z]{2}$/.test(code) || CODES_WITHOUT_FLAG.has(code)) return "assets/images/unknown-track.svg";
    return `assets/flags/${code}.svg`;
}
