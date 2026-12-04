import { checkpointId, loadCheckpoint, saveCheckpoint } from './batchProgressStore.js';

// Reuse the existing transactional store, under a content-derived document identity.
// Never include server credentials or addresses in the persisted record.
const path = 'assets/jarloc_document/lang/en_us.json';
const durable = async operation => {
    try { return await operation(); }
    catch (error) { throw Object.assign(error instanceof Error ? error : new Error(String(error)), { checkpointFailure: true }); }
};
export async function openDocumentProgress(content, resource, model, lang) {
    const locale = lang.toLowerCase() === 'es' ? 'es_es' : lang.toLowerCase();
    const identity = new Blob([JSON.stringify(['hymt2-document-v1', resource, model, JSON.parse(content)])]);
    const id = await checkpointId(identity, locale);
    const files = await durable(() => loadCheckpoint(id));
    const values = files[path] || Object.create(null);
    return {
        get: keyPath => values[JSON.stringify(keyPath)],
        async accept(keyPath, value) {
            const key = JSON.stringify(keyPath);
            if (Object.hasOwn(values, key) && values[key] === value) return;
            await durable(() => saveCheckpoint(id, { [path]: { [key]: value } }));
            Object.defineProperty(values, key, { value, enumerable: true, configurable: true, writable: true });
        }
    };
}
