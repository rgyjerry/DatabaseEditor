// What the Race mods and Interface pages share: both change files in the game's folder, so both need
// the same toolbar button, the same questions and the same answers when something is in the way.
//
// These pages have nothing to do with a save, so they sit on top of the other pages instead of being
// one of them: opening one only adds a class to the body, and closing it takes the class away. The save
// pages, their lock and the Save changes button stay exactly as they were underneath.

import { confirmModal } from "./renderer.js";

const OPEN_CLASS = "race-mods-open";

// Messages for the answers the app can give. Each has a tone, a title and a text. A page adds its own.
const SHARED_PROBLEMS = {
  "game-not-found": ["info", "F1 Manager 2024 wasn't found",
    "It isn't in the usual CrossOver place. Choose the game's folder, the one that holds F1Manager24.exe. The editor will remember it."],
  "game-moved": ["info", "The game folder you chose isn't there any more",
    "Choose the F1 Manager 2024 folder again, the one that holds F1Manager24.exe."],
  "several-games": ["info", "There is more than one copy of F1 Manager 2024",
    "Choose the folder of the copy you play. The editor will remember it."],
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
};

export function element(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function button(className, text, onClick) {
  const node = element("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

export function message({ tone, title, text, files = [], detail = "" }, buttons = []) {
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

function fileSentence(files, action, verb) {
  const names = files.filter((file) => file.action === action).map((file) => file.name);
  return names.length ? ` ${verb}: ${names.join(", ")}.` : "";
}

/* Opening and closing: one of these pages at a time */

const pages = [];
let openPage = null;
let pillToRestore = null;

function open(page) {
  if (openPage === page) return;
  if (openPage) showClosed(openPage);
  else {
    pillToRestore = document.querySelector(".scriptPills.active");
    pillToRestore?.classList.remove("active");
  }
  openPage = page;
  document.body.classList.add(OPEN_CLASS);
  page.parts.page.classList.add("open");
  page.parts.toolbarButton.setAttribute("aria-pressed", "true");
  page.checkAgain();
}

function showClosed(page) {
  page.parts.page.classList.remove("open");
  page.parts.toolbarButton.setAttribute("aria-pressed", "false");
}

// Going back to the page underneath also shows its toolbar button as active again.
function close({ goingBack = false } = {}) {
  if (!openPage) return;
  showClosed(openPage);
  openPage = null;
  document.body.classList.remove(OPEN_CLASS);
  if (goingBack) pillToRestore?.classList.add("active");
  pillToRestore = null;
}

function watchOtherPages() {
  // Any other page, the start screen or a dropped save takes over from these.
  document.querySelectorAll(".scriptPills, .toolbar-logo-and-title").forEach((link) => {
    link.addEventListener("click", () => close(), { capture: true });
  });
  document.addEventListener("drop", () => close(), { capture: true });
  // The folder, or the game, may have changed while the editor was in the background.
  window.addEventListener("focus", () => {
    if (openPage && !openPage.working) openPage.refresh();
  });
}

/**
 * Builds a page and its toolbar button, and returns what the page needs to draw itself.
 *
 * @param {object} options
 * @param {object} options.bridge      The app's side: getStatus, apply, resolveInterrupted, chooseGameFolder.
 * @param {string} options.pageId
 * @param {string} options.buttonId
 * @param {string} options.applyId
 * @param {string} options.name        The title, also on the toolbar button.
 * @param {string} options.icon        A Bootstrap icon.
 * @param {string} options.intro
 * @param {object} options.problems    The page's own messages, beside SHARED_PROBLEMS.
 * @param {object} options.texts       interrupted, unrecognised, done, putBack and kept.
 * @param {string} options.choicesClass
 * @param {(status) => boolean} options.canChoose     Whether there is anything to choose from.
 * @param {() => Node[]} options.drawChoices
 * @param {() => Node[]} options.drawFacts            What stands under the choices; the game folder is added.
 * @param {() => object} options.actions              summary, hasChanges, canApply and canDiscard.
 * @param {() => object} options.request              What Apply asks for.
 * @param {() => object | null} [options.warning]     A question to ask before Apply, for confirmModal.
 * @param {() => void} options.discard                Forgets the user's choices.
 * @param {(status, applied) => void} options.onStatus  After every answer, before the page is drawn.
 */
export function createGameSwitchPage(options) {
  const { bridge, texts } = options;
  const problems = { ...SHARED_PROBLEMS, ...options.problems };
  let outcome = null; // The result of the last action: { tone, title, text, files }
  let focusedId = "";

  const page = { status: null, working: false, parts: null, render, refresh, checkAgain, clearOutcome: () => { outcome = null; } };

  function problem(code, files = []) {
    const [tone, title, text] = problems[code] ?? problems.unexpected;
    return { tone, title, text, files: files.map((file) => file.name) };
  }

  /* Talking to the app */

  async function ask(action, { applying = false } = {}) {
    if (page.working) return null;
    page.working = true;
    render();
    try {
      const result = await action();
      const next = result?.status ?? result;
      if (next?.gameRunning) {
        page.status = next;
        options.onStatus(next, applying && result.ok === true);
      }
      return result;
    } catch (error) {
      console.error(`${options.name}:`, error);
      outcome = problem("unexpected");
      return null;
    } finally {
      page.working = false;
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

  // Sends a request, and asks the user first if files the editor doesn't recognise are involved.
  async function send(call, request, aboutCopies, asking) {
    let result = await ask(() => call(request), asking);
    while (result?.code === "confirm-unrecognised") {
      const agreed = await confirmModal({
        title: "Replace files the editor doesn't recognise?",
        body: texts.unrecognised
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
      result = await ask(() => call({ ...request, replaceUnrecognised: true }), asking);
    }
    return result;
  }

  // The message is at the top of the page, which may be scrolled out of sight.
  function showOutcome() {
    render();
    page.parts.content.scrollTop = 0;
  }

  function showResult(result, success) {
    if (!result) return;
    if (result.ok) outcome = { tone: "success", files: [], ...success };
    else if (!showsInStatus(result.code)) outcome = problem(result.code, result.files);
    showOutcome();
  }

  async function applyChanges() {
    const warning = options.warning?.();
    if (warning && !(await confirmModal(warning))) return;
    const request = options.request();
    outcome = null;
    showResult(await send(bridge.apply, request, "The editor keeps a copy of them until the next change.", { applying: true }), texts.done);
  }

  async function resolveInterrupted(putBack) {
    outcome = null;
    showResult(await send(bridge.resolveInterrupted, { putBack }, "The editor won't keep a copy of them."), putBack ? texts.putBack : texts.kept);
  }

  async function chooseGameFolder() {
    outcome = null;
    const result = await ask(() => bridge.chooseGameFolder());
    if (result && !result.ok && result.code !== "canceled") outcome = problem(result.code);
    if (result?.ok) options.discard();
    showOutcome();
  }

  // Problems the status already explains don't need a second message.
  function showsInStatus(code) {
    const { status } = page;
    return code === status?.setProblem?.code
      || code === status?.gameProblem?.code
      || (code === "game-running" && status?.gameRunning === "yes")
      || (code === "game-check-failed" && status?.gameRunning === "unknown")
      || (code === "interrupted" && status?.interrupted)
      || (code === "busy" && status?.busy);
  }

  /* Drawing the page */

  function statusMessages() {
    const { status } = page;
    const messages = [];
    const again = () => button("close-modal", "Check again", checkAgain);
    const choose = () => button("confirm-modal", "Choose game folder", chooseGameFolder);

    if (status.interrupted) {
      messages.push(message({ tone: "warning", title: "The last change didn't finish", text: texts.interrupted }, [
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

  function facts() {
    const list = element("div", "race-mods-facts");
    list.append(...options.drawFacts());
    const folder = element("p", "race-mods-folder");
    folder.append(element("span", "bold-font", "Game folder. "), element("span", "race-mods-path", page.status.gameDir));
    const change = button("race-mods-link", "Choose another", chooseGameFolder);
    change.disabled = page.working;
    folder.append(" ", change);
    list.append(folder);
    return list;
  }

  function renderActions(canChoose) {
    const { actions, summary, discardButton, applyButton } = page.parts;
    actions.classList.toggle("d-none", !canChoose);
    if (!canChoose) return;
    const now = options.actions();
    summary.textContent = page.working ? "Working…" : now.summary;
    actions.classList.toggle("has-changes", now.hasChanges);
    discardButton.disabled = page.working || !now.canDiscard;
    applyButton.disabled = page.working || !now.canApply
      || page.status.interrupted || page.status.busy || page.status.gameRunning !== "no";
  }

  function render() {
    const { parts, status } = page;
    if (!status) {
      parts.messages.replaceChildren(...(outcome ? [message(outcome)] : []));
      parts.actions.classList.add("d-none");
      return;
    }
    if (parts.page.contains(document.activeElement)) focusedId = document.activeElement.id;
    const canChoose = options.canChoose(status);
    parts.messages.replaceChildren(...statusMessages());
    parts.choices.replaceChildren(...(canChoose ? options.drawChoices() : []));
    parts.facts.replaceChildren(...(canChoose ? [facts()] : []));
    renderActions(canChoose);
    // The rows are drawn afresh, so put the keyboard focus back where it was.
    // Switches can't take it while the app is working, so it waits for the next drawing.
    if (focusedId) document.getElementById(focusedId)?.focus();
    if (!page.working) focusedId = "";
  }

  function build() {
    const toolbarButton = button("race-mods-tool", "", () => (openPage === page ? close({ goingBack: true }) : open(page)));
    toolbarButton.id = options.buttonId;
    toolbarButton.title = options.name;
    toolbarButton.setAttribute("aria-label", options.name);
    toolbarButton.setAttribute("aria-pressed", "false");
    toolbarButton.append(element("i", `bi ${options.icon}`), element("span", "race-mods-tool-label bold-font caps", options.name), element("span", "race-mods-tool-line"));
    [...document.querySelectorAll(".tools-panel :is(.gear-container, .race-mods-tool)")].at(-1).after(toolbarButton);

    const holder = element("div", "race-mods-page");
    holder.id = options.pageId;
    const top = element("div", "general-top-panel");
    top.append(element("div", "title bold-font", options.name));
    const content = element("div", "race-mods-content");
    const messages = element("div", "race-mods-messages");
    messages.setAttribute("aria-live", "polite");
    const choices = element("div", options.choicesClass);
    const factsHolder = element("div");
    content.append(element("p", "race-mods-intro", options.intro), messages, choices, factsHolder);

    const actions = element("div", "race-mods-actions d-none");
    const summary = element("div", "race-mods-summary");
    const discardButton = button("close-modal", "Discard", () => {
      options.discard();
      outcome = null;
      render();
    });
    const applyButton = button("confirm-modal", "Apply", applyChanges);
    applyButton.id = options.applyId;
    actions.append(summary, discardButton, applyButton);

    holder.append(top, content, actions);
    document.querySelector(".main-panel").append(holder);
    page.parts = { page: holder, toolbarButton, content, messages, choices, facts: factsHolder, actions, summary, discardButton, applyButton };
  }

  build();
  if (pages.push(page) === 1) watchOtherPages();
  return page;
}

/** A paragraph under the choices, with a title in bold. */
export function fact(title, text) {
  const item = element("p");
  item.append(element("span", "bold-font", `${title} `), text);
  return item;
}
