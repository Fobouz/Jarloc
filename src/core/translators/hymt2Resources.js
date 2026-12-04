import JSZip from 'jszip';
import { parseJSON } from '../parsers/jsonParser.js';
import { parseLang, stringifyLang } from '../parsers/langParser.js';
import { extractPatchouliStrings, applyPatchouliTranslations } from '../processors/patchouliProcessor.js';
import { translatedResourcePath } from '../exporters/resourcePaths.js';
import { validateTranslationShape } from '../translation/integrity.js';
import { guideMEPath, extractGuideMEStrings, applyGuideMETranslations } from '../processors/guideME.js';

function rejectDuplicateJSONKeys(content) {
    const stack = [];
    for (let i = 0; i < content.length; i++) {
        if (content[i] === '{') stack.push(new Set());
        else if (content[i] === '[') stack.push(null);
        else if (content[i] === '}' || content[i] === ']') stack.pop();
        else if (content[i] === '"') {
            const start = i++;
            while (i < content.length && content[i] !== '"') { if (content[i] === '\\') i++; i++; }
            const key = JSON.parse(content.slice(start, i + 1));
            let next = i + 1;
            while (/\s/.test(content[next] || 'x')) next++;
            if (content[next] === ':') {
                const keys = stack.at(-1);
                if (!keys || keys.has(key)) throw new Error('Duplicate JSON key; refusing silent loss');
                keys.add(key);
            }
        }
    }
}

export function parseHyMT2JSON(content) {
    const parsed = JSON.parse(content);
    rejectDuplicateJSONKeys(content);
    return parsed;
}

function validatePatchouliUntranslated(original, rebuilt, translations, currentPath = '') {
    if (Array.isArray(original)) original.forEach((value, index) => validatePatchouliUntranslated(value, rebuilt[index], translations, `${currentPath}[${index}]`));
    else if (original && typeof original === 'object') {
        for (const [key, value] of Object.entries(original)) {
            if (['.', '[', ']'].some(character => key.includes(character))) throw new Error('Ambiguous Patchouli key path');
            validatePatchouliUntranslated(value, rebuilt[key], translations, currentPath ? `${currentPath}.${key}` : key);
        }
    } else if (!Object.hasOwn(translations, currentPath) && original !== rebuilt) throw new Error('Nontranslatable Patchouli field changed');
}

export function validateHyMT2ResourceInput(resourcePath, content) {
    if (guideMEPath(resourcePath)) return { source: extractGuideMEStrings(content), original: content, guide: true };
    const patchouli = resourcePath.includes('/patchouli_books/');
    const lang = resourcePath.endsWith('.lang');
    if (lang) {
        const keys = new Set();
        for (const line of content.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) continue;
            const separator = trimmed.indexOf('=');
            if (separator < 0) throw new Error('Unsupported LANG line; refusing silent loss');
            const key = trimmed.slice(0, separator).trim();
            if (keys.has(key) || key === '__proto__') throw new Error('Unsupported or duplicate LANG key');
            keys.add(key);
        }
    }
    const original = lang ? parseLang(content) : parseJSON(content);
    if (!original || typeof original !== 'object') throw new Error('Invalid resource');
    if (!lang) rejectDuplicateJSONKeys(content);
    const source = patchouli ? extractPatchouliStrings(original) : original;
    if (patchouli) validatePatchouliUntranslated(original, original, source);
    return { source, original, patchouli, lang };
}

export async function translateHyMT2Resource(resourcePath, content, translator, { signal, onRecord = () => {} } = {}) {
    const { source, original, patchouli, lang, guide } = validateHyMT2ResourceInput(resourcePath, content);
    const records = [];
    const visit = async (value, path) => {
        signal?.throwIfAborted();
        if (typeof value === 'string') {
            if (!value.trim()) return value;
            const result = await translator.translate(value, { signal });
            signal?.throwIfAborted();
            const record = { resourcePath, key: path.join('.'), source: value, ...result };
            records.push(record);
            await onRecord(record);
            return result.text;
        }
        if (Array.isArray(value)) {
            const output = [];
            for (const [index, child] of value.entries()) output.push(await visit(child, [...path, index]));
            return output;
        }
        if (value && typeof value === 'object') {
            const entries = [];
            for (const [key, child] of Object.entries(value)) entries.push([key, await visit(child, [...path, key])]);
            return Object.fromEntries(entries);
        }
        return value;
    };
    const translated = await visit(source, []);
    validateTranslationShape(source, translated);
    if (guide) return { path: translatedResourcePath(resourcePath, 'es_es'), content: applyGuideMETranslations(original, translated), records };
    const reconstructed = patchouli ? applyPatchouliTranslations(original, translated) : translated;
    validateTranslationShape(original, reconstructed);
    if (patchouli) {
        validatePatchouliUntranslated(original, reconstructed, translated);
        if (JSON.stringify(extractPatchouliStrings(reconstructed)) !== JSON.stringify(translated)) throw new Error('Patchouli reinsertion mismatch');
    }
    const output = lang ? stringifyLang(reconstructed) : JSON.stringify(reconstructed, null, 2);
    const reloaded = lang ? parseLang(output) : parseJSON(output);
    validateTranslationShape(reconstructed, reloaded);
    if (JSON.stringify(reconstructed) !== JSON.stringify(reloaded)) throw new Error('Reload changed resource values');
    signal?.throwIfAborted();
    return { path: translatedResourcePath(resourcePath, 'es_es'), content: output, records };
}

export async function createHyMT2ResourcePack(resources, { packFormat = 34, signal } = {}) {
    signal?.throwIfAborted();
    const zip = new JSZip();
    zip.file('pack.mcmeta', JSON.stringify({ pack: { pack_format: packFormat, description: 'Jarloc experimental Hy-MT2 es_ES' } }));
    const seen = new Set();
    for (const resource of resources) {
        if (!resource.path.startsWith('assets/') || resource.path.includes('..') || resource.path.includes('\\') || seen.has(resource.path)) throw new Error('Unsafe or duplicate resource path');
        seen.add(resource.path);
        zip.file(resource.path, resource.content);
    }
    const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    signal?.throwIfAborted();
    const reload = await JSZip.loadAsync(bytes);
    for (const resource of resources) if (await reload.file(resource.path).async('string') !== resource.content) throw new Error('Pack reload mismatch');
    return bytes;
}
