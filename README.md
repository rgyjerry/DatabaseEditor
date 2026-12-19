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
- Load `sql.js` from the bundled app instead of a CDN.

## Hosted Backend Removed

This app removes the original hosted backend surface. It does not include Vercel API routes, hosted auth, Redis-backed rate limits, or OpenAI article-generation code.

Removed from this repo:

- Serverless API routes.
- Hosted login/logout and rate-limit helpers.
- OpenAI article-generation calls.
- Web deployment configuration.
- News and Turning Point generation mechanisms.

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
