import JSZip from 'jszip';
import { parseLang, stringifyLang } from '../parsers/langParser.js';
import { validateTranslationShape } from '../translation/integrity.js';
import { parseModLanguageJSON, partitionLanguageDocument } from '../parsers/modLanguageJSON.js';
import { validateVariables, validateLineBreaks } from '../../utils/tokenizer.js';
import { hasInstructionResidue } from '../translators/hymt2Experimental.js';

import { localeFor } from '../locales.js';
import { guideMEPath, isTranslatedGuideMEPath } from './guideME.js';
export { localeFor } from '../locales.js';

const langPriority = path => {
    const file = path.slice(path.lastIndexOf('/') + 1);
    if (/^en_[^/]+\.json$/i.test(file)) return 0;
    if (/^en_[^/]+\.lang$/i.test(file)) return 1;
    if (/\.json$/i.test(file)) return 2;
    return 3;
};

const compareBy = priorityFn => (a, b) => {
    const diff = priorityFn(a) - priorityFn(b);
    return diff !== 0 ? diff : a.localeCompare(b, 'en');
};

export function selectBatchResourcePaths(paths) {
    const selected = [];
    const warnings = [];
    const langGroups = new Map();
    const patchouliGroups = new Map();
    const langChosen = new Map();
    const patchouliChosen = new Map();

    for (const path of paths) {
        if (path.includes('/lang/') && /\.(json|lang)$/.test(path)) {
            const dir = path.slice(0, path.lastIndexOf('/') + 1);
            if (!langGroups.has(dir)) langGroups.set(dir, []);
            langGroups.get(dir).push(path);
        } else if (path.includes('patchouli_books/') && path.endsWith('.json') && !path.endsWith('/book.json')) {
            const match = path.match(/^(.*patchouli_books\/[^/]+)\/([a-z]{2,3}_[a-z0-9]+)\/(.+\.json)$/i);
            if (match) {
                const key = `${match[1]}\0${match[3]}`;
                if (!patchouliGroups.has(key)) patchouliGroups.set(key, { bookRoot: match[1], relativePath: match[3], items: [] });
                patchouliGroups.get(key).items.push({ path, locale: match[2].toLowerCase() });
            }
        }
    }

    for (const [dir, candidates] of langGroups) {
        const unique = [...new Set(candidates)];
        const english = unique.filter(candidate => /\/en_us\.(json|lang)$/.test(candidate));
        if (english.length) {
            langChosen.set(dir, new Set(english));
            continue;
        }
        const sorted = [...unique].sort(compareBy(langPriority));
        const chosen = sorted[0];
        langChosen.set(dir, new Set([chosen]));
        if (sorted.length > 1) {
            warnings.push(`Sin en_us en ${dir}: se usa ${chosen} y se omiten ${sorted.slice(1).join(', ')}.`);
        }
    }

    for (const [key, { bookRoot, relativePath, items }] of patchouliGroups) {
        const seen = new Set();
        const uniqueItems = items.filter(item => !seen.has(item.path) && seen.add(item.path));
        const english = uniqueItems.filter(item => item.locale === 'en_us');
        if (english.length) {
            patchouliChosen.set(key, new Set(english.map(item => item.path)));
            continue;
        }
        const sorted = [...uniqueItems].sort((a, b) => {
            const diff = (a.locale.startsWith('en_') ? 0 : 1) - (b.locale.startsWith('en_') ? 0 : 1);
            return diff !== 0 ? diff : a.path.localeCompare(b.path, 'en');
        });
        const chosen = sorted[0];
        patchouliChosen.set(key, new Set([chosen.path]));
        if (sorted.length > 1) {
            warnings.push(`Sin en_us en ${bookRoot}/${relativePath}: se usa ${chosen.path} y se omiten ${sorted.slice(1).map(item => item.path).join(', ')}.`);
        }
    }

    const seenSelected = new Set();
    for (const path of paths) {
        if (seenSelected.has(path)) continue;
        let keep = false;
        if (guideMEPath(path)) {
            keep = true;
        } else if (path.includes('/lang/') && /\.(json|lang)$/.test(path)) {
            const dir = path.slice(0, path.lastIndexOf('/') + 1);
            keep = Boolean(langChosen.get(dir)?.has(path));
        } else if (path.includes('patchouli_books/') && path.endsWith('.json') && !path.endsWith('/book.json')) {
            const match = path.match(/^(.*patchouli_books\/[^/]+)\/([a-z]{2,3}_[a-z0-9]+)\/(.+\.json)$/i);
            keep = match ? Boolean(patchouliChosen.get(`${match[1]}\0${match[3]}`)?.has(path)) : true;
        } else if (/\.(toml|ya?ml)$/.test(path) && (path.includes('config/') || path.includes('defaultconfigs/'))) {
            keep = true;
        }
        if (keep) {
            seenSelected.add(path);
            selected.push(path);
        }
    }

    return { selected, warnings };
}

export const languagePaths = (zip) => Object.keys(zip.files).filter(path =>
    !zip.files[path].dir && /^assets\/[a-z0-9_.-]+\/lang\/en_us\.(json|lang)$/.test(path)
).sort();

export const readLanguageMap = async (zip, path, onRepair = () => {}) => {
    const text = await zip.file(path).async('string');
    const value = path.endsWith('.lang') ? parseLang(text) : await parseModLanguageJSON(text, path, onRepair);
    if (!value || Array.isArray(value) || typeof value !== 'object' || Object.values(value).some(v => typeof v !== 'string')) {
        throw new Error(`Archivo de idioma inválido: ${path}`);
    }
    return value;
};

export function validateLanguageTranslation(source, result) {
    try { validateTranslationShape(source, result); }
    catch (error) { throw new Error('PAUSE_REQUESTED: ' + error.message); }
    for (const key of Object.keys(source)) {
        try { validateVariables(source[key], result[key]); }
        catch (error) { throw new Error('PAUSE_REQUESTED: variables o macros alteradas en ' + key + ': ' + error.message); }
        try { validateLineBreaks(source[key], result[key]); }
        catch (error) { throw new Error('PAUSE_REQUESTED: saltos de línea alterados en ' + key + ': ' + error.message); }
        if (hasInstructionResidue(source[key], result[key])) {
            throw new Error('PAUSE_REQUESTED: residuo de instrucciones en ' + key);
        }
    }
}

// Translate bounded batches; only publish a file after every requested key validates.
export async function translateModLanguages(zip, lang, translate, checkpoint = {}, beforeChunk = async () => {}, onCheckpoint = async () => {}, { reuseExisting = false, assertActive = () => {}, onSourceRepair = () => {}, onIgnoredExisting = () => {}, onIgnoredSaved = () => {}, unitCheckpoints = false, continueOnTranslationError = false, onFallback = () => {} } = {}) {
    const locale = localeFor(lang);
    const output = new JSZip();
    let reused = 0;
    let translated = 0;
    let ignoredExisting = 0;
    let metadataCount = 0;
    const pending = [];
    const persist = async progress => {
        try { await onCheckpoint(checkpoint, progress); }
        catch (error) { throw Object.assign(error instanceof Error ? error : new Error(String(error)), { checkpointFailure: true }); }
    };
    const paths = languagePaths(zip);
    for (const path of paths) {
        const original = await readLanguageMap(zip, path, onSourceRepair);
        const { texts: source, metadata } = partitionLanguageDocument(original, path);
        metadataCount += Object.keys(metadata).length;
        const destination = path.replace(/en_us\.(json|lang)$/, `${locale}.$1`);
        const included = reuseExisting && destination !== path && zip.file(destination) ? await readLanguageMap(zip, destination, onSourceRepair) : {};
        const existing = Object.create(null);
        for (const [key, value] of Object.entries(included)) {
            if (Object.hasOwn(metadata, key)) continue;
            if (Object.hasOwn(source, key)) {
                try { validateLanguageTranslation({ [key]: source[key] }, { [key]: value }); }
                catch (error) {
                    ignoredExisting++;
                    onIgnoredExisting({ path: destination, key, reason: error.message });
                    continue;
                }
            }
            existing[key] = value;
        }
        const saved = checkpoint[path] || (checkpoint[path] = Object.create(null));
        const ignoredSaved = new Set();
        const merged = Object.assign(Object.create(null), existing);
        const missing = [];
        for (const [key, value] of Object.entries(source)) {
            if (Object.hasOwn(existing, key)) { validateLanguageTranslation({ [key]: value }, { [key]: existing[key] }); reused++; continue; }
            if (Object.hasOwn(saved, key)) {
                if (hasInstructionResidue(value, saved[key])) {
                    ignoredSaved.add(key);
                    onIgnoredSaved({ path, key, reason: 'Residuo de instrucciones detectado en progreso guardado.' });
                } else {
                    validateLanguageTranslation({ [key]: value }, { [key]: saved[key] });
                    merged[key] = saved[key];
                    reused++;
                    continue;
                }
            }
            missing.push([key, value]);
        }
        let unavailable = null;
        const totalChunks = Math.ceil(missing.length / 25);
        for (let offset = 0; offset < missing.length; offset += 25) {
            if (!unavailable) await beforeChunk();
            assertActive();
            const chunk = missing.slice(offset, offset + 25);
            const request = Object.fromEntries(chunk);
            const chunkFallbacks = new Map();
            const reportFallback = (key, reason = 'Formato o saltos de línea alterados por el proveedor; original conservado') => {
                if (Object.hasOwn(request, key)) chunkFallbacks.set(key, reason);
            };
            const chunkMeta = { chunkIndex: Math.floor(offset / 25), totalChunks, totalKeys: missing.length, chunkKeys: chunk.length, reportFallback };
            let checkpointError;
            const acceptUnit = async (key, value) => {
                assertActive();
                if (!Object.hasOwn(request, key)) throw new Error('Clave fuera del bloque: ' + key);
                validateLanguageTranslation({ [key]: request[key] }, { [key]: value });
                if (Object.hasOwn(saved, key) && !ignoredSaved.has(key)) return;
                ignoredSaved.delete(key);
                saved[key] = value; merged[key] = value; translated++;
                try { await persist({ translated, reused, path, pending: pending.length }); }
                catch (error) { checkpointError = error; throw error; }
                assertActive();
            };
            let result;
            try {
                result = unavailable ? request : await translate(request, path, unitCheckpoints ? acceptUnit : undefined, chunkMeta);
                assertActive();
                validateLanguageTranslation(request, result);
            } catch (error) {
                assertActive();
                if (!continueOnTranslationError || error === checkpointError) throw error;
                // A failed request must not hold up every later block of this resource.
                unavailable = error.message;
                result = request;
            }
            assertActive();
            for (const [key, value] of Object.entries(result)) {
                if (Object.hasOwn(saved, key) && !ignoredSaved.has(key)) { merged[key] = saved[key]; continue; }
                if (chunkFallbacks.has(key)) {
                    merged[key] = request[key];
                    const entry = { path, key, reason: chunkFallbacks.get(key) };
                    pending.push(entry); onFallback(entry);
                } else if (unitCheckpoints || unavailable) {
                    merged[key] = request[key];
                    const entry = { path, key, reason: unavailable || 'Respuesta local inválida; original conservado' };
                    pending.push(entry); onFallback(entry);
                } else {
                    ignoredSaved.delete(key);
                    saved[key] = value; merged[key] = value; translated++;
                }
            }
            await persist({ translated, reused, path, pending: pending.length });
        }
        const complete = { ...merged, ...metadata };
        output.file(destination, destination.endsWith('.lang') ? stringifyLang(complete) : JSON.stringify(complete, null, 2));
    }
    await persist({ translated, reused, path: null, pending: pending.length });
    return { zip: output, files: paths.length, reused, translated, ignoredExisting, metadataCount, pending };
}

// Base packs are layered in order; generated language keys take precedence.
// Conflicting generated translations are rejected instead of silently losing a mod's text.
export async function combineResourcePacks(results, basePacks = [], minecraftVersion = '1.20.1', { patchouliConflictPolicy = 'error', onPatchouliConflict = () => {}, langConflictPolicy = 'error', onLangConflict = () => {} } = {}) {
    const packFormats = { '1.20.1': 15, '1.21.1': 34 };
    if (!Object.hasOwn(packFormats, minecraftVersion)) throw new Error('Versión de Minecraft no soportada: ' + minecraftVersion);
    const output = new JSZip();
    const generated = new Map();
    for (const [index, data] of [...basePacks, ...results].entries()) {
        const zip = await JSZip.loadAsync(data);
        const isGenerated = index >= basePacks.length;
        for (const [path, entry] of Object.entries(zip.files)) {
            if (entry.dir || path === 'pack.mcmeta') continue;
            if (isGenerated && !isTranslatedGuideMEPath(path) && !/^assets\/[a-z0-9_.-]+\/(lang\/[a-z0-9_]+\.(json|lang)|patchouli_books\/.+\.json)$/.test(path)) {
                throw new Error(`El resultado no es un pack de idiomas: ${path}`);
            }
            if (/^assets\/[^/]+\/lang\/[^/]+\.(json|lang)$/.test(path)) {
                const incoming = await readLanguageMap(zip, path);
                if (isGenerated) {
                    const prior = generated.get(path) || {};
                    for (const [key, value] of Object.entries(incoming)) {
                        if (Object.hasOwn(prior, key) && prior[key] !== value) {
                            if (langConflictPolicy === 'last-wins') {
                                onLangConflict({ path, key, previous: prior[key], next: value });
                            } else {
                                throw new Error(`Conflicto entre mods: ${path} → ${key}`);
                            }
                        }
                    }
                    generated.set(path, { ...prior, ...incoming });
                }
                const previous = output.file(path) ? await readLanguageMap(output, path) : {};
                const merged = { ...previous, ...incoming };
                output.file(path, path.endsWith('.lang') ? stringifyLang(merged) : JSON.stringify(merged, null, 2));
            } else {
                const bytes = await entry.async('uint8array');
                const decoded = new TextDecoder().decode(bytes);
                const isPatchouli = /^assets\/[a-z0-9_.-]+\/patchouli_books\/.+\.json$/.test(path);
                if (isGenerated && generated.has(path) && generated.get(path) !== decoded) {
                    if (isPatchouli && patchouliConflictPolicy === 'last-wins') {
                        onPatchouliConflict({ path });
                    } else {
                        throw new Error('Conflicto entre mods: ' + path);
                    }
                }
                if (isGenerated) generated.set(path, decoded);
                output.file(path, bytes);
            }
        }
    }
    output.file('pack.mcmeta', JSON.stringify({ pack: { pack_format: packFormats[minecraftVersion], description: `Jarloc · Traducción del modpack · Minecraft ${minecraftVersion}` } }, null, 2));
    return output;
}
