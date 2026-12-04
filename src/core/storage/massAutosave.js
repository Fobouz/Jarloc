// Keep the existing localStorage shape; IndexedDB checkpoints are independent.
export function saveMassProgress(storage, translations, now = Date.now()) {
    storage.setItem('jarloc_autosave', JSON.stringify(translations));
    storage.setItem('jarloc_autosave_time', String(now));
}
