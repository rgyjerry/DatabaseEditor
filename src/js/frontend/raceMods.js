// The "Race mods" page: switches for the realism mods in the game's own mods folder.
//
// It has nothing to do with a save, so it sits on top of the other pages instead of being one of
// them: opening it only adds a class to the body, and closing it takes the class away. The save
// pages, their lock and the Save changes button stay exactly as they were underneath.
//
// Everything on the page is made here, and only in the desktop app.

import { getRaceModsBridge } from "./desktopBridge.js";
import { confirmModal } from "./renderer.js";

const OPEN_CLASS = "race-mods-open";

const STATE_LABELS = { on: "On", off: "Off", changed: "Changed" };

// Messages for the answers the app can give. Each has a tone, a title and a text.
const PROBLEMS = {
  "set-missing": ["info", "No race mods are installed in the editor",
    "This page switches race mods on and off from a set of mod files kept on this Mac. There is no set yet. Add one, then choose Check again."],
  "set-damaged": ["error", "The mod set is damaged",
    "Nothing can be switched until the set is made again. The game's files haven't been touched."],
  "set-unknown-format": ["error", "This mod set is for another version of the editor",
    "The editor doesn't know this kind of set, so it won't use it. The game's files haven't been touched."],
  "game-not-found": ["info", "F1 Manager 2024 wasn't found",
    "It isn't in the usual CrossOver place. Choose the game's folder, the one that holds F1Manager24.exe. The editor will remember it."],
  "game-moved": ["info", "The game folder you chose isn't there any more",
    "Choose the F1 Manager 2024 folder again, the one that holds F1Manager24.exe."],
  "several-games": ["info", "There is more than one copy of F1 Manager 2024",
    "Choose the folder of the copy you play. The editor will remember it."],
  "mods-folder-unusable": ["error", "The game's mods folder can't be used",
    "Something named ~mods is there, but it is a link or a file, not an ordinary folder. Nothing has been changed."],
  "game-unreadable": ["error", "The game folder can't be read",
    "macOS may be blocking access to it, or its disk may not be connected. Nothing has been changed."],
  "game-running": ["warning", "F1 Manager 2024 is running",
    "Close the game before you apply changes. Your choices on this page are kept."],
  "game-check-failed": ["error", "The editor couldn't check whether the game is running",
    "Nothing will be changed until it can."],
  "busy": ["warning", "Another change is still being made",
    "Wait a moment, then choose Check again. The editor may be open twice."],
  "not-game-folder": ["error", "That isn't the F1 Manager 2024 folder",
    "Choose the folder that holds F1Manager24.exe. Nothing has been changed."],
  "folder-not-remembered": ["error", "The editor couldn't remember that folder",
    "Its own settings couldn't be written. The disk may be full."],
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
let status = null;
let outcome = null; // The result of the last action: { tone, title, text, files }
let working = false;
let parts = null;
let pillToRestore = null;
let focusedId = "";
const choices = new Map(); // Switches the user has set differently from the game folder

function element(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(className, text, onClick) {
  const node = element("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function problem(code, files = []) {
  const [tone, title, text] = PROBLEMS[code] ?? PROBLEMS.unexpected;
  return { tone, title, text, files: files.map((file) => file.name) };
}

const isOpen = () => document.body.classList.contains(OPEN_CLASS);

/* Opening and closing */

function openPage() {
  if (isOpen()) return;
  pillToRestore = document.querySelector(".scriptPills.active");
  pillToRestore?.classList.remove("active");
  document.body.classList.add(OPEN_CLASS);
  parts.toolbarButton.setAttribute("aria-pressed", "true");
  outcome = null;
  refresh();
}

// Going back to the page underneath also shows its toolbar button as active again.
function closePage({ goingBack = false } = {}) {
  if (!isOpen()) return;
  document.body.classList.remove(OPEN_CLASS);
  parts.toolbarButton.setAttribute("aria-pressed", "false");
  if (goingBack) pillToRestore?.classList.add("active");
  pillToRestore = null;
}

/* Talking to the app */

async function ask(action) {
  if (working) return null;
  working = true;
  render();
  try {
    const result = await action();
    const next = result?.status ?? result;
    if (next?.switches) status = next;
    return result;
  } catch (error) {
    console.error("Race mods:", error);
    outcome = problem("unexpected");
    return null;
  } finally {
    working = false;
    // A choice that now matches the folder is no longer a change.
    for (const { id, state } of status?.switches ?? []) {
      if (choices.has(id) && state === (choices.get(id) ? "on" : "off")) choices.delete(id);
    }
    render();
  }
}

function refresh() {
  return ask(() => bridge.getStatus());
}

function checkAgain() {
  outcome = null;
  return refresh();
}

function fileSentence(files, action, verb) {
  const names = files.filter((file) => file.action === action).map((file) => file.name);
  return names.length ? ` ${verb}: ${names.join(", ")}.` : "";
}

// Sends a request, and asks the user first if files the editor doesn't recognise are involved.
async function send(call, request, aboutCopies) {
  let result = await ask(() => call(request));
  while (result?.code === "confirm-unrecognised") {
    const agreed = await confirmModal({
      title: "Replace files the editor doesn't recognise?",
      body: "These files in the game's mods folder aren't the ones in your mod set. They may be a newer version you installed by hand."
        + fileSentence(result.files, "replace", "To be replaced")
        + fileSentence(result.files, "remove", "To be removed")
        + ` ${aboutCopies}`,
      confirmText: "Continue",
      cancelText: "Cancel",
    });
    if (!agreed) {
      outcome = { tone: "info", title: "Nothing was changed", text: "The files were left as they are.", files: [] };
      showOutcome();
      return null;
    }
    result = await ask(() => call({ ...request, replaceUnrecognised: true }));
  }
  return result;
}

// The message is at the top of the page, which may be scrolled out of sight.
function showOutcome() {
  render();
  parts.content.scrollTop = 0;
}

async function applyChanges() {
  const switches = Object.fromEntries(status.switches.map((item) => [item.id, wantedState(item)]));
  outcome = null;
  const result = await send(bridge.apply, { switches }, "The editor keeps a copy of them until the next change.");
  if (!result) return;
  if (result.ok) {
    outcome = { tone: "success", title: "Done", text: "The change takes effect the next time the game starts.", files: [] };
  } else if (!showsInStatus(result.code)) {
    outcome = problem(result.code, result.files);
  }
  showOutcome();
}

async function resolveInterrupted(putBack) {
  outcome = null;
  const result = await send(bridge.resolveInterrupted, { putBack }, "The editor won't keep a copy of them.");
  if (!result) return;
  if (result.ok) {
    outcome = putBack
      ? { tone: "success", title: "The previous files are back", text: "The switches show what is in the game folder now.", files: [] }
      : { tone: "success", title: "The current files were kept", text: "The switches show what is in the game folder now.", files: [] };
  } else if (!showsInStatus(result.code)) {
    outcome = problem(result.code, result.files);
  }
  showOutcome();
}

async function chooseGameFolder() {
  outcome = null;
  const result = await ask(() => bridge.chooseGameFolder());
  if (result && !result.ok && result.code !== "canceled") outcome = problem(result.code);
  if (result?.ok) choices.clear();
  showOutcome();
}

// Problems the status already explains don't need a second message.
function showsInStatus(code) {
  return code === status?.setProblem?.code
    || code === status?.gameProblem?.code
    || (code === "game-running" && status?.gameRunning === "yes")
    || (code === "game-check-failed" && status?.gameRunning === "unknown")
    || (code === "interrupted" && status?.interrupted)
    || (code === "busy" && status?.busy);
}

/* What the switches say */

// true, false, or null when the folder has neither and the user hasn't chosen yet.
function wantedState(item) {
  if (choices.has(item.id)) return choices.get(item.id);
  return item.state === "changed" ? null : item.state === "on";
}

function choose(item, value) {
  if (item.state === (value ? "on" : "off")) choices.delete(item.id);
  else choices.set(item.id, value);
  outcome = null;
  render();
}

function pendingText(item) {
  if (choices.has(item.id)) return choices.get(item.id) ? "Will be switched on" : "Will be switched off";
  return item.state === "changed" ? "Choose on or off" : "";
}

/* Drawing the page */

function message({ tone, title, text, files = [], detail = "" }, buttons = []) {
  const icons = { info: "bi-info-circle", warning: "bi-exclamation-circle", error: "bi-exclamation-triangle", success: "bi-check-circle" };
  const box = element("div", `race-mods-message ${tone}`);
  box.append(element("i", `bi ${icons[tone]}`));
  const body = element("div", "race-mods-message-body");
  body.append(element("div", "race-mods-message-title bold-font", title), element("div", "race-mods-message-text", text));
  if (detail) body.append(element("div", "race-mods-message-detail", detail));
  if (files.length) body.append(element("div", "race-mods-message-detail", files.join(", ")));
  if (buttons.length) {
    const row = element("div", "race-mods-message-buttons");
    row.append(...buttons);
    body.append(row);
  }
  box.append(body);
  return box;
}

function statusMessages() {
  const messages = [];
  const again = () => button("close-modal", "Check again", checkAgain);
  const choose = () => button("confirm-modal", "Choose game folder", chooseGameFolder);

  if (status.interrupted) {
    messages.push(message({
      tone: "warning",
      title: "The last change didn't finish",
      text: "The editor was closed, or failed, while it was changing the mod files. The switches show what is in the game folder now. "
        + "Put the previous files back, or keep the current ones and choose the switches again.",
    }, [
      button("confirm-modal", "Put previous files back", () => resolveInterrupted(true)),
      button("close-modal", "Keep current files", () => resolveInterrupted(false)),
    ]));
  }
  if (status.setProblem) {
    messages.push(message({ ...problem(status.setProblem.code), detail: status.setProblem.detail }, [again()]));
  }
  if (status.gameProblem) {
    const { code, chosen } = status.gameProblem;
    const canChoose = code === "game-not-found" || code === "several-games" || code === "game-unreadable";
    messages.push(message(problem(chosen ? "game-moved" : code), canChoose ? [choose(), again()] : [again()]));
  }
  if (status.busy) messages.push(message(problem("busy"), [again()]));
  if (!status.setProblem && !status.gameProblem) {
    if (status.gameRunning === "yes") messages.push(message(problem("game-running"), [again()]));
    if (status.gameRunning === "unknown") messages.push(message(problem("game-check-failed"), [again()]));
  }
  if (outcome) messages.push(message(outcome));
  return messages;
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
  input.disabled = working || status.interrupted || status.busy;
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
  const items = status.switches;
  const same = (values) => (values.every((value) => value === values[0]) ? values[0] : null);
  const state = items.some((item) => item.state === "changed") ? "changed" : same(items.map((item) => item.state)) ?? "some";
  const value = same(items.map(wantedState));
  return row({
    id: "raceModsToggle-everything",
    name: "Everything",
    description: "Switches all the race mods below on or off together.",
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
      outcome = null;
      render();
    },
  });
}

function switchRows() {
  return status.switches.map((item) => row({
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

function facts() {
  const list = element("div", "race-mods-facts");
  const fact = (title, text) => {
    const item = element("p");
    item.append(element("span", "bold-font", `${title} `), text);
    list.append(item);
  };
  fact("What has been raced.", "All five switched on together have been raced at Monza, Suzuka and Barcelona, with the changes to the game program "
    + "that are installed separately and that this page doesn't switch. How any other mix races is not known, though every mix should load safely.");
  fact("Your saves.", "Switching mods doesn't change your saves. If a race weekend is already under way, it may keep some values from before.");
  if (status.otherFiles.length) {
    fact("Other realism files.", `The game's mods folder also holds files this page doesn't manage, and leaves alone: ${status.otherFiles.join(", ")}.`);
  }

  const folder = element("p", "race-mods-folder");
  folder.append(element("span", "bold-font", "Game folder. "), element("span", "race-mods-path", status.gameDir));
  const change = button("race-mods-link", "Choose another", chooseGameFolder);
  change.disabled = working;
  folder.append(" ", change);
  list.append(folder);
  return list;
}

function renderActions(showSwitches) {
  parts.actions.classList.toggle("d-none", !showSwitches);
  if (!showSwitches) return;
  const undecided = status.switches.filter((item) => wantedState(item) === null);
  const count = choices.size;

  parts.summary.textContent = working ? "Working…"
    : undecided.length && count ? `Choose on or off for ${undecided.map((item) => item.name).join(" and ")} first`
      : count === 0 ? "No changes to apply"
        : `${count === 1 ? "1 change" : `${count} changes`} not applied yet`;
  parts.actions.classList.toggle("has-changes", count > 0);
  parts.discardButton.disabled = working || count === 0;
  parts.applyButton.disabled = working || count === 0 || undecided.length > 0
    || status.interrupted || status.busy || status.gameRunning !== "no";
}

function render() {
  if (!status) {
    parts.messages.replaceChildren(...(outcome ? [message(outcome)] : []));
    parts.actions.classList.add("d-none");
    return;
  }
  if (parts.page.contains(document.activeElement)) focusedId = document.activeElement.id;
  const showSwitches = status.switches.length > 0;
  parts.messages.replaceChildren(...statusMessages());
  parts.switches.replaceChildren(...(showSwitches ? [everythingRow(), ...switchRows()] : []));
  parts.facts.replaceChildren(...(showSwitches ? [facts()] : []));
  renderActions(showSwitches);
  // The rows are drawn afresh, so put the keyboard focus back where it was.
  // Switches can't take it while the app is working, so it waits for the next drawing.
  if (focusedId) document.getElementById(focusedId)?.focus();
  if (!working) focusedId = "";
}

function build() {
  const toolbarButton = button("race-mods-tool", "", () => (isOpen() ? closePage({ goingBack: true }) : openPage()));
  toolbarButton.id = "raceModsButton";
  toolbarButton.title = "Race mods";
  toolbarButton.setAttribute("aria-label", "Race mods");
  toolbarButton.setAttribute("aria-pressed", "false");
  toolbarButton.append(element("i", "bi bi-toggles"), element("span", "race-mods-tool-label bold-font caps", "Race mods"), element("span", "race-mods-tool-line"));
  document.querySelector(".tools-panel .gear-container").after(toolbarButton);

  const page = element("div");
  page.id = "race_mods";
  const top = element("div", "general-top-panel");
  top.append(element("div", "title bold-font", "Race mods"));
  const content = element("div", "race-mods-content");
  const intro = element("p", "race-mods-intro",
    "Switch the realism mods in F1 Manager 2024 on and off. Nothing changes until you choose Apply, and changes take effect the next time the game starts.");
  const messages = element("div", "race-mods-messages");
  messages.setAttribute("aria-live", "polite");
  const switches = element("div", "race-mods-switches");
  const factsHolder = element("div");
  content.append(intro, messages, switches, factsHolder);

  const actions = element("div", "race-mods-actions d-none");
  const summary = element("div", "race-mods-summary");
  const discardButton = button("close-modal", "Discard", () => {
    choices.clear();
    outcome = null;
    render();
  });
  const applyButton = button("confirm-modal", "Apply", applyChanges);
  applyButton.id = "raceModsApply";
  actions.append(summary, discardButton, applyButton);

  page.append(top, content, actions);
  document.querySelector(".main-panel").append(page);
  parts = { page, toolbarButton, content, messages, switches, facts: factsHolder, actions, summary, discardButton, applyButton };
}

if (bridge) {
  build();
  // Any other page, the start screen or a dropped save takes over from this one.
  document.querySelectorAll(".scriptPills, .toolbar-logo-and-title").forEach((link) => {
    link.addEventListener("click", () => closePage(), { capture: true });
  });
  document.addEventListener("drop", () => closePage(), { capture: true });
  // The folder, or the game, may have changed while the editor was in the background.
  window.addEventListener("focus", () => {
    if (isOpen() && !working) refresh();
  });
}
