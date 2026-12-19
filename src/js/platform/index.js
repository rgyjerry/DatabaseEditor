// Whether the open save has edits that have not been exported yet.
// Upstream keeps this in its platform layer, shared with its Tauri desktop app; this app only
// needs the unsaved-changes flag. Only the user's own edits set it: the backend marks work the
// editor does by itself (automatic fixes on load) with `autoChange`, which doesn't count.
let saveDirty = false;

function setSaveDirty(value) {
    saveDirty = value;
}

/** The open save has edits that have not been written/downloaded yet. */
export function markSaveDirty() {
    setSaveDirty(true);
}

export function markSaveClean() {
    setSaveDirty(false);
}

export function isSaveDirty() {
    return saveDirty;
}

// Ask before the page is closed or reloaded with unsaved edits. A browser shows its own prompt;
// in the Mac app this holds the unload back and the main process asks (will-prevent-unload).
if (typeof window !== "undefined") {
    window.addEventListener("beforeunload", (event) => {
        if (!saveDirty) return;
        event.preventDefault();
        event.returnValue = "";
    });
}
