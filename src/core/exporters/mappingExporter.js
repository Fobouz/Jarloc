import { validateTranslationShape } from '../translation/integrity.js';
import { validateVariables } from '../../utils/tokenizer.js';
import { localeFor } from '../locales.js';

/**
 * Generates the jarloc-mapping.json object structure.
 * 
 * @param {Object} translationsMap - Map of file paths to their translation content (JSON string or object).
 * @param {string} targetLang - The target language code (e.g., 'es_es').
 * @param {Object} metadata - Additional metadata for the mapping file.
 * @param {Object} questSources - Original extracted quest text, indexed by resource path.
 * @returns {Object} The complete mapping JSON object.
 */
export function generateMappingJson(translationsMap, targetLang, metadata = {}, questSources = {}) {
    const mapping = {
        meta: {
            version: "1.0",
            target_lang: localeFor(targetLang),
            generated_at: Date.now(),
            ...metadata
        },
        mappings: {}
    };

    const questMappings = {};
    for (const [path, content] of Object.entries(translationsMap)) {
        if (content === null || content === undefined || content === '') throw new Error(`Mod JarLoc: contenido vacio en ${path}`);

        let parsedContent;
        try {
            parsedContent = typeof content === 'string' ? JSON.parse(content) : content;
        } catch (e) {
            console.warn(`Failed to parse content for ${path}`, e);
            throw new Error(`Mod JarLoc: JSON invalido en ${path}: ${e.message}`);
        }

        // Handle different content structures based on file type or processor output
        // The translation object usually comes from useTranslation hook which might wrap it
        const translations = parsedContent;
        if (!translations || Array.isArray(translations) || typeof translations !== "object") throw new Error(`Mod JarLoc: estructura no soportada en ${path}`);

        // We need to flatten or organize these translations into the mapping.
        // For .class files (hardcoded strings), the key is the original string.
        // For .json/.lang files, the key is the translation key.

        // Strategy:
        // If it's a .class file, we assume the keys are the original strings (or hashes in future).
        // If it's a lang file, we might want to keep the key structure if the runtime mod supports it,
        // but for now, the "Runtime Bridge" focuses on hardcoded strings mainly.
        // However, to be a "Universal" solution, we should include everything.

        // For now, we simply merge all key-value pairs.
        // In the future, we might want to namespace them by file or mod ID if available.

        for (const [key, value] of Object.entries(translations)) {
            // Modern FTB descriptions are arrays of individual rendered lines.
            // Keep each line separate; joining them changes FTB's text lookup.
            if (Array.isArray(value) && Object.hasOwn(questSources, path)) {
                for (let index = 0; index < value.length; index++) {
                    if (typeof value[index] !== 'string') throw new Error('Mod JarLoc: descripción de misión no textual');
                    const lineKey = `${key}[${index}]`;
                    if (Object.hasOwn(translations, lineKey) || Object.hasOwn(mapping.mappings, lineKey)) throw new Error('Mod JarLoc: colisión de línea de misión ' + lineKey);
                    Object.defineProperty(mapping.mappings, lineKey, { value: value[index], enumerable: true, writable: true, configurable: true });
                }
                continue;
            }
            if (typeof value !== 'string') throw new Error('Mod JarLoc: valor no textual en ' + path + ':' + key);
            if (Object.hasOwn(mapping.mappings, key) && mapping.mappings[key] !== value) throw new Error('Mod JarLoc: colision de clave ' + key);
            Object.defineProperty(mapping.mappings, key, { value, enumerable: true, writable: true, configurable: true });
        }

        // Quest IDs are synthetic; FTB's text parser receives the original text instead.
        // Keep these aliases separate so they apply only to quest rendering.
        if (Object.hasOwn(questSources, path)) {
            const source = typeof questSources[path] === 'string' ? JSON.parse(questSources[path]) : questSources[path];
            validateTranslationShape(source, translations);
            for (const [key, original] of Object.entries(source)) {
                const translated = translations[key];
                const originals = Array.isArray(original) ? original : [original];
                const values = Array.isArray(original) ? translated : [translated];
                for (let index = 0; index < originals.length; index++) {
                    const text = originals[index], value = values[index];
                    if (typeof text !== 'string' || typeof value !== 'string') throw new Error(`Mod JarLoc: texto de misión no compatible en ${path}:${key}`);
                    validateVariables(text, value);
                    if (!text || !value || text === value) continue;
                    if (Object.hasOwn(questMappings, text) && questMappings[text] !== value) throw new Error('Mod JarLoc: traducciones de misión incompatibles para el mismo texto');
                    Object.defineProperty(questMappings, text, { value, enumerable: true, writable: true, configurable: true });
                }
            }
        }
    }

    if (Object.keys(questMappings).length) mapping.quest_mappings = questMappings;

    return mapping;
}
