# Notice

This repository is a local macOS app adaptation of the original **DatabaseEditor** project by [IUrreta](https://github.com/IUrreta).

Original project:

- Repository: https://github.com/IUrreta/DatabaseEditor
- Author: IUrreta
- Licence: the original repository ships the text of the GNU General Public License, version 3 (GPL-3.0) in its `LICENSE` file, while its `package.json` says `LGPL-3.0-or-later`. This fork follows the `LICENSE` file: GPL-3.0, with the same `LICENSE` file, unchanged.

The original editor UI, data model, save parsing/editing behavior, and most application functionality come from IUrreta's work. This repository keeps the original `LICENSE` file and attribution while adding a local Electron-based Mac app wrapper and desktop file handling.

## Design and fonts

- The Canvas themes use colours, type scale, spacing, radii and component styles from `design-md/claude/DESIGN.md` in [VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md), MIT License, Copyright (c) 2026 VoltAgent. No logos, wordmarks or product names from that design are used.
- [Inter](https://github.com/rsms/inter), Copyright 2016 The Inter Project Authors, SIL Open Font License 1.1 (`assets/fonts/font-licences/Inter-OFL-1.1`). Bundled from the Fontsource package `@fontsource-variable/inter` 5.3.0 (Latin and Latin Extended subsets).
- [Source Serif 4](https://github.com/adobe-fonts/source-serif) by Adobe, SIL Open Font License 1.1 (`assets/fonts/font-licences/SourceSerif4-OFL-1.1`). Bundled from the Fontsource package `@fontsource-variable/source-serif-4` 5.3.1 (Latin and Latin Extended subsets).

## Country flags

- [flag-icons](https://github.com/lipis/flag-icons) 7.8.0, Copyright (c) 2013 Panayiotis Lipiridis, MIT License. The SVG flags are copied into the build (`dist/assets/flags`) from the npm package, with its licence (`dist/assets/flags/LICENSE`), as upstream DatabaseEditor 3.7.0 bundles them.
