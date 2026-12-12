import { localeFor } from '../locales.js';
import { validateVariables } from '../../utils/tokenizer.js';
import { hasInstructionResidue } from '../translators/hymt2Experimental.js';

// Independent database: never migrate or overwrite recovery checkpoints.
const DATABASE = 'jarloc-translation-memory';
const STORE = 'units';
const VERSION = 1;
const LIMIT = 20000;
const MAX_TEXT = 65536;
const digest = async text => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), byte => byte.toString(16).padStart(2, '0')).join('');

export function validMemoryText(source, value) {
    if (typeof value !== 'string' || value.length > MAX_TEXT || (source.trim() && !value.trim())) return false;
    if (!source.trim()) return value === source;
    if (hasInstructionResidue(source, value)) return false;
    try {
        validateVariables(source, value);
        // Conservative: preserve the sequence of newline types and backslashes.
        return JSON.stringify(source.match(/\r\n|\n|\r|\\/g)) === JSON.stringify(value.match(/\r\n|\n|\r|\\/g));
    } catch { return false; }
}

export async function memoryIdentity(context, keyPath, source) {
    return digest(JSON.stringify([VERSION, context.resource, context.format, context.sourceLocale, context.locale, keyPath, source]));
}

async function database() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DATABASE, VERSION);
        request.onupgradeneeded = () => {
            const store = request.result.createObjectStore(STORE, { keyPath: 'id' });
            store.createIndex('savedAt', 'savedAt');
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('La memoria de traducciones está ocupada en otra pestaña.'));
    });
}

async function transaction(mode, action) {
    const db = await database();
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, mode);
            let result;
            tx.oncomplete = () => resolve(result);
            tx.onerror = tx.onabort = () => reject(tx.error || new Error('No se pudo acceder a la memoria de traducciones.'));
            action(tx.objectStore(STORE), value => { result = value; });
        });
    } finally { db.close(); }
}

export const memoryStore = {
    read: ids => transaction('readonly', (store, done) => {
        const values = new Map();
        for (const id of ids) {
            const request = store.get(id);
            request.onsuccess = () => { if (request.result) values.set(id, request.result); };
        }
        done(values);
    }),
    write: records => transaction('readwrite', store => {
        // A bounded FIFO cache. Checkpoints remain the durable recovery source.
        for (const record of records.slice(-LIMIT)) store.put(record);
        const count = store.count();
        count.onsuccess = () => {
            let excess = count.result - LIMIT;
            if (excess <= 0) return;
            const cursor = store.index('savedAt').openCursor();
            cursor.onsuccess = () => {
                if (cursor.result && excess-- > 0) { cursor.result.delete(); cursor.result.continue(); }
            };
        };
    }),
    clear: () => transaction('readwrite', store => { store.clear(); }),
    count: () => transaction('readonly', (store, done) => { store.count().onsuccess = event => done(event.target.result); })
};

// Resolve all hashes/reads once per document; preserve typed object/array paths.
export async function openTranslationMemory(source, { resource, format, lang, sourceLocale = 'en_us', store = memoryStore, onError = () => {} }) {
    const context = { resource, format, sourceLocale, locale: localeFor(lang) };
    if (!resource || !format) throw new Error('Contexto de memoria incompleto.');
    const units = new Map();
    const visit = (value, path = []) => {
        if (typeof value === 'string' && value.length <= MAX_TEXT) units.set(JSON.stringify(path), { keyPath: path, source: value });
        else if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) visit(child, [...path, Array.isArray(value) ? Number(key) : key]);
    };
    visit(source);
    let warned = false;
    const warn = error => { if (!warned) { warned = true; onError(error); } };
    const disabled = { get: () => undefined, accept: async () => {}, acceptMany: async () => {}, units: 0 };
    try { await Promise.all([...units.values()].map(async unit => { unit.id = await memoryIdentity(context, unit.keyPath, unit.source); })); }
    catch (error) { warn(error); return disabled; }
    let records = new Map();
    try { records = await store.read([...units.values()].map(unit => unit.id)); } catch (error) { warn(error); }
    try {
        for (const unit of units.values()) {
            const record = records.get(unit.id);
            if (record?.version === VERSION && record.source === unit.source && record.resource === resource && record.format === format &&
                record.sourceLocale === sourceLocale && record.locale === context.locale && JSON.stringify(record.keyPath) === JSON.stringify(unit.keyPath) &&
                validMemoryText(unit.source, record.value) && record.value !== unit.source &&
                record.checksum === await digest(JSON.stringify([unit.id, record.value]))) unit.value = record.value;
        }
    } catch (error) { warn(error); return disabled; }
    const get = path => units.get(JSON.stringify(path))?.value;
    const acceptMany = async entries => {
        try {
            const records = [];
            for (const [path, value] of entries) {
                const unit = units.get(JSON.stringify(path));
                if (!unit || value === unit.value || value === unit.source || !validMemoryText(unit.source, value)) continue;
                // Explicit fields only: no provider configuration, URLs or credentials.
                records.push({ version: VERSION, id: unit.id, ...context, keyPath: unit.keyPath, source: unit.source, value,
                    checksum: await digest(JSON.stringify([unit.id, value])), savedAt: Date.now() });
            }
            if (records.length) {
                await store.write(records);
                for (const record of records) units.get(JSON.stringify(record.keyPath)).value = record.value;
            }
        } catch (error) { warn(error); }
    };
    return { get, accept: (path, value) => acceptMany([[path, value]]), acceptMany, units: units.size };
}
