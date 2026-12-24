// The "Race mods" page: switches for the realism mods in the game's own mods folder.
// Made only in the desktop app. What it shares with the Interface page is in gameSwitchPage.js.

import { getRaceModsBridge } from "./desktopBridge.js";
import { createGameSwitchPage, element, fact } from "./gameSwitchPage.js";

const STATE_LABELS = { on: "On", off: "Off", changed: "Changed" };

// This page's own messages for the answers the app can give: tone, title and text
const PROBLEMS = {
  "set-missing": ["info", "No race mods are installed in the editor",
    "This page switches race mods on and off from a set of mod files kept on this Mac. There is no set yet. Add one, then choose Check again."],
  "set-damaged": ["error", "The mod set is damaged",
    "Nothing can be switched until the set is made again. The game's files haven't been touched."],
  "set-unknown-format": ["error", "This mod set is for another version of the editor",
    "The editor doesn't know this kind of set, so it won't use it. The game's files haven't been touched."],
  "mods-folder-unusable": ["error", "The game's mods folder can't be used",
    "Something named ~mods is there, but it is a link or a file, not an ordinary folder. Nothing has been changed."],
  "not-ordinary-files": ["error", "Some mod files are links or folders",
    "The editor only handles ordinary files. Take these out of the game's mods folder by hand. Nothing has been changed."],
  "folder-changed": ["warning", "The mods folder changed in the meantime",
    "Something else changed the mod files while the editor was preparing yours. Nothing has been changed. Look at the switches again, then apply."],
  "failed-put-back": ["error", "The change didn't work, so it was undone",
    "The mod files are back as they were before. The disk may be full or read-only."],
  "failed-nothing-changed": ["error", "The change couldn't be made",
    "None of the mod files were changed. The disk may be full or read-only."],
  "failed-not-put-back": ["error", "The change failed half-way and couldn't be undone yet",
    "The mod files may be a mixture of old and new. Don't start the game until you have put the previous files back."],
  "backup-unreadable": ["error", "The copy of the previous files can't be read",
    "They can't be put back automatically. You can keep the current files and choose the switches again."],
  "unexpected": ["error", "Something went wrong",
    "The switches show what is in the game folder now."],
};

const bridge = getRaceModsBridge();
let page = null;
const choices = new Map(); // Switches the user has set differently from the game folder

/* What the switches say */

// true, false, or null when the folder has neither and the user hasn't chosen yet.
function wantedState(item) {
  if (choices.has(item.id)) return choices.get(item.id);
  return item.state === "changed" ? null : item.state === "on";
}

function choose(item, value) {
  if (item.state === (value ? "on" : "off")) choices.delete(item.id);
  else choices.set(item.id, value);
  page.clearOutcome();
  page.render();
}

function pendingText(item) {
  if (choices.has(item.id)) return choices.get(item.id) ? "Will be switched on" : "Will be switched off";
  return item.state === "changed" ? "Choose on or off" : "";
}

function toggle({ id, label, value, onChange }) {
  const holder = element("div", "form-check form-switch race-mods-toggle");
  const input = element("input", "form-check-input custom-toggle");
  input.type = "checkbox";
  input.id = id;
  input.setAttribute("role", "switch");
  input.setAttribute("aria-label", label);
  input.checked = value === true;
  input.indeterminate = value === null;
  input.disabled = page.working || page.status.interrupted || page.status.busy;
  input.addEventListener("change", () => onChange(input.checked));
  holder.append(input);
  return holder;
}

function row({ id, name, description, note, state, stateText, pending, value, onChange, className = "" }) {
  const box = element("div", `race-mods-row ${className}`);
  const text = element("div", "race-mods-row-text");
  text.append(element("div", "race-mods-row-name bold-font", name));
  text.append(element("div", "race-mods-row-description", description));
  if (note) text.append(element("div", "race-mods-row-note", note));

  const now = element("div", "race-mods-row-state");
  const line = element("div", "race-mods-now");
  line.append(element("span", "race-mods-now-label", "In the game: "), element("span", `race-mods-badge ${state}`, stateText));
  now.append(line);
  if (pending) now.append(element("div", "race-mods-pending", pending));

  box.append(text, now, toggle({ id, label: name, value, onChange }));
  return box;
}

function everythingRow() {
  const items = page.status.switches;
  const same = (values) => (values.every((value) => value === values[0]) ? values[0] : null);
  const state = items.some((item) => item.state === "changed") ? "changed" : same(items.map((item) => item.state)) ?? "some";
  const value = same(items.map(wantedState));
  return row({
    id: "raceModsToggle-everything",
    name: "All switches below",
    description: "Switches the race mods below on or off together. It doesn't switch the edits to the game's program, or the Incidents mod: those are installed separately.",
    state,
    stateText: { on: "All on", off: "All off", some: "Some on", changed: "Changed" }[state],
    value,
    className: "everything",
    onChange: () => {
      const next = value !== true;
      items.forEach((item) => {
        if (item.state === (next ? "on" : "off")) choices.delete(item.id);
        else choices.set(item.id, next);
      });
      page.clearOutcome();
      page.render();
    },
  });
}

function switchRows() {
  return page.status.switches.map((item) => row({
    id: `raceModsToggle-${item.id}`,
    name: item.name,
    description: item.description,
    note: item.state === "changed"
      ? `Some of its files are missing or aren't the ones in your mod set. ${item.note}`.trim()
      : item.note,
    state: item.state,
    stateText: STATE_LABELS[item.state],
    pending: pendingText(item),
    value: wantedState(item),
    onChange: (value) => choose(item, value),
  }));
}

// The switches the installed program needs that would be off after Apply
function missingForProgram() {
  const { program, switches } = page.status;
  return switches.filter((item) => program?.requires.includes(item.id) && wantedState(item) === false);
}

const inQuotes = (items) => items.map((item) => `“${item.name}”`).join(" and ");

function programWarning() {
  const missing = missingForProgram();
  if (!missing.length) return null;
  return {
    title: "The game's program needs these mods",
    body: `The installed program is “${page.status.program.name}”. It is made to run with ${inQuotes(missing)} on. ${page.status.program.note}`.trim(),
    confirmText: "Apply anyway",
    cancelText: "Cancel",
  };
}

function programFacts() {
  const { program } = page.status;
  if (!program) return [];
  if (!program.known) {
    return [fact("The game's program.", "It isn't one your mod set knows, so the editor can't tell which switches it needs.")];
  }
  const missing = missingForProgram();
  const text = [`“${program.name}” is installed.`, missing.length ? `It needs ${inQuotes(missing)} on.` : "", program.note].filter(Boolean).join(" ");
  const item = fact("The game's program.", text);
  item.classList.toggle("race-mods-program-warning", missing.length > 0);
  return [item];
}

function facts() {
  const { otherFiles } = page.status;
  return [
    ...programFacts(),
    fact("What has been raced.", "These changes have been raced in several mixes and at several tracks, together with the changes to the game program "
      + "that are installed separately and that this page doesn't switch. The complete set as it is now hasn't had a full race yet, though every mix should load safely."),
    fact("Your saves.", "Switching mods doesn't change your saves. If a race weekend is already under way, it may keep some values from before."),
    ...(otherFiles.length
      ? [fact("Other realism files.", `The game's mods folder also holds files this page doesn't manage, and leaves alone: ${otherFiles.join(", ")}.`)]
      : []),
  ];
}

function actions() {
  const undecided = page.status.switches.filter((item) => wantedState(item) === null);
  const count = choices.size;
  return {
    summary: undecided.length && count ? `Choose on or off for ${undecided.map((item) => item.name).join(" and ")} first`
      : count === 0 ? "No changes to apply"
        : `${count === 1 ? "1 change" : `${count} changes`} not applied yet`,
    hasChanges: count > 0,
    canDiscard: count > 0,
    canApply: count > 0 && undecided.length === 0,
  };
}

if (bridge) {
  page = createGameSwitchPage({
    bridge,
    pageId: "race_mods",
    buttonId: "raceModsButton",
    applyId: "raceModsApply",
    name: "Race mods",
    icon: "bi-toggles",
    intro: "Switch the realism mods in F1 Manager 2024 on and off. Nothing changes until you choose Apply, and changes take effect the next time the game starts.",
    problems: PROBLEMS,
    texts: {
      interrupted: "The editor was closed, or failed, while it was changing the mod files. The switches show what is in the game folder now. "
        + "Put the previous files back, or keep the current ones and choose the switches again.",
      unrecognised: "These files in the game's mods folder aren't the ones in your mod set. They may be a newer version you installed by hand.",
      done: { title: "Done", text: "The change takes effect the next time the game starts." },
      putBack: { title: "The previous files are back", text: "The switches show what is in the game folder now." },
      kept: { title: "The current files were kept", text: "The switches show what is in the game folder now." },
    },
    choicesClass: "race-mods-switches",
    canChoose: (status) => status.switches.length > 0,
    drawChoices: () => [everythingRow(), ...switchRows()],
    drawFacts: facts,
    actions,
    request: () => ({ switches: Object.fromEntries(page.status.switches.map((item) => [item.id, wantedState(item)])) }),
    warning: programWarning,
    discard: () => choices.clear(),
    onStatus(status) {
      // A choice that now matches the folder is no longer a change.
      for (const { id, state } of status.switches) {
        if (choices.has(id) && state === (choices.get(id) ? "on" : "off")) choices.delete(id);
      }
    },
  });
}
