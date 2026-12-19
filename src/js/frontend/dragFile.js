// dragDrop.js
import { gamePill, editorPill, settingsPill, setSaveName, new_update_notifications, setIsShowingNotification } from "./renderer.js";
import { saveHandleToRecents } from "./recentsManager.js";
import { Command } from "../backend/command.js";
import { isDesktopApp, readDesktopSaveFilePath, rememberDesktopFile } from "./desktopBridge.js";
import { markSaveClean } from "../platform/index.js";

let carAnalysisUtils = null;
export const dbWorker = new Worker(new URL('../backend/worker.js', import.meta.url));
let currentSaveSource = null;

const dropDiv = document.querySelector(".drop-div");
const statusCircle = document.getElementById("statusCircle");
const statusIcon = document.getElementById("statusIcon");
const statusTitle = document.getElementById("statusTitle");
const loadingSpinner = document.querySelector(".loading-spinner");
const statusDesc = document.getElementById("statusDesc");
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
    try {
        await rememberDesktopFile(file);
    } catch (e) {
        console.error("Could not remember the dropped file's path:", e);
    }
    processSaveFile(file);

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
    const desktopPath = options.desktopPath || options.path || file?.desktopPath || file?.path || null;
    const fileHandle = options.fileHandle || options.handle || droppedFileHandles.get(file) || null;

    return {
        name: file?.name || options.name || "save.sav",
        file,
        desktopPath,
        fileHandle
    };
}

function canReloadCurrentSave() {
    return !!(
        currentSaveSource?.desktopPath ||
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

export async function reloadCurrentSave() {
    if (!canReloadCurrentSave()) {
        throw new Error("No reloadable save file is currently loaded.");
    }

    if (isDesktopApp() && currentSaveSource.desktopPath) {
        const file = await readDesktopSaveFilePath(currentSaveSource.desktopPath);
        if (!file) {
            throw new Error("Could not read the current save file from disk.");
        }
        await processSaveFile(file, { desktopPath: currentSaveSource.desktopPath, isReload: true });
        return;
    }

    if (currentSaveSource.fileHandle) {
        const file = await currentSaveSource.fileHandle.getFile();
        await processSaveFile(file, { fileHandle: currentSaveSource.fileHandle, isReload: true });
        return;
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

export async function processSaveFile(file, options = {}) {
    if (!file) return;

    // --- Validaciones de archivo ---
    if (file.name.split('.').pop() === "vdf") {
        console.error("File not supported");
        new_update_notifications(
            'File type not supported. See <a href="https://www.youtube.com/watch?v=w-USlPQxZm0" target="_blank">this video</a> to find your save file.',
            "error"
        );
        return;
    } else if (file.name.split('.').pop() === "sav") {

        const footerNotification = document.querySelector('.footer-notification');
        if (footerNotification && footerNotification.classList.contains('error')) {
            footerNotification.classList.remove('show');
            setIsShowingNotification(false);
        }
        
        const nextSaveSource = sourceFromFile(file, options);
        const isReload = options.isReload === true;
        setSaveName(file.name);
        markSaveClean();

        // 1. Ponemos el icono en modo SPINNER
        if (isReload) {
            setReloadOverlay(true, `Reloading ${file.name}...`);
        } else {
            await updateStatusUI('loading');
        }

        // 2-3. Carga + Espera
        try {
            await Promise.all([
                loadSaveIntoWorker(file),
                wait(isReload ? 400 : 2000)
            ]);

            if (isReload) {
                setReloadOverlay(true, "Refreshing editor data...");
            } else {
                // 4. Ponemos el icono en modo CHECK VERDE
                await updateStatusUI('success', { filename: file.name });
            }

            // 5. Esperamos un momento extra
            await wait(isReload ? 250 : 1000);

            // 6. Finalmente mostramos el editor
            currentSaveSource = nextSaveSource;
            updateReloadButtonVisibility();
            editorPill.classList.remove("d-none");
            gamePill.classList.remove("d-none");
            settingsPill?.classList.remove("d-none");

            const command = new Command("saveSelected", {});
            command.execute();

            document.querySelector(".script-selector").classList.remove("hidden");
            document.querySelector(".footer").classList.remove("hidden");

        } catch (error) {
            console.error("Error en el proceso:", error);
            if (isReload) {
                throw error;
            }
        } finally {
            if (isReload) {
                setReloadOverlay(false);
            }
        }
    }
}


async function updateStatusUI(type, textConfig) {
    statusIcon.classList.add("icon-scale-0");
    
    await wait(170);

    if (type === 'loading') {
        loadingSpinner.classList.add("show");
        statusCircle.classList.remove("success-mode");
        
        statusTitle.textContent = "Analyzing database...";
        statusDesc.innerText = "This may take a few seconds.";
        
    } else if (type === 'success') {
        loadingSpinner.classList.remove("show");
        // Cambiar icono a Check y Colores
        statusIcon.className = "bi bi-check-lg"; // Volvemos a poner clase de icono
        statusIcon.classList.add("success-mode"); // Color verde al icono
        statusCircle.classList.add("success-mode"); // Fondo verde al circulo
        
        // Textos
        statusTitle.textContent = "Save loaded successfully!";
        statusDesc.innerText = textConfig.filename;

        await wait(50); 
        statusIcon.classList.remove("icon-scale-0");
    }
    
    
}
