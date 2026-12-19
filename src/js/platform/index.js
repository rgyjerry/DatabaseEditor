// Whether the open save has edits that have not been exported yet.
// Upstream keeps this in its platform layer, shared with its Tauri desktop app; this app only
// needs the unsaved-changes flag. Only the user's own edits set it: the backend marks work the
// editor does by itself (automatic fixes on load) with `autoChange`, which doesn't count.
let saveDirty = false;

/** The open save has edits that have not been written/downloaded yet. */
export function markSaveDirty() {
    saveDirty = true;
}

export function markSaveClean() {
    saveDirty = false;
}

export function isSaveDirty() {
    return saveDirty;
}
