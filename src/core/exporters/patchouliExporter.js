import { localeFor } from '../locales.js';
import { applyPatchouliTranslations, extractPatchouliStrings } from '../processors/patchouliProcessor.js';

// Build a localized book from its original structure, never from the flat AI map.
export const createPatchouliExport = async (sourceZip, sourcePath, translations, targetLang) => {
    const locale = localeFor(targetLang);
    if (!/^[a-z]{2,3}_[a-z0-9]{2,}$/.test(locale)) {
        throw new Error('Idioma de destino Patchouli no válido.');
    }
    const match = sourcePath.match(/^(.*\/patchouli_books\/[^/]+\/)([a-z]{2,3}_[a-z0-9]{2,})(\/.+\.json)$/);
    if (!match) throw new Error('Ruta de idioma Patchouli no reconocida.');
    const sourceFile = sourceZip.file(sourcePath);
    if (!sourceFile) throw new Error(`No se encontró el libro original: ${sourcePath}`);
    const original = JSON.parse(await sourceFile.async('string'));
    // Validate new output independently, before merging any existing translation.
    applyPatchouliTranslations(original, translations);
    const targetPath = match[1] + locale + match[3];
    const existingFile = targetPath !== sourcePath && sourceZip.file(targetPath);
    let merged = { ...translations };
    if (existingFile) {
        const allowed = extractPatchouliStrings(original);
        const existing = extractPatchouliStrings(JSON.parse(await existingFile.async('string')));
        const retained = Object.fromEntries(Object.entries(existing).filter(([key]) => Object.hasOwn(allowed, key)));
        merged = { ...retained, ...translations };
    }
    const result = applyPatchouliTranslations(original, merged);
    return { path: targetPath, content: JSON.stringify(result, null, 2) };
};
