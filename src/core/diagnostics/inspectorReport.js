import { localeFor } from '../locales.js';
import { validateVariables } from '../../utils/tokenizer.js';

const ROOT_KEYS = ['schema', 'minecraft', 'loader', 'locale', 'entries', 'truncated'];
const ENTRY_KEYS = {
    'quest-text': ['kind', 'source', 'hits'],
    'missing-key': ['kind', 'key', 'source', 'hits'],
};

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const exactKeys = (value, keys) => {
    const ownKeys = Reflect.ownKeys(value);
    if (ownKeys.some(key => typeof key !== 'string')) return false;
    const actual = ownKeys.sort();
    return actual.length === keys.length && actual.every((key, index) => key === [...keys].sort()[index]);
};
const own = (object, key) => Object.hasOwn(object, key);
const set = (object, key, value) => Object.defineProperty(object, key, {
    value, enumerable: true, configurable: true, writable: true,
});

export function parseInspectorReport(input) {
    let report = input;
    if (typeof input === 'string') {
        try { report = JSON.parse(input); }
        catch { throw new Error('Informe del inspector JSON no válido.'); }
    }
    if (!isRecord(report) || !exactKeys(report, ROOT_KEYS)) throw new Error('Estructura del informe no válida.');
    const supported = (report.loader === 'forge' && report.minecraft === '1.20.1')
        || (report.loader === 'fabric' && ['1.20.1', '1.21.1'].includes(report.minecraft))
        || (report.loader === 'neoforge' && report.minecraft === '1.21.1');
    if (report.schema !== 'jarloc-inspector-v1' || !supported) {
        throw new Error('Formato del informe, versión de Minecraft o cargador no compatible.');
    }
    if (typeof report.locale !== 'string' || !/^[a-z]{2,3}_[a-z0-9]{2,}$/.test(report.locale)) throw new Error('Idioma no válido.');
    try {
        if (localeFor(report.locale) !== report.locale) throw new Error();
    } catch { throw new Error('Idioma no válido.'); }
    if (!Array.isArray(report.entries) || report.entries.length > 500 || typeof report.truncated !== 'boolean') {
        throw new Error('Entradas o indicador truncated no válidos.');
    }
    const seen = new Set();
    const entries = report.entries.map(entry => {
        if (!isRecord(entry) || !ENTRY_KEYS[entry.kind] || !exactKeys(entry, ENTRY_KEYS[entry.kind])) {
            throw new Error('Entrada del informe no válida.');
        }
        if (typeof entry.source !== 'string' || entry.source.length > 4096) throw new Error('source no válido.');
        if (entry.kind === 'missing-key' && (typeof entry.key !== 'string' || entry.key.length > 4096)) throw new Error('key no válida.');
        if (!Number.isInteger(entry.hits) || entry.hits < 1 || entry.hits > 2147483647) throw new Error('hits no válido.');
        const identity = JSON.stringify([entry.kind, entry.key ?? null, entry.source]);
        if (seen.has(identity)) throw new Error('Entrada duplicada.');
        seen.add(identity);
        return { ...entry };
    });
    return { schema: report.schema, minecraft: report.minecraft, loader: report.loader, locale: report.locale, entries, truncated: report.truncated };
}

export function inspectorQuestSource(report) {
    const validated = parseInspectorReport(report);
    const result = {};
    const sources = new Set();
    let index = 0;
    for (const entry of validated.entries) {
        if (entry.kind !== 'quest-text' || !entry.source.trim() || sources.has(entry.source)) continue;
        sources.add(entry.source);
        set(result, `q${index++}`, entry.source);
    }
    return result;
}

const copyStringMap = (value, name) => {
    if (!isRecord(value)) throw new Error(`${name} debe ser un objeto.`);
    if (Reflect.ownKeys(value).some(key => typeof key !== 'string')) throw new Error(`${name} debe usar claves de texto.`);
    const copy = {};
    for (const key of Object.keys(value)) {
        if (typeof value[key] !== 'string') throw new Error(`${name} solo puede contener textos.`);
        set(copy, key, value[key]);
    }
    return copy;
};

export function createInspectorDictionary(report, translations, existing = null) {
    const validated = parseInspectorReport(report);
    const source = inspectorQuestSource(validated);
    if (!isRecord(translations) || Object.keys(translations).length !== Object.keys(source).length ||
        Object.keys(source).some(key => !own(translations, key) || typeof translations[key] !== 'string')) {
        throw new Error('Las traducciones no coinciden con las fuentes del informe.');
    }
    const questAliases = {};
    for (const [id, original] of Object.entries(source)) {
        const translated = translations[id];
        if (!translated.trim()) throw new Error(`La traducción de ${id} está vacía.`);
        validateVariables(original, translated);
        if (translated !== original) set(questAliases, original, translated);
    }

    let mappings = {};
    let questMappings = {};
    if (existing !== null) {
        if (!isRecord(existing) || !isRecord(existing.meta) || typeof existing.meta.target_lang !== 'string') {
            throw new Error('El diccionario existente no tiene idioma de destino.');
        }
        let existingLocale;
        try { existingLocale = localeFor(existing.meta.target_lang); }
        catch { throw new Error('Idioma del diccionario existente no válido.'); }
        if (existingLocale !== localeFor(validated.locale)) throw new Error('El idioma del diccionario existente no coincide.');
        mappings = copyStringMap(existing.mappings, 'mappings');
        questMappings = copyStringMap(own(existing, 'quest_mappings') ? existing.quest_mappings : {}, 'quest_mappings');
    }
    for (const [key, value] of Object.entries(questAliases)) {
        if (own(questMappings, key) && questMappings[key] !== value) throw new Error(`Conflicto de traducción existente para ${key}.`);
        if (!own(questMappings, key) && own(mappings, key) && mappings[key] !== value) throw new Error(`Conflicto de traducción existente para ${key}.`);
        set(questMappings, key, value);
    }
    return {
        meta: { version: '1.0', target_lang: localeFor(validated.locale), generated_at: Date.now() },
        mappings,
        quest_mappings: questMappings,
    };
}
