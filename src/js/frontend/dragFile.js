// dragDrop.js
import { gamePill, editorPill, settingsPill, setSaveName, new_update_notifications, dismissNotification, confirmModal } from "./renderer.js";
import { saveHandleToRecents } from "./recentsManager.js";
import { Command } from "../backend/command.js";
import { isDesktopApp, readDesktopRecentFile, rememberDroppedDesktopFile } from "./desktopBridge.js";
import { markSaveClean, isSaveDirty } from "../platform/index.js";

let carAnalysisUtils = null;
export const dbWorker = new Worker(new URL('../backend/worker.js', import.meta.url));
let currentSaveSource = null;

const dropDiv = document.querySelector(".drop-div");
const statusCircle = document.getElementById("statusCircle");
const statusIcon = document.getElementById("statusIcon");
const statusTitle = document.getElementById("statusTitle");
const loadingSpinner = document.querySelector(".loading-spinner");
const statusDescText = document.getElementById("statusDescText");
const statusDescChoose = document.getElementById("statusDescChoose");
const reloadSaveOverlay = document.getElementById("reloadSaveOverlay");
const reloadSaveOverlayText = document.getElementById("reloadSaveOverlayText");
const body = document.querySelector("body");

export const handleDragEnter = (event) => {
    event.preventDefault();
    body.classList.add("drag-active");
};

export const handleDragOver = (event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
};

export const handleDragLeave = (event) => {
    event.preventDefault();
    body.classList.remove("drag-active");
};

export const handleDrop = async (event) => {
    event.preventDefault();
    body.classList.remove("drag-active");

    const item = event.dataTransfer.items[0];
    if (!item || item.kind !== 'file') return;

    // Both must be read synchronously: dataTransfer is emptied after the first await
    const file = item.getAsFile();
    const handlePromise = item.getAsFileSystemHandle ? item.getAsFileSystemHandle() : Promise.resolve(null);

    // Loading the save must not depend on the recents list (IndexedDB / File System Access can fail or hang)
    let desktopRecentId = null;
    try {
        desktopRecentId = await rememberDroppedDesktopFile(file);
    } catch (e) {
        console.error("Could not add the dropped file to Recents:", e);
    }
    processSaveFile(file, { desktopRecentId });

    try {
        const handle = await handlePromise;
        if (handle) {
            attachDroppedFileHandle(file, handle);
            await saveHandleToRecents(handle);
        }
    } catch (e) {
        console.error("Could not save file to recents:", e);
    }
};

// A file dropped anywhere else in the window would make it open the file itself; ignore it there
const isFileDrag = (event) => Array.from(event.dataTransfer?.types || []).includes("Files");
document.addEventListener("dragover", (event) => {
    if (isFileDrag(event)) event.preventDefault();
});
document.addEventListener("drop", (event) => {
    if (isFileDrag(event)) event.preventDefault();
});

dropDiv.addEventListener("dragenter", handleDragEnter);
dropDiv.addEventListener("dragover", handleDragOver);
dropDiv.addEventListener("dragleave", handleDragLeave);
dropDiv.addEventListener("drop", handleDrop);

const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// File handles of dropped saves arrive after loading has started (see handleDrop)
const droppedFileHandles = new WeakMap();

function attachDroppedFileHandle(file, handle) {
    droppedFileHandles.set(file, handle);
    if (currentSaveSource?.file === file && !currentSaveSource.fileHandle) {
        currentSaveSource.fileHandle = handle;
        updateReloadButtonVisibility();
    }
}

function sourceFromFile(file, options = {}) {
    const desktopRecentId = options.desktopRecentId || file?.desktopRecentId || null;
    const fileHandle = options.fileHandle || options.handle || droppedFileHandles.get(file) || null;

    return {
        name: file?.name || options.name || "save.sav",
        file,
        desktopRecentId,
        fileHandle
    };
}

function canReloadCurrentSave() {
    return !!(
        currentSaveSource?.desktopRecentId ||
        currentSaveSource?.fileHandle
    );
}

function updateReloadButtonVisibility() {
    const reloadButton = document.getElementById("reloadSaveButton");
    if (!reloadButton) return;

    reloadButton.classList.toggle("hidden", !canReloadCurrentSave());
    reloadButton.setAttribute("aria-disabled", canReloadCurrentSave() ? "false" : "true");
}

function setReloadOverlay(visible, text) {
    if (!reloadSaveOverlay) return;

    if (reloadSaveOverlayText && text) {
        reloadSaveOverlayText.textContent = text;
    }

    reloadSaveOverlay.classList.toggle("hidden", !visible);
}

/** @returns {Promise<boolean>} false if the user kept the open save */
export async function reloadCurrentSave() {
    if (!canReloadCurrentSave()) {
        throw new Error("No reloadable save file is currently loaded.");
    }

    if (isDesktopApp() && currentSaveSource.desktopRecentId) {
        const file = await readDesktopRecentFile(currentSaveSource.desktopRecentId);
        if (!file) {
            throw new Error("Could not read the current save file from disk.");
        }
        return processSaveFile(file, { desktopRecentId: currentSaveSource.desktopRecentId, isReload: true });
    }

    if (currentSaveSource.fileHandle) {
        const file = await currentSaveSource.fileHandle.getFile();
        return processSaveFile(file, { fileHandle: currentSaveSource.fileHandle, isReload: true });
    }

    throw new Error("No reloadable save file is currently loaded.");
}

function showSaveDate(isoDate) {
    const dateObj = new Date(isoDate);
    const day = dateObj.getDate();
    const month = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(dateObj);
    const year = dateObj.getFullYear();
    const completeDay = day + (day % 10 == 1 && day != 11 ? "st" : day % 10 == 2 && day != 12 ? "nd" : day % 10 == 3 && day != 13 ? "rd" : "th");

    document.querySelector("#dateDay").textContent = completeDay;
    document.querySelector("#dateMonth").textContent = month;
    document.querySelector("#dateYear").textContent = year;
}

/** Parses a .sav in the worker and makes it the active database. */
export function loadSaveIntoWorker(file) {
    return new Promise((resolve, reject) => {
        const handler = (msg) => {
            if (msg.data.command && msg.data.command !== "loadDB") return;
            if (msg.data.responseMessage === "Database loaded") {
                dbWorker.removeEventListener("message", handler);
                console.log("[Main Thread] Database loaded in Worker");
                showSaveDate(msg.data.content);
                resolve();
            } else if (msg.data.error) {
                dbWorker.removeEventListener("message", handler);
                console.error("[Main Thread] Error loading DB:", msg.data.error);
                reject(new Error(msg.data.error));
            }
        };
        dbWorker.addEventListener("message", handler);
        dbWorker.postMessage({ command: 'loadDB', data: { file: file } });
    });
}

/**
 * Asks before throwing away edits that haven't been exported.
 * @returns {Promise<boolean>} true when it is fine to go on
 */
export async function confirmDiscardUnsavedEdits(action = "open another save") {
    if (!isSaveDirty()) return true;
    return confirmModal({
        title: "Discard unsaved changes?",
        body: `The open save has edits that haven't been exported yet. If you ${action}, they are lost.`,
        confirmText: "Discard changes",
        cancelText: "Cancel"
    });
}

/**
 * Loads a save file into the editor.
 * @returns {Promise<boolean>} false if nothing was loaded (cancelled, wrong file or failed)
 */
export async function processSaveFile(file, options = {}) {
    if (!file) return false;
    const isReload = options.isReload === true;

    // --- Validaciones de archivo ---
    const extension = file.name.split('.').pop().toLowerCase();
    if (extension === "vdf") {
        console.error("File not supported");
        await reportLoadProblem(
            vdfHelpMessage(),
            "That's a Steam file, not a save. Look for a .sav file in the game's Saved folder."
        );
        return false;
    }
    if (extension !== "sav") {
        await reportLoadProblem("That isn't an F1 Manager save: choose a .sav file.");
        return false;
    }

    if (!await confirmDiscardUnsavedEdits(isReload ? "reload the save from disk" : "open another save")) {
        return false;
    }

    if (document.querySelector('.footer-notification.error.show')) {
        dismissNotification();
    }

    const nextSaveSource = sourceFromFile(file, options);
    const editorWasOpen = currentSaveSource !== null;

    if (isReload) {
        setReloadOverlay(true, `Reloading ${file.name}...`);
    } else {
        await updateStatusUI('loading');
    }

    try {
        // A short pause only so the loading state can be seen; the work itself takes well under a second
        await Promise.all([
            loadSaveIntoWorker(file),
            wait(isReload ? 150 : 500)
        ]);
    } catch (error) {
        console.error("Could not load the save:", error);
        if (isReload) {
            setReloadOverlay(false);
            throw error;
        }
        // The worker keeps the save that was open before, if any
        const reason = `Could not open ${file.name}: ${String(error?.message || error).replace(/^Error:\s*/, "")}`;
        if (editorWasOpen) {
            await updateStatusUI('success', { filename: currentSaveSource.name });
            new_update_notifications(reason, "error");
        } else {
            await updateStatusUI('failed', { reason });
        }
        return false;
    }

    setSaveName(file.name);
    markSaveClean();

    try {
        if (isReload) {
            setReloadOverlay(true, "Refreshing editor data...");
        } else {
            await updateStatusUI('success', { filename: file.name });
        }

        await wait(isReload ? 100 : 300);

        currentSaveSource = nextSaveSource;
        updateReloadButtonVisibility();
        editorPill.classList.remove("d-none");
        gamePill.classList.remove("d-none");
        settingsPill?.classList.remove("d-none");

        const command = new Command("saveSelected", {});
        command.execute();

        document.querySelector(".script-selector").classList.remove("hidden");
        document.querySelector(".footer").classList.remove("hidden");
    } finally {
        if (isReload) {
            setReloadOverlay(false);
        }
    }
    return true;
}


/** "File type not supported" with a link to the video on finding the save, built without HTML text. */
function vdfHelpMessage() {
    const link = document.createElement("a");
    link.href = "https://www.youtube.com/watch?v=w-USlPQxZm0";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "this video";
    const message = document.createDocumentFragment();
    message.append("File type not supported. See ", link, " to find your save file.");
    return message;
}

/**
 * Before a save is open the footer (and its messages) is hidden, so a problem is shown in the
 * status box instead; once a save is open it goes to the footer as usual.
 */
async function reportLoadProblem(footerMessage, statusText = footerMessage) {
    if (currentSaveSource !== null) {
        new_update_notifications(footerMessage, "error");
    } else {
        await updateStatusUI('failed', { reason: statusText });
    }
}

async function updateStatusUI(type, textConfig = {}) {
    statusIcon.classList.add("icon-scale-0");

    await wait(170);

    if (type === 'loading') {
        loadingSpinner.classList.add("show");
        statusCircle.classList.remove("success-mode");

        statusTitle.textContent = "Analyzing database...";
        statusDescText.textContent = "This may take a few seconds.";
        statusDescChoose.classList.add("d-none");

    } else if (type === 'success') {
        loadingSpinner.classList.remove("show");
        statusIcon.className = "bi bi-check-lg";
        statusIcon.classList.add("success-mode");
        statusCircle.classList.add("success-mode");

        statusTitle.textContent = "Save loaded successfully!";
        statusDescText.textContent = `${textConfig.filename}. `;
        statusDescChoose.classList.remove("d-none");

        await wait(50);
        statusIcon.classList.remove("icon-scale-0");
    } else if (type === 'failed') {
        loadingSpinner.classList.remove("show");
        statusIcon.className = "bi bi-folder2-open";
        statusCircle.classList.remove("success-mode");

        statusTitle.textContent = "Couldn't open that save";
        statusDescText.textContent = textConfig.reason ? `${textConfig.reason} ` : "";
        statusDescChoose.classList.remove("d-none");

        await wait(50);
        statusIcon.classList.remove("icon-scale-0");
    }
}
