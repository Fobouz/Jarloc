const DATABASE = 'jarloc-batch-progress';
const STORE = 'checkpoints';
const VERSION = 1;

export async function checkpointId(file, locale) {
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return `${Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')}:${locale}`;
}

export function validateCheckpoint(record) {
    if (!record || record.version !== VERSION || !/^[a-f0-9]{64}:[a-z]{2,3}_[a-z0-9]{2,}$/.test(record.id)) throw new Error('Formato de progreso no válido');
    if (!record.files || typeof record.files !== 'object' || Array.isArray(record.files)) throw new Error('Archivos de progreso no válidos');
    const files = Object.create(null);
    for (const [path, values] of Object.entries(record.files)) {
        if (!/^assets\/[a-z0-9_.-]+\/lang\/en_us\.(json|lang)$/.test(path) || !values || Array.isArray(values) || typeof values !== 'object' || Object.values(values).some(value => typeof value !== 'string')) throw new Error('Contenido de progreso no válido');
        files[path] = Object.assign(Object.create(null), values);
    }
    // Explicit fields only: never persist API keys or other application state.
    return { version: VERSION, id: record.id, files };
}

async function openDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DATABASE, VERSION);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Cierra otras pestañas de Jarloc para abrir el guardado'));
    });
}

async function transaction(mode, action) {
    const db = await openDatabase();
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, mode);
            let result;
            tx.oncomplete = () => resolve(result);
            tx.onerror = () => reject(tx.error || new Error('No se pudo guardar el progreso'));
            tx.onabort = () => reject(tx.error || new Error('Guardado interrumpido'));
            const request = action(tx.objectStore(STORE));
            if (request) request.onsuccess = () => { result = request.result; };
        });
    } finally { db.close(); }
}

export async function loadCheckpoint(id) {
    const record = await transaction('readonly', store => store.get(id));
    return record ? validateCheckpoint(record).files : {};
}

export async function saveCheckpoint(id, files) {
    const record = validateCheckpoint({ version: VERSION, id, files });
    await transaction('readwrite', store => {
        const request = store.get(id);
        request.onsuccess = () => {
            try {
                const previous = request.result ? validateCheckpoint(request.result).files : {};
                for (const [path, values] of Object.entries(record.files)) {
                    const old = previous[path] || {};
                    if (Object.entries(values).some(([key, value]) => Object.hasOwn(old, key) && old[key] !== value)) { store.transaction.abort(); return; }
                    previous[path] = { ...old, ...values };
                }
                store.put({ version: VERSION, id, files: previous });
            } catch { store.transaction.abort(); }
        };
    });
}

export async function exportCheckpoints() {
    const entries = await transaction('readonly', store => store.getAll());
    return { version: VERSION, entries: entries.map(validateCheckpoint) };
}

export async function importCheckpoints(backup) {
    if (backup?.version !== VERSION || !Array.isArray(backup.entries) || backup.entries.length > 10000) throw new Error('Copia de progreso no válida');
    const records = backup.entries.map(validateCheckpoint);
    if (new Set(records.map(record => record.id)).size !== records.length) throw new Error('Copia con archivos duplicados');
    // Merge atomically. A conflict aborts the whole import rather than erasing saved work.
    await transaction('readwrite', store => {
        for (const record of records) {
            const request = store.get(record.id);
            request.onsuccess = () => {
                try {
                    const previous = request.result ? validateCheckpoint(request.result).files : {};
                    for (const [path, values] of Object.entries(record.files)) {
                        const old = previous[path] || {};
                        if (Object.entries(values).some(([key, value]) => Object.hasOwn(old, key) && old[key] !== value)) { store.transaction.abort(); return; }
                        previous[path] = { ...old, ...values };
                    }
                    store.put({ version: VERSION, id: record.id, files: previous });
                } catch { store.transaction.abort(); }
            };
        }
    });
    return records.length;
}
