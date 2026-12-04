// src/core/processors/modpackProcessor.js
import JSZip from 'jszip';
import { processSNBT, analyzeSNBTStats, parseLangSNBT } from '../parsers/snbtUtils.js';
import { isFTBSourceLanguage } from '../exporters/ftbLanguage.js';
import { parseFTBJSON5 } from '../parsers/ftbJSON5.js';

/**
 * Normalizes a legacy FTB Quests SNBT path to a canonical `config/ftbquests/...` path.
 * Rejects empty segments and `.` / `..` traversal segments.
 *
 * @param {string} rawPath - Raw archive or folder-relative path.
 * @returns {string} Canonical relative path.
 */
export function normalizeLegacyQuestPath(rawPath) {
    if (typeof rawPath !== 'string' || !rawPath.trim()) {
        throw new Error('Ruta de misión legacy no válida.');
    }
    const normalized = rawPath.replace(/\\/g, '/');
    const segments = normalized.split('/');
    if (segments.some(part => !part || part === '.' || part === '..')) {
        throw new Error(`Ruta de misión legacy no válida: ${rawPath}`);
    }
    const configMatch = normalized.match(/(?:^|\/)(config\/ftbquests\/.+)$/);
    if (configMatch) return configMatch[1];
    const questsMatch = normalized.match(/(?:^|\/)(ftbquests\/.+)$/);
    if (questsMatch) return `config/${questsMatch[1]}`;
    return normalized;
}

const writeNormalizedOverride = (zip, writtenPaths, rawPath, content) => {
    const targetPath = normalizeLegacyQuestPath(rawPath);
    const key = targetPath.toLowerCase();
    if (writtenPaths.has(key)) {
        throw new Error(`Conflicto de ruta al normalizar misión legacy: ${targetPath}`);
    }
    writtenPaths.add(key);
    zip.file(targetPath, content);
};

export const processModpack = async (zipFile) => {
    const zip = new JSZip();
    const loadedZip = await zip.loadAsync(zipFile);

    const newOverrides = new JSZip(); // Aquí guardaremos los archivos.snbt modificados
    const writtenPaths = new Set();
    const langKeys = {}; // Aquí acumularemos TODAS las traducciones
    let filesFound = 0;

    // Recorremos todos los archivos del ZIP
    const entries = Object.keys(loadedZip.files);

    const languageFiles = entries.filter(path => !loadedZip.files[path].dir && isFTBSourceLanguage(path));
    if (languageFiles.length) {
        const result = await processLangFolder(languageFiles.map(path => ({
            name: path.split('/').pop(), relativePath: path,
            file: { text: () => loadedZip.file(path).async('string') }
        })));
        return { ...result, overridesZip: newOverrides };
    }
    if (entries.some(path => /(?:^|\/)ftbquests\/quests\/chapters\/.+\.json5$/i.test(path))) throw new Error('Las misiones JSON5 guardan sus textos en config/ftbquests/quests/lang/en_us/. Incluí esa carpeta para traducirlas.');

    for (const path of entries) {
        const file = loadedZip.files[path];
        if (file.dir) continue;

        // DETECTAR: ¿Es una misión de FTB Quests?
        // Ruta típica: overrides/config/ftbquests/quests/chapters/xxx.snbt
        if (path.endsWith('.snbt') && (path.includes('config/ftbquests/quests/chapters/') || path.endsWith('config/ftbquests/quests/chapter_groups.snbt'))) {
            const content = await file.async('string');
            const fileName = path.split('/').pop().replace('.snbt', '');

            // ¡Cirugía!
            const result = processSNBT(content, fileName);

            if (Object.keys(result.keys).length > 0) {
                filesFound++;
                // Guardamos las claves extraídas en nuestro diccionario maestro
                Object.assign(langKeys, result.keys);

                // Guardamos el archivo modificado en el nuevo ZIP de salida (carpeta overrides)
                // Mantenemos la estructura relativa normalizada bajo config/ftbquests/...
                writeNormalizedOverride(newOverrides, writtenPaths, path, result.snbt);
            }
        }
    }

    return {
        overridesZip: newOverrides, // Esto será parte del ZIP final
        langJson: langKeys,         // Esto es lo que enviaremos a la IA para traducir
        count: filesFound
    };
};

/**
 * Procesa archivos SNBT de FTB Quests directamente desde carpetas del disco (File API).
 * @param {Array<{name: string, relativePath: string, file: File}>} snbtFiles - Archivos .snbt filtrados
 * @param {Function} [log] - Función de logging opcional para debug
 * @returns {Promise<{overridesZip: JSZip, langJson: object, count: number}>}
 */
export const processFolderModpack = async (snbtFiles, log) => {
    const newOverrides = new JSZip();
    const writtenPaths = new Set();
    const langKeys = {};
    let filesFound = 0;
    let totalQuestsScanned = 0;
    let filesWithoutText = 0;

    for (const { name, relativePath, file } of snbtFiles) {
        const content = await file.text();
        const chapterName = name.replace('.snbt', '');

        // Analizar estadísticas antes de procesar
        const stats = analyzeSNBTStats(content, chapterName);
        totalQuestsScanned += stats.totalQuests;

        if (log) {
            const fields = stats.fieldsDetected.length > 0
                ? stats.fieldsDetected.join(', ')
                : 'ninguno';
            log(`🔍 ${name}: ${stats.totalQuests} quests, campos de texto: [${fields}]`, 'debug');
        }

        const result = processSNBT(content, chapterName);
        const keysCount = Object.keys(result.keys).length;

        if (keysCount > 0) {
            filesFound++;
            Object.assign(langKeys, result.keys);
            writeNormalizedOverride(newOverrides, writtenPaths, relativePath, result.snbt);
            if (log) log(`  ✔ ${keysCount} textos extraídos de ${name}`, 'debug');
        } else {
            filesWithoutText++;
            if (log) log(`  ⏭ ${name}: sin textos traducibles (solo datos técnicos)`, 'debug');
        }
    }

    // Resumen final
    if (log) {
        log(`📊 Resumen: ${snbtFiles.length} archivos | ${totalQuestsScanned} quests escaneadas | ${Object.keys(langKeys).length} textos encontrados`, 'info');
        if (filesWithoutText === snbtFiles.length) {
            log(`ℹ️ Este modpack usa quests sin texto personalizado (solo tareas de items). No hay nada que traducir.`, 'warning');
        }
    }

    return {
        overridesZip: newOverrides,
        langJson: langKeys,
        count: filesFound
    };
};

/**
 * Procesa archivos de idioma de FTB Quests (sistema lang moderno).
 * Lee archivos de lang/en_us/ y extrae todos los textos traducibles.
 * 
 * @param {Array<{name: string, relativePath: string, file: File}>} langFiles - Archivos .snbt de lang/en_us/
 * @param {Function} [log] - Función de logging
 * @returns {Promise<{langJson: object, langFileMap: object, count: number}>}
 */
export const processLangFolder = async (langFiles, log) => {
    const formats = new Set(langFiles.map(file => /\.json5$/i.test(file.relativePath) ? 'json5' : 'snbt'));
    if (formats.size > 1) throw new Error('Hay idiomas FTB en SNBT y JSON5 en la misma selección. Elegí los archivos del formato que utiliza esta instalación para evitar mezclar versiones.');
    const allTranslations = {};
    // Guardamos la estructura de archivos para reconstruir al traducir
    const langFileMap = {};
    let totalTexts = 0;

    for (const { name, relativePath, file } of langFiles) {
        const content = await file.text();
        const json5 = /\.json5$/i.test(relativePath);
        const translations = json5 ? parseFTBJSON5(content) : parseLangSNBT(content);
        const keyCount = Object.keys(translations).length;

        if (keyCount > 0) {
            // Flatten: cada key del lang va al mapa global
            for (const [key, value] of Object.entries(translations)) {
                if (Object.hasOwn(allTranslations, key) && JSON.stringify(allTranslations[key]) !== JSON.stringify(value)) throw new Error('FTB: colisión de clave ' + key);
                Object.defineProperty(allTranslations, key, {value, enumerable:true, configurable:true, writable:true});
            }

            // Guardar qué keys pertenecen a qué archivo
            langFileMap[relativePath] = json5 ? { keys: Object.keys(translations), source: content, format: 'json5' } : Object.keys(translations);
            totalTexts += keyCount;

            if (log) log(`📄 ${name}: ${keyCount} textos encontrados`, 'debug');
        } else {
            if (log) log(`⏭ ${name}: sin textos`, 'debug');
        }
    }

    if (log) {
        log(`📊 Sistema Lang detectado: ${langFiles.length} archivos | ${totalTexts} textos para traducir`, 'info');
    }

    return {
        langJson: allTranslations,
        langFileMap: langFileMap,
        count: langFiles.length
    };
};
