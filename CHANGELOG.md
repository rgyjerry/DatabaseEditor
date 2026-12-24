# Changelog

All notable changes to this fork's Mac app are documented here.

This project is based on the original [DatabaseEditor](https://github.com/IUrreta/DatabaseEditor) by [IUrreta](https://github.com/IUrreta). Licence: see [LICENSE](LICENSE) (GPL-3.0) and the note in [README.md](README.md#licence).

## 3.7.0-local.5 - 2026-12-24

Corrections after an independent audit of the editor.

- **Aero edits and expertise.** Setting a team's aero score moved its hidden part expertise by the wrong design, and moved it again at every repeat. Expertise now follows the design that is really changed, and the same edit twice changes nothing the second time. A save edited with an earlier version keeps its old expertise values; the editor doesn't repair them.
- **Messages say what the save holds.** After an edit of drivers, teams or aero scores, the editor reads the values back. If a freeze in the save put some of them back, the message says so and names it. A list of teams is checked whole before the first one changes.
- **Exports.** The header gets the checksum the game uses. Every export is read back and stopped if anything differs. A save with data the editor doesn't know is not exported; a header laid out differently keeps its old checksum, and the message says so.
- **Calendar.** A moved race keeps its weather and temperatures, and the other races keep their dates. The message lists the new dates. The same track twice, two races on one date and changes during a race weekend are refused.
- **Limits.** Regulations, fitted parts, part numbers and part conditions outside the game's limits are refused. "Optimise setup" takes only the set-up's share off the garage's work time.
- **Repairs** fit only sound, free spare parts, or make a new part.
- **Engine edits** write only the stats you changed and name every team whose cars change with them.
- **Performance page:** the car's score is labelled "aero only", as it leaves out engine, ERS and gearbox.
- **Development freeze:** a freeze stored by the original editor stays until you edit a car, and the editor says so when it opens the save.
- **Race mods page:** the main switch says what it doesn't cover. If the mod set lists the game programs it knows, the page names the installed one and asks before Apply when a switch it needs would be off.

## 3.7.0-local.4 - 2026-12-23

Choose the look of the game's interface, and two editor themes to match.

- New "Interface" page beside Race mods: switch F1 Manager 2024 between the interface styles Paper and Pit wall and the game's own look. It works without a save. It refuses while the game runs, puts the old files back if a change fails or is cut short, asks before it replaces a style file it doesn't know, and never touches a file with another name. The style files are not part of the app; the page reads them from an `interface-styles` folder in the app's data folder.
- New themes Paper (light) and Pit wall (dark). The editor takes the theme of the style that is installed, at every start and after Apply. A theme you pick by hand stays until the next Apply. With the game's own look, the editor shows the theme you chose yourself.
- Race mods and the Interface page share the code that changes files in the game's folder. Race mods works as before.

## 3.7.0-local.3 - 2026-12-20

Saves change only what you edit.

- Saving a driver on the Attributes page no longer rewrites the driver code in another form or resets the driver's mentality. Each is written only when you change it.
- Saving a team on the Teams page no longer rounds facility condition and pit-crew stats you didn't change.
- Editing race results keeps the standings' "last race" points and position changes. When you edit the latest race, they are updated to match.
- After a reload, or after opening another save, the Teams page shows the team as the save now has it.
- The View menu lists Toggle Full Screen once.

## 3.7.0-local.2 - 2026-12-19

Fixes from a code review of the 3.7.0 merge.

### Saves

- An export with no edits changes nothing the game reads. The editor no longer stores inbox triggers, SQLite's statistics table or its own Driver of the Day picks in the save. It still adds its own `Custom_` tables, which the game ignores. The engine-sync trigger is fixed, and the editor stores it only when engines are edited.
- Exports are written to a temporary file and then renamed into place. Exporting over an existing save keeps the old one as `<name>.sav.bak`, and the export stops if that backup can't be made.
- An edit that fails is undone completely and shows its error. A failing automatic fix no longer blocks the export.
- Fixes for edits that could leave a save in a state the game doesn't expect:
  - F2 and F3 seats, junior engineer pairs and chassis part fitting;
  - new part manufacture numbers;
  - the save header's team and its Int8/Int16/Int64 sizes;
  - dates of birth, the minimap colour override and the "contracts end in year" check;
  - name and driver-code checks.
- A file that isn't a save is reported instead of loading for ever.

### Messages and unsaved edits

- The app asks before unsaved edits are lost: on quit, on View > Reload, when you open another save and when you drop one.
- Errors are shown once and can be dismissed. Load problems appear on the start screen.
- Typed numbers and race-result times are checked before an edit is sent.
- Saves opened by dragging them onto the app are added to Recents.

### Security

- Text from a save is shown as text, not HTML.
- The page runs in Chromium's sandbox with a content security policy.
- The recent-files list stays in the main process, and the page opens saves by id, never by path.
- `app://` paths are checked against the app's own folder.
- Only https links open outside the app.
- Another running copy's Race mods lock is never removed.

### Records, standings and graphs

- These fixes apply only to how things are shown; none of them change the save:
  - The head-to-head graph and its current-season results.
  - The Records page after another save is opened.
  - All-time records for drivers with two contracts, and a season's stats for drivers who changed team.
  - The sprint shootout no longer counts in gap to pole or in qualifying head-to-heads.
  - F2 and F3 retirements show as DNF, and teams on equal points keep the game's order.
  - Current-season poles are counted from qualifying.
  - The performance graph's start day and race order.

### Dependencies and repository

- Electron 41.2.1 → 41.10.7.
- 16 unused packages removed. The build tools are now listed as dev dependencies.
- Unused code, two broken npm scripts, upstream's nightly deploy workflow and the sponsor button file removed.
- Less logging.
- `npm run test:quick` skips the slow Race mods sweeps.
- Fast tests added for save round trips, the compatibility layer, the engine-sync trigger, atomic edits and number checks. Set `F1DB_TEST_SAVE` to run the save tests on a local save copy.
- The licence wording follows the `LICENSE` file (GPL-3.0).
- The Netherlands Antilles shows a placeholder flag.

## 3.7.0-local.1 - 2026-12-19

### Added

- Merged upstream DatabaseEditor 3.7.0 (`release` branch up to 2026-12-13) as an ordinary merge.
- F1 Manager 2022 and 2023 saves open through upstream's compatibility layer, which makes an older save look like a 2024 one while it is open. It works in a temporary part of the database that is never written to the save, and it changes nothing in F1 Manager 2024 saves. Things a 2022 save can't do are hidden, including the Game settings freeze control. `npm run check:save -- <save>` checks a save against the editor's queries.
- Race results editor: choose the Driver of the Day.
- Team editor in Settings for every team: name, appearance preset, logo, colours and the in-game minimap colour. Logos are stored in the save. It replaces the old per-team replacement menus and the custom-team logo and colour controls.
- Transfers: an F1/F2/F3 selector with a grid view for F2 and F3 seats.
- Country flags are bundled with the app (flag-icons, MIT) instead of being fetched from flagsapi.com.

### Changed

- Only the user's own edits count as unsaved changes. Automatic fixes on load, including this app's car-loadout repair and inbox cleanup, no longer do.
- Dropping a save file on the start screen loads it even if the recent-files list can't be updated.
- Fixes upstream made while editing real F1 Manager 22, 23 and 24 saves; scrollbar, dropdown and Records Hub layout tweaks.
- Upstream's new team names and menus follow the Canvas themes' normal capitalisation.
- sql.js 1.13 → 1.17.

### Removed

- The F2/F3 tab in the contract modal, following upstream (replaced by the Transfers selector).

### Not taken from upstream

- The Tauri desktop app (`src-tauri/`, its build workflow and its updater), the Windows download and Grand Chelem Racing cards on the start screen, the start-screen redesign and its animated background, and the online-status indicator. This app keeps its Electron Mac app, start screen and background.
- Hosted API, Patreon sign-in, AI and quota features, News, Turning Points and the player nationality setting, as before.
- Google Analytics, as before.

## 3.6.3-local.5 - 2026-12-16

### Added

- "Race mods" page, opened from the toolbar with or without a save open. It switches realism mods for F1 Manager 2024 on and off by copying their files into and out of the game's `~mods` folder. The mod files themselves are not part of the app: the page reads them from a `race-mods` folder in the app's data folder.
- Nothing changes until Apply. The page refuses while the game is running, checks every file against its checksum, keeps a copy of the previous files and offers to put them back if a change didn't finish.
- Automatic tests for the page's file handling (`npm test`).

## 3.6.3-local.4 - 2026-12-04

### Changed

- Performance team rows now show the team name and value on the first line and the full engine name with the Aero button on the second, so the engine name is no longer cut short. The Engines view leads with the engine name and puts the team below it.
- Calendar fits as many race cards per row as the window allows (four at the default size) instead of five fixed columns that clipped the last card.
- Setup shows the race name and season on one line, level with the page title, and hides them when no race weekend is active.
- Canvas themes: team names, surnames and the toolbar labels use normal capitalisation; small tags, section labels and engine names keep capitals. Classic and the other themes keep their capitals, now applied by a `caps` class instead of being written into the text.
- Canvas themes: the selected driver or staff row uses a strong cream fill with ink text instead of a solid inverted block.
- Canvas themes: the Save changes button slides out in coral only, without the teal flash and glow.

### Fixed

- Calendar no longer scrolls sideways by 14 px.
- Records standings keep each driver and team name on one line, so long names no longer overlap the next row in Classic.

## 3.6.3-local.3 - 2026-12-03

### Added

- New default theme "Canvas": a warm cream canvas with ink text, a coral accent for primary actions, a serif for page and modal titles and Inter for everything else. Colours, type scale, spacing and radii come from the Claude DESIGN.md in VoltAgent/awesome-design-md (MIT), defined once as CSS variables in `src/canvas-theme.css`.
- "Canvas dark", the same design on the dark surfaces from that file.
- Bundled open-licence fonts so the app works offline: Inter and Source Serif 4 (SIL OFL 1.1, licences in `assets/fonts/font-licences`).

### Changed

- The old default theme is now called "Classic" and keeps its look, as do all other themes. Saves of the theme setting that pointed at the old default move to Canvas once; choosing Classic again is remembered.
- Every font in the stylesheet and in the charts now reads a font variable (`--font-regular`, `--font-bold`, `--font-numbers`, `--font-numbers-bold`, `--font-display`), so a theme can swap the type in one place.
- Changing theme no longer removes other classes from the page body (such as the desktop-app marker).

### Fixed

- The Attributes radar chart now takes its colours from the active theme; it always used the Classic purple before.

## 3.6.3-local.2 - 2026-12-03

### Changed

- Restored the pre-merge freeze: freezing car development stops AI design work altogether again, instead of upstream's stats snapshot that let AI teams keep building parts.
- Saves frozen with upstream's triggers are converted to this freeze on load, and leftover upstream freeze triggers and the `Custom_Frozen_Car_Development` table are removed.
- Manual performance edits and 2025 mod time travel lift the freeze while they run and restore it afterwards, so their changes to AI teams are kept.

## 3.6.3-local.1 - 2026-12-03

### Added

- Merged upstream DatabaseEditor 3.6.3 (`release` branch up to 2026-10-30) as one squashed change, without the upstream history.
- Records: import and export past seasons from a "Migrate results" menu, season records derived from imported results, side-by-side compact standings and a session rotation button in Session Results.
- Attributes: create, import and export drivers and staff, with face images and a face gallery for generated staff.
- Performance: Upgrades and Research bars, next-season expertise and research editing, engine condition editing, an Engine Components Life option, engines shown in the parts grid and team overall +/- targets in the overview.
- Performance "More options": Equal Cars (with "Also update older parts"), Equal Engines and Grid Spread.
- Calendar: copy the calendar from a past season and untick all sprints.
- Team editor and Regulations views redesigned with cards; Refurbish all facilities button.
- Support for external tracks and the France track, plus the F1CC and GCR themes and updated team logos.

### Changed

- Freeze car development now uses upstream's triggers: AI teams can still create parts, but their performance and expertise cannot improve. Manual performance edits, including the local Aero and part tools, lift the freeze while they run and restore it afterwards.
- The local Game settings freeze control stays where it was; upstream's duplicate toggle in Performance "More options" is not shown.
- Performance team rows truncate upstream's new engine label so the local Aero button still fits.

### Removed

- The 2026 Season mod, following upstream's removal of it.
- The Performance attribute sort menu, following upstream's removal of it.

### Notes

- Left out upstream features that depend on removed or hosted systems: OpenAI and OpenRouter handlers, Patreon login and popups, the player nationality prompt (used only by News), News and Turning Point additions (preseason engine switch, player child, double-points fix, injured-driver return prompt), the Grand Chelem Racing promotion banner and Vercel configuration.

## 3.5.10-local.20 - 2026-05-14

### Fixed

- Removed team inbox messages with invalid `SenderStaffID` references on save load and after season-mod edits, and expanded the cleanup to catch malformed `Sender={Gender={0}}` mail tokens.

## 3.5.10-local.19 - 2026-05-08

### Fixed

- Updated Comparison race-form charts to plot DNFs on a dedicated bottom-axis `DNF` value so DNF weekends keep a continuous line instead of creating line breaks.

## 3.5.10-local.18 - 2026-04-20

### Fixed

- Repaired car-part loadout item links on load/export and prevented performance edits from detaching fitted items without reassigning them, fixing cases where car 2 could fail to install a replacement part in-game after a part failure.

## 3.5.10-local.17 - 2026-04-20

### Changed

- Updated Performance page aero scores and per-team edits to use normalized car-part main stats only, ignoring engine power, engine durability, ERS durability, gearbox durability, and hidden lifespan-derived performance terms.

## 3.5.10-local.16 - 2026-04-18

### Added

- Added Performance page actions to set built item counts for all currently fitted car-part designs and fit every team's latest completed parts in one operation.

## 3.5.10-local.15 - 2026-04-18

### Fixed

- Centered Reload, Settings, and Setup toolbar labels during hover/active states and centered the unavailable Setup panel in the page body.

## 3.5.10-local.14 - 2026-04-18

### Added

- Added a centered loading overlay while the current save is being reloaded.

## 3.5.10-local.13 - 2026-04-18

### Added

- Added a toolbar Reload action that re-reads the currently loaded save from disk without selecting the file again.

## 3.5.10-local.12 - 2026-04-17

### Added

- Added a Setup page that displays player-team car setups during an active pre-qualifying race weekend and can optimise both cars to the generated perfect setup.

## 3.5.10-local.11 - 2026-04-17

### Fixed

- Fixed malformed in-game inbox staff update messages by removing rows with invalid sender placeholders and adding a narrow save trigger to suppress future broken inserts.

## 3.5.10-local.10 - 2026-04-17

### Fixed

- Fixed team overall performance edits so fitted car loadout parts are updated along with latest team designs, keeping in-game performance rankings aligned with the editor.

## 3.5.10-local.9 - 2026-04-17

### Changed

- Improved the new bulk-edit button styling and added up/down arrow steppers to the shared value modal.

## 3.5.10-local.8 - 2026-04-17

### Added

- Added an Attributes page driver filter that shows only F1 main drivers in team seats 1 and 2.

## 3.5.10-local.7 - 2026-04-17

### Fixed

- Replaced native browser prompts with an in-app number modal so bulk contract, main-attribute, and team-performance edits can be entered in the desktop app.

## 3.5.10-local.6 - 2026-04-17

### Added

- Added Current grid bulk contract end-year editing for drivers, reserve drivers, and staff.
- Added per-person main-attribute bulk editing on the Attributes page for drivers and staff roles.
- Added one-click per-team overall performance editing with even part-stat distribution.
- Added a visible Game settings control to freeze or unfreeze AI car-part development.

## 3.5.10-local.5 - 2026-04-17

### Changed

- Webpack now cleans `dist/` before each build so removed UI, worker chunks, data files, and assets cannot survive in the packaged Mac app as stale build output.

### Removed

- Removed the Google Analytics tag from the local app HTML.

## 3.5.10-local.4 - 2026-04-17

### Removed

- Removed the News tab, article modals, custom-news flows, and bundled News image/template assets.
- Removed Turning Point configuration, generation, approval/cancel, storage, and related worker commands.
- Removed ADUO Turning Point controls and engine-upgrade Turning Point annotations.
- Removed external/social links from the app start screen and footer.

### Changed

- Updated the start screen copy to describe a local Mac save editor instead of a hosted browser app.
- Kept season-viewer and lineup helpers local by moving the remaining data-only utilities out of the removed News module.

## 3.5.10-local.3 - 2026-04-17

### Security

- Rewrote repository history to replace a previously committed Google API key value in `src/js/frontend/news.js`.
- Verified the current source and rewritten local refs no longer contain Google API key patterns.

## 3.5.10-local.2 - 2026-04-17

### Removed

- Removed the serverless API routes and server helper modules from `api/` and `lib/`.
- Removed Vercel deployment configuration.
- Removed hosted auth, Redis rate-limit, JWT, cookie, and OpenAI server dependencies.
- Removed frontend calls to hosted auth, session, usage, release-note, and article-generation endpoints.
- Removed hosted login, rate-limit, and support-prompt UI from the local app shell.

### Changed

- News article reads now render local save-context summaries instead of calling hosted article generation.
- The Appearance section now exposes local themes without hosted account checks.
- Build metadata now uses a local build id by default instead of deployment-provider ids.

## 3.5.10-local.1 - 2026-04-17

### Added

- Converted the editor into a standalone local macOS app using Electron.
- Added a secure Electron preload bridge for native file open/save dialogs.
- Added path-based local recents for the Mac app.
- Added desktop packaging commands:
  - `npm run build:desktop`
  - `npm run start:desktop`
  - `npm run package:mac`
- Added local `sql.js` WASM bundling so save loading no longer depends on the CDN.
- Added standalone repository metadata and attribution to the original author.

### Changed

- The local Mac app now opens `.sav` files through a native macOS file picker.
- Export and panic-download actions now use a native save dialog in the Mac app.
- Hosted login, hosted rate-limit calls, and hosted article generation are disabled in desktop mode.
- The generated app output is ignored under `release/`.

### Notes

- The generated `.app` is unsigned and intended for personal local use.
- The original browser build path remains available through `npm run build`.
