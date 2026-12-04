import { languagePaths, localeFor, readLanguageMap, validateLanguageTranslation } from './modpackLanguages.js';
import { inspectLanguageJSON, partitionLanguageDocument } from '../parsers/modLanguageJSON.js';
import { extractPatchouliStrings } from './patchouliProcessor.js';

export async function inspectModLanguages(zip, lang, checkpoint = {}) {
    const locale = localeFor(lang);
    const files = [];
    const repairs = [];
    for (const path of languagePaths(zip)) {
        const targetPath = path.replace(/en_us\.(json|lang)$/, `${locale}.$1`);
        const row = { path, targetPath, sourceKeys: 0, rawEntries: 0, includedValid: 0, includedInvalid: [], checkpointValid: 0, checkpointInvalid: [], checkpointExtraKeys: [], recoveredWithoutIncluded: 0, pendingDefault: 0, pendingWithIncluded: 0, blocksDefault: 0, blocksWithIncluded: 0, sourceBlocked: false, issues: [] };
        let source;
        try {
            source = await readLanguageMap(zip, path, repair => repairs.push(repair));
            row.sourceKeys = Object.keys(source).length;
            const partition = partitionLanguageDocument(source, path);
            row.metadataKeys = Object.keys(partition.metadata);
            row.sourceTextKeys = Object.keys(partition.texts).length;
            source = partition.texts;
            row.rawEntries = path.endsWith('.json') ? inspectLanguageJSON(await zip.file(path).async('string')).entries.length : row.sourceKeys;
        } catch (error) {
            row.sourceBlocked = true;
            row.issues.push({ scope: 'source', message: error.message });
            if (path.endsWith('.json')) {
                try {
                    const inspected = inspectLanguageJSON(await zip.file(path).async('string'));
                    row.sourceKeys = inspected.uniqueKeys; row.rawEntries = inspected.entries.length;
                    row.duplicates = inspected.duplicates;
                } catch { /* Counts are unknown when the source is not a flat language map. */ }
            }
            files.push(row); continue;
        }
        let included = {};
        if (locale !== 'en_us' && zip.file(targetPath)) {
            try { included = await readLanguageMap(zip, targetPath, repair => repairs.push(repair)); }
            catch (error) { row.issues.push({ scope: 'included', message: error.message }); }
        }
        const saved = checkpoint[path] || {};
        row.checkpointExtraKeys = Object.keys(saved).filter(key => !Object.hasOwn(source, key) && !row.metadataKeys.includes(key));
        for (const [key, original] of Object.entries(source)) {
            const valid = (values, invalidKeys) => {
                if (!Object.hasOwn(values, key)) return false;
                try { validateLanguageTranslation({ [key]: original }, { [key]: values[key] }); return true; }
                catch { invalidKeys.push(key); return false; }
            };
            const bundledValid = valid(included, row.includedInvalid);
            const savedValid = valid(saved, row.checkpointInvalid);
            if (bundledValid) row.includedValid++;
            if (savedValid) row.checkpointValid++;
            if (savedValid && !bundledValid) row.recoveredWithoutIncluded++;
            if (!savedValid) row.pendingDefault++;
            if (!savedValid && !bundledValid) row.pendingWithIncluded++;
        }
        row.blocksDefault = Math.ceil(row.pendingDefault / 25);
        row.blocksWithIncluded = Math.ceil(row.pendingWithIncluded / 25);
        files.push(row);
    }
    const books = [];
    for (const path of Object.keys(zip.files).filter(path => !zip.files[path].dir && path.includes('/patchouli_books/') && path.includes('/en_us/') && path.endsWith('.json') && !path.endsWith('/book.json'))) {
        try { books.push({ path, texts: Object.keys(extractPatchouliStrings(JSON.parse(await zip.file(path).async('string')))).length }); }
        catch (error) { books.push({ path, error: error.message }); }
    }
    return { files, repairs, patchouli: books };
}
