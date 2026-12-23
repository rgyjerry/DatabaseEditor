// The "Interface" page: picks the look of the game's own interface (Paper, Pit wall or the game's own),
// and lets the editor take on the matching theme. Made only in the desktop app. What it shares with
// the Race mods page is in gameSwitchPage.js; the rules for the theme are in styleTheme.js.

import { getInterfaceStylesBridge } from "./desktopBridge.js";
import { createGameSwitchPage, element, fact } from "./gameSwitchPage.js";
import { followInstalledLook } from "./renderer.js";

const GAME_LOOK = { id: "game", name: "The game's own look", description: "The interface as F1 Manager 2024 comes, without either style." };

// This page's own messages for the answers the app can give: tone, title and text
const PROBLEMS = {
  "set-missing": ["info", "No interface styles are installed in the editor",
    "This page switches between looks from a set of style files kept on this Mac. There is no set yet. Add one, then choose Check again."],
  "set-damaged": ["error", "The style set is damaged",
    "Nothing can be switched until the set is made again. The game's files haven't been touched."],
  "set-unknown-format": ["error", "This style set is for another version of the editor",
    "The editor doesn't know this kind of set, so it won't use it. The game's files haven't been touched."],
  "mods-folder-unusable": ["error", "The game's folder for interface styles can't be used",
    "Something named ~Interface2025 is there, but it is a link or a file, not an ordinary folder. Nothing has been changed."],
  "not-ordinary-files": ["error", "Some style files can't be handled safely",
    "They are links or folders, or their names differ from the set's only in capitals. Take them out of the game's ~Interface2025 folder by hand. Nothing has been changed."],
  "folder-changed": ["warning", "The style folder changed in the meantime",
    "Something else changed the style files while the editor was preparing yours. Nothing has been changed. Look at the choice again, then apply."],
  "failed-put-back": ["error", "The change didn't work, so it was undone",
    "The style files are back as they were before. The disk may be full or read-only."],
  "failed-nothing-changed": ["error", "The change couldn't be made",
    "None of the style files were changed. The disk may be full or read-only."],
  "failed-not-put-back": ["error", "The change failed half-way and couldn't be undone yet",
    "The style files may be a mixture of old and new. Don't start the game until you have put the previous files back."],
  "backup-unreadable": ["error", "The copy of the previous files can't be read",
    "They can't be put back automatically. You can keep the current files and choose a look again."],
  "unexpected": ["error", "Something went wrong",
    "The page shows what is in the game folder now."],
};

const bridge = getInterfaceStylesBridge();
let page = null;
let choice = null; // The look the user has picked, if it differs from what is installed

/* What is installed, and what the user wants */

const looks = () => [...page.status.styles, GAME_LOOK];
const isInstalled = (id) => page.status.look === id;
const selected = () => choice ?? (page.status.look === "mixed" ? null : page.status.look);

function choose(id) {
  choice = isInstalled(id) ? null : id;
  page.clearOutcome();
  page.render();
}

// The installed style isn't quite the set's: another version, or a file is missing
const needsUpdate = () => !page.status.upToDate && page.status.styles.some((style) => isInstalled(style.id));

function stateOf(id) {
  if (!isInstalled(id)) return ["off", "Not installed"];
  if (page.status.upToDate) return ["on", "Installed"];
  return ["changed", page.status.unrecognisedFiles.length ? "Installed, changed" : "Installed, older"];
}

function noteFor(id) {
  if (!isInstalled(id) || page.status.upToDate) return "";
  return page.status.unrecognisedFiles.length
    ? "Some of its files aren't the ones in your style set. They may be newer. Apply replaces them, and asks first."
    : "Its files are from an earlier set, or some are missing. Apply brings it up to date.";
}

/* Drawing the page */

// A small drawing of a page in that look, made of plain boxes (race-mods.css)
function preview(id) {
  const box = element("div", `interface-preview ${id}`);
  box.setAttribute("aria-hidden", "true");
  const list = element("div", "interface-preview-list");
  list.append(...Array.from({ length: 5 }, () => element("span")));
  const table = element("div", "interface-preview-table");
  table.append(...Array.from({ length: 6 }, () => element("span")));
  box.append(element("div", "interface-preview-bar"), list, table);
  return box;
}

function lookRow({ id, name, description }) {
  const row = element("label", `race-mods-row interface-row ${selected() === id ? "selected" : ""}`);
  const text = element("div", "race-mods-row-text");
  text.append(element("div", "race-mods-row-name bold-font", name), element("div", "race-mods-row-description", description));
  const note = noteFor(id);
  if (note) text.append(element("div", "race-mods-row-note", note));

  const now = element("div", "race-mods-row-state");
  const [state, stateText] = stateOf(id);
  now.append(element("span", `race-mods-badge ${state}`, stateText));
  if (choice === id) now.append(element("div", "race-mods-pending", "Will be installed"));

  const input = element("input", "form-check-input");
  input.type = "radio";
  input.name = "interfaceLook";
  input.id = `interfaceLook-${id}`;
  input.setAttribute("aria-label", name);
  input.checked = selected() === id;
  input.disabled = page.working || page.status.interrupted || page.status.busy;
  input.addEventListener("change", () => choose(id));

  row.append(preview(id), text, now, input);
  return row;
}

function facts() {
  const { look, unrecognisedFiles } = page.status;
  return [
    ...(look === "mixed"
      ? [fact("In the game now.", "The game folder holds interface files of more than one look, or of a look the editor doesn't know. Choose one look and apply it.")]
      : []),
    fact("The editor's own look.", "The editor takes the theme of the look that is installed. You can pick another theme under Settings, Appearance; "
      + "it stays until you next choose Apply here. With the game's own look, the editor shows the theme you chose yourself."),
    fact("Your saves.", "Changing the look doesn't change your saves, the race mods or any other mod."),
    ...(unrecognisedFiles.length
      ? [fact("Files the editor doesn't recognise.", `${unrecognisedFiles.join(", ")}. The editor asks before it replaces or removes them.`)]
      : []),
  ];
}

function actions() {
  const update = choice === null && needsUpdate();
  const name = looks().find((look) => look.id === (choice ?? page.status.look))?.name;
  return {
    summary: choice === "game" ? "Go back to the game's own look: not applied yet"
      : choice ? `Change to ${name}: not applied yet`
        : update ? `${name} differs from your style set`
          : page.status.look === "mixed" ? "Choose a look first" : "No changes to apply",
    hasChanges: choice !== null || update,
    canDiscard: choice !== null,
    canApply: choice !== null || update,
  };
}

if (bridge) {
  page = createGameSwitchPage({
    bridge,
    pageId: "interface_styles",
    buttonId: "interfaceStylesButton",
    applyId: "interfaceStylesApply",
    name: "Interface",
    icon: "bi-window-sidebar",
    intro: "Choose the look of F1 Manager 2024's own pages. Nothing changes until you choose Apply, and the new look appears the next time the game starts.",
    problems: PROBLEMS,
    texts: {
      interrupted: "The editor was closed, or failed, while it was changing the style files. "
        + "Put the previous files back, or keep the current ones and choose a look again.",
      unrecognised: "These files in the game's ~Interface2025 folder aren't ones your style set knows. They may be a newer version you installed by hand.",
      done: { title: "Done", text: "The new look appears the next time the game starts. The editor follows it now." },
      putBack: { title: "The previous files are back", text: "The page shows what is in the game folder now." },
      kept: { title: "The current files were kept", text: "The page shows what is in the game folder now." },
    },
    choicesClass: "race-mods-switches interface-choices",
    canChoose: (status) => status.styles.length > 0,
    drawChoices: () => looks().map(lookRow),
    drawFacts: facts,
    actions,
    request: () => ({ look: selected() }),
    discard: () => { choice = null; },
    onStatus(status, applied) {
      if (applied || choice === status.look) choice = null;
      followInstalledLook(status.look, { applied });
    },
  });
  // At every start the editor takes the theme of the look that is in the game folder.
  page.refresh();
}
