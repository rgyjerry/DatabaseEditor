// Whether the open save has edits that have not been exported yet.
// Upstream keeps this in its platform layer, shared with its Tauri desktop app; this app only
// needs the unsaved-changes flag. Only the user's own edits set it: the backend marks work the
// editor does by itself (automatic fixes on load) with `autoChange`, which doesn't count.
let saveDirty = false;

function setSaveDirty(value) {
    if (saveDirty === value) return;
    saveDirty = value;
    // The Mac app asks before quitting with unsaved edits; it needs to know about them.
    if (typeof window !== "undefined" && typeof window.f1DbDesktop?.setUnsavedChanges === "function") {
        window.f1DbDesktop.setUnsavedChanges(saveDirty);
    }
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

// In a browser, ask before the tab is closed or reloaded with unsaved edits. The Mac app asks
// in its main process instead (a page's beforeunload would silently block quitting there).
if (typeof window !== "undefined" && !window.f1DbDesktop) {
    window.addEventListener("beforeunload", (event) => {
        if (!saveDirty) return;
        event.preventDefault();
        event.returnValue = "";
    });
}
