# F1 Manager Database Editor - Local Mac App

A local macOS app for editing F1 Manager save files. This repo packages the browser-based editor into an Electron app with native Mac file open/save dialogs, local recent files, and bundled runtime assets so the core editor works without relying on the original hosted deployment.

## What This Repo Is

- A local Mac app wrapper around the F1 Manager save editor.
- A GitHub fork of [IUrreta/DatabaseEditor](https://github.com/IUrreta/DatabaseEditor). This app lives on the `main` branch; `release` follows the original project, and its updates are merged into `main`.
- Intended for personal/local use on macOS.
- Built from the original open-source editor by [IUrreta](https://github.com/IUrreta), with credit preserved in [NOTICE.md](NOTICE.md).

## What Works Locally

- Open `.sav` files through a native macOS file picker.
- Drag and drop save files into the app.
- Edit supported save data using the existing editor UI.
- Export edited saves through a native save dialog.
- Use panic download/export behavior locally.
- Reopen files from local recents.
- Ask before unsaved edits are lost (opening another save, reloading, closing the window).
- Load `sql.js` from the bundled app instead of a CDN.
- Open F1 Manager 2022 and 2023 saves through the original project's compatibility layer, which changes nothing in F1 Manager 2024 saves.
- Switch personal realism mods for F1 Manager 2024 on and off from the "Race mods" page. The mod files are not part of this repository or the app; the page reads them from a `race-mods` folder in the app's data folder.
- Switch the game's interface between the styles Paper and Pit wall and the game's own look from the "Interface" page. The style files are not part of this repository or the app either; the page reads them from an `interface-styles` folder in the app's data folder. The editor has a theme to match each style.

## Safety

Saves can come from other people, so the app treats text from a save as text: it never inserts it into the page as HTML. The page runs in Chromium's sandbox under a content security policy that allows only the app's own files, and it can open only the saves the user chose, dropped or picked from the recent list. Links open in the browser only if they are `https:` addresses. Edits run as one transaction each, so a failed edit changes nothing, and exports are written to a temporary file first and then moved into place.

## Hosted Backend Removed

This app removes the original hosted backend surface. It does not include Vercel API routes, hosted auth, Redis-backed rate limits, or OpenAI article-generation code.

Removed from this repo:

- Serverless API routes.
- Hosted login/logout and rate-limit helpers.
- OpenAI article-generation calls.
- Web deployment configuration.
- News and Turning Point generation mechanisms.

Also not taken from the original project: its Tauri desktop app and updater, and its hosted site's start screen.

## Build The Mac App

```bash
npm install
npm run package:mac
open "release/mac-arm64/F1 Manager Database Editor.app"
```

The generated app is unsigned and not notarized. macOS may show a first-launch warning.

## Development

```bash
npm run build
npm run build:desktop
npm run start:desktop
```

`npm run build` builds the local app bundle. `npm run build:desktop` builds the desktop-mode bundle. `npm run start:desktop` builds and launches the Electron app.

### Tests and checks

```bash
npm test
npm run test:quick
npm run check:save -- path/to/save.sav
```

`npm test` runs every test (about 100 seconds; Node 22 or later). The save tests (round trips, the engine trigger, atomic edits) need a copy of an F1 Manager 2024 save, which is never part of this repository: `F1DB_TEST_SAVE=/path/to/copy.sav npm test`. Without it they are skipped. `npm run test:quick` leaves out the slow failure sweeps of the Race mods and Interface pages and takes a few seconds. `npm run check:save` checks a save against the editor's SQL; on F1 Manager 2022 and 2023 saves it can stop on a limit of Node's own SQLite that the app does not share (see the note in `tools/check-save-compat.mjs`).

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## Attribution

This app is adapted from [IUrreta/DatabaseEditor](https://github.com/IUrreta/DatabaseEditor). The original editor UI, save parsing/editing behavior, and core feature set come from IUrreta's open-source work (see Licence below).

Additional original project credits preserved from upstream:

- [xAranaktu for the Save Repacker](https://github.com/xAranaktu/F1-Manager-2022-SaveFile-Repacker)
- F1 Dark font, used under CC BY 4.0. Source: https://www.onlinewebfonts.com

## Licence

This fork follows its [LICENSE](LICENSE) file, which is the text of the GNU General Public License, version 3 (GPL-3.0), unchanged from the original repository.

The original repository is not consistent about its licence: it ships the GPL-3.0 text in `LICENSE`, while its `package.json` says `LGPL-3.0-or-later`. This fork follows the `LICENSE` file, and its `package.json` points there (`SEE LICENSE IN LICENSE`). Credits are in [NOTICE.md](NOTICE.md).
