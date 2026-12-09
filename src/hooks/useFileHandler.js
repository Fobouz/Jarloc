import { useState, useRef } from 'react';
import { processModpack, processFolderModpack, processLangFolder } from '../core/processors/modpackProcessor';
import { parseLang } from '../core/parsers/langParser';
import { parseToml } from '../core/parsers/tomlParser';
import { parseYaml } from '../core/parsers/yamlParser';
import { extractTranslatableStrings } from '../core/processors/configProcessor';
import { extractPatchouliStrings } from '../core/processors/patchouliProcessor';
import { extractJavaStrings } from '../core/processors/javaInjector';
import { parseStandaloneJSON } from '../core/parsers/standaloneJSON';
import { parseModLanguageJSON } from '../core/parsers/modLanguageJSON.js';
import { decodeText } from '../utils/encoding';
import { isFTBSourceLanguage } from '../core/exporters/ftbLanguage.js';
import { inspectModpackContent } from '../core/diagnostics/modpack.js';
import { guideMEPath, extractGuideMEStrings } from '../core/processors/guideME.js';
import { createArchiveCache } from '../core/storage/archiveCache.js';

export const useFileHandler = (log) => {
    const importGeneration = useRef(0);
    const selectionGeneration = useRef(0);
    const diagnosticGeneration = useRef(0);
    const archiveCache = useRef(null);
    if (!archiveCache.current) archiveCache.current = createArchiveCache();
    const [contentReport, setContentReport] = useState(null);
    const [contentAnalysisStatus, setContentAnalysisStatus] = useState('idle');
    const analyzeContent = async fileList => {
        const selected = Array.from(fileList);
        if (!selected.length) return;
        const generation = ++diagnosticGeneration.current;
        const isCurrent = () => generation === diagnosticGeneration.current;
        setContentReport(null);
        setContentAnalysisStatus('running');
        try {
            const report = await inspectModpackContent(selected, { isCurrent });
            if (!isCurrent()) return;
            setContentReport(report);
            setContentAnalysisStatus('done');
        } catch (error) {
            if (!isCurrent()) return;
            setContentAnalysisStatus('error');
            log(`No se pudo completar el análisis de contenido: ${error.message}`, 'warning');
        }
    };
    const [isStandaloneJSON, setIsStandaloneJSON] = useState(false);
    const [files, setFiles] = useState([]); // Array of file objects
    const [filesInJar, setFilesInJar] = useState([]);
    const [currentPath, setCurrentPath] = useState(null);
    const [fileContent, setFileContent] = useState('');
    const [isModpack, setIsModpack] = useState(false);
    const [questSource, setQuestSource] = useState(null);
    const [modpackOverrides, setModpackOverrides] = useState(null);
    const [hardcodedMode, setHardcodedMode] = useState(false);
    const [basePacks, setBasePacks] = useState([]);
    const [fileStatuses, setFileStatuses] = useState({}); // { [path]: 'pending' | 'translated' | 'error' | 'class' }
    const [translationDelay, setTranslationDelay] = useState(1500); // ms between file translations
    const [autoRateLimit, setAutoRateLimit] = useState(true);
    const [langFileMap, setLangFileMap] = useState(null); // Mapeo archivo→keys para sistema lang moderno

    const handleBasePacks = (e) => {
        const selected = Array.from(e.target.files);
        if (selected.length > 0) {
            setBasePacks(selected);
            log(`${selected.length} packs base seleccionados para fusión.`, 'info');
        }
    };

    const handleFile = async (e, setBatchMode, setBatchFiles) => {
        const selectedFiles = Array.from(e.target.files);
        if (selectedFiles.length === 0) return;
        void analyzeContent(selectedFiles);

        const generation = ++importGeneration.current;
        archiveCache.current.clear();
        selectionGeneration.current++;
        const isCurrent = () => generation === importGeneration.current;
        setIsStandaloneJSON(false);
        setFileStatuses({});
        setFiles(selectedFiles);
        setFilesInJar([]);
        setFileContent('');
        setCurrentPath(null);
        setIsModpack(false);
        setQuestSource(null);
        setModpackOverrides(null);
        setLangFileMap(null);

        if (selectedFiles.length > 1) {
            // BATCH MODE
            setBatchMode(true);
            setBatchFiles(selectedFiles.map(f => ({
                name: f.name,
                file: f,
                status: 'pending',
                result: null
            })));
            log(`Modo Lote activado. ${selectedFiles.length} archivos seleccionados.`, 'info');
        } else {
            // SINGLE MODE
            setBatchMode(false);
            setBatchFiles([]);
            const f = selectedFiles[0];
            log(`Analizando archivo: ${f.name}...`, 'info');

            try {
                if (/\.json$/i.test(f.name)) {
                    const source = parseStandaloneJSON(decodeText(await f.arrayBuffer()));
                    if (!isCurrent()) return;
                    setIsStandaloneJSON(true);
                    setFilesInJar([f.name]);
                    setCurrentPath(f.name);
                    setFileContent(JSON.stringify(source, null, 2));
                    setFileStatuses({ [f.name]: 'pending' });
                    log(`JSON de idioma cargado: ${Object.keys(source).length} entradas.`, 'success');
                    return;
                }
                // 1. Check if it's a Modpack (look for config/ftbquests)
                const loadedZip = await archiveCache.current.get(f);
                if (!isCurrent()) return;
                const isFTB = Object.keys(loadedZip.files).some(path => path.includes('config/ftbquests/quests/chapters/') || isFTBSourceLanguage(path));

                if (isFTB) {
                    log("Modpack detectado (FTB Quests). Iniciando extracción de textos...", 'info');
                    setIsModpack(true);

                    const result = await processModpack(f);
                    if (!isCurrent()) return;

                    if (result.count === 0) {
                        log("No se encontraron misiones (quests) para traducir.", 'warning');
                        return;
                    }

                    setModpackOverrides(result.overridesZip);
                    setLangFileMap(result.langFileMap || null);

                    // Prepare the extracted keys as a "virtual file" content
                    const jsonContent = JSON.stringify(result.langJson, null, 2);
                    setFileContent(jsonContent);

                    // Add a virtual path to the list so it can be selected (though it's auto-selected)
                    const virtualPath = "ftbquests/lang/en_us.json";
                    setQuestSource({ path: virtualPath, content: jsonContent });
                    setFilesInJar([virtualPath]);
                    setCurrentPath(virtualPath);

                    log(`Extracción completada. ${result.count} archivos procesados. ${Object.keys(result.langJson).length} textos extraídos.`, 'success');

                } else {
                    // 2. Standard Mod Logic
                    let list = [];
                    let hasEnUs = false;

                    // First pass: Check for en_us
                    loadedZip.forEach((path, entry) => {
                        if (!entry.dir && path.includes('/lang/') && (path.includes('en_us.json') || path.includes('en_us.lang'))) {
                            hasEnUs = true;
                        }
                    });

                    loadedZip.forEach((path, entry) => {
                        if (!entry.dir) {
                            if (path.includes('/lang/') && (path.endsWith('.json') || path.endsWith('.lang'))) {
                                // If en_us exists, only add en_us files. Otherwise add all.
                                if (hasEnUs) {
                                    if (path.includes('en_us')) list.push(path);
                                } else {
                                    list.push(path);
                                }
                            } else if ((path.endsWith('.toml') || path.endsWith('.yaml') || path.endsWith('.yml')) && (path.includes('config/') || path.includes('defaultconfigs/'))) {
                                // Support TOML and YAML configs
                                list.push(path);
                            } else if (path.includes('patchouli_books/') && path.endsWith('.json') && !path.includes('book.json')) {
                                // Support Patchouli Books (entries and categories, skip book.json usually)
                                list.push(path);
                            } else if (guideMEPath(path)) {
                                list.push(path);
                            } else if (hardcodedMode && path.endsWith('.class')) {
                                // Support Hardcoded Strings (Experimental)
                                list.push(path);
                            }
                        }
                    });
                    setFilesInJar(list);
                    // Initialize file statuses
                    const initialStatuses = {};
                    list.forEach(path => {
                        initialStatuses[path] = path.endsWith('.class') ? 'class' : 'pending';
                    });
                    setFileStatuses(initialStatuses);
                    log(`Archivo cargado. ${list.length} archivos traducibles encontrados (Prioridad en_us: ${hasEnUs ? 'Sí' : 'No'}).`, 'success');
                }

            } catch (e) {
                if (!isCurrent()) return;
                console.error(e);
                if (/^(mmc-pack|modrinth\.index|manifest|pack)\.json$/i.test(f.name)) {
                    log('Este archivo es un manifiesto del launcher, no un archivo de idioma. Para traducir un modpack instalado, usá "¿Modpack instalado? Seleccioná su carpeta para traducir" o seleccioná los archivos .jar dentro de mods/.', 'error');
                } else if ((!/\.[a-z0-9]{1,8}$/i.test(f.name) && f.size === 0) || /could not be found|NotFoundError|Is a directory|directory/i.test(e?.message || '')) {
                    log('Parece que arrastraste una carpeta en lugar de archivos. Para un modpack instalado usá el botón "¿Modpack instalado? Seleccioná su carpeta para traducir" o abrí la carpeta mods/ y seleccioná los archivos .jar.', 'error');
                } else {
                    log(/\.json$/i.test(f.name) ? e.message : 'No se pudo importar el archivo: ' + e.message, 'error');
                }
            }
        }
    };

    const handleSelectFile = async (path) => {
        if (isModpack) return; // In modpack mode, we only have one virtual file already loaded

        const generation = importGeneration.current;
        const selection = ++selectionGeneration.current;
        const isCurrent = () => generation === importGeneration.current && selection === selectionGeneration.current;
        setCurrentPath(path);
        setFileContent(''); // Clear previous content while loading

        try {
            if (isStandaloneJSON) {
                const source = parseStandaloneJSON(decodeText(await files[0].arrayBuffer()));
                if (isCurrent()) setFileContent(JSON.stringify(source, null, 2));
                return;
            }
            let nextContent;
            const z = await archiveCache.current.get(files[0]);
            if (!isCurrent()) return;
            if (path.endsWith('.lang')) {
                const buffer = await z.file(path).async('uint8array');
                const text = decodeText(buffer);
                const json = parseLang(text);
                nextContent = JSON.stringify(json, null, 2);
            } else if (path.endsWith('.toml')) {
                const text = await z.file(path).async('string');
                const tomlObj = parseToml(text);
                const translatable = extractTranslatableStrings(tomlObj);
                if (Object.keys(translatable).length === 0) {
                    log("Este archivo de configuración no tiene textos traducibles visibles.", 'warning');
                }
                nextContent = JSON.stringify(translatable, null, 2);
            } else if (path.endsWith('.yaml') || path.endsWith('.yml')) {
                const text = await z.file(path).async('string');
                const yamlObj = parseYaml(text);
                const translatable = extractTranslatableStrings(yamlObj);
                if (Object.keys(translatable).length === 0) {
                    log("Este archivo de configuración no tiene textos traducibles visibles.", 'warning');
                }
                nextContent = JSON.stringify(translatable, null, 2);
            } else if (guideMEPath(path)) {
                nextContent = JSON.stringify(extractGuideMEStrings(await z.file(path).async('string')), null, 2);
            } else if (path.includes('patchouli_books/')) {
                const text = await z.file(path).async('string');
                const json = JSON.parse(text);
                const translatable = extractPatchouliStrings(json);
                nextContent = JSON.stringify(translatable, null, 2);
            } else if (path.endsWith('.class')) {
                const buffer = await z.file(path).async('uint8array');
                const strings = await extractJavaStrings(buffer, path.split('/').pop(), log);
                if (Object.keys(strings).length === 0) {
                    log("No se encontraron textos legibles en este archivo de clase.", 'warning');
                }
                nextContent = JSON.stringify(strings, null, 2);
            } else {
                const text = await z.file(path).async('string');
                nextContent = path.includes('/lang/') && path.endsWith('.json')
                    ? JSON.stringify(await parseModLanguageJSON(text, path, repair => log(`[Fuente] ${repair.path}: ${repair.reason}`, 'warning')), null, 2)
                    : text;
            }
            if (isCurrent()) setFileContent(nextContent);
        } catch (e) {
            if (!isCurrent()) return;
            console.error(e);
            log("Error leyendo archivo interno.", 'error');
        }
    };

    /**
     * Maneja la selección de una carpeta de modpack desde el disco.
     * Detecta automáticamente si usa el sistema moderno (lang/) o legacy (inline en chapters/).
     */
    const handleFolder = async (fileList) => {
        archiveCache.current.clear();
        const allFiles = Array.from(fileList);
        if (allFiles.length === 0) return;
        void analyzeContent(allFiles);

        // 1. Buscar archivos en el sistema MODERNO: lang/en_us/*.snbt (o .snbt_merged, etc. dentro de la carpeta)
        const langFiles = allFiles
            .filter(f => {
                let path = f.webkitRelativePath || f.name;
                // Normalizar barras invertidas (Windows) a barras normales
                path = path.replace(/\\/g, '/');

                return isFTBSourceLanguage(path);
            })
            .map(f => ({
                name: f.name,
                relativePath: f.webkitRelativePath || f.name,
                file: f
            }));

        // 2. Buscar archivos en el sistema LEGACY: chapters/*.snbt (texto inline)
        const chapterFiles = allFiles
            .filter(f => {
                const path = f.webkitRelativePath || f.name;
                // Solo chapters/ que NO estén dentro de lang/
                return path.includes('ftbquests') && (path.includes('chapters/') || path.endsWith('chapter_groups.snbt')) && !path.includes('lang/') && path.endsWith('.snbt');
            })
            .map(f => ({
                name: f.name,
                relativePath: f.webkitRelativePath || f.name,
                file: f
            }));

        if (langFiles.length === 0 && chapterFiles.length === 0) {
            if (allFiles.some(file => /ftbquests[\\/]quests[\\/]chapters[\\/].+\.json5$/i.test(file.webkitRelativePath || file.name))) {
                log('Las misiones JSON5 guardan sus textos en config/ftbquests/quests/lang/en_us/. Seleccioná también esa carpeta.', 'warning');
                return;
            }
            log("No se encontraron misiones de FTB Quests en esta carpeta.", 'warning');
            log("Asegúrate de seleccionar la carpeta del modpack que contenga config/ftbquests/", 'info');
            return;
        }

        const generation = ++importGeneration.current;
        selectionGeneration.current++;
        const isCurrent = () => generation === importGeneration.current;
        setIsStandaloneJSON(false);
        setFileStatuses({});
        // Resetear estado
        setFiles([]);
        setFilesInJar([]);
        setFileContent('');
        setCurrentPath(null);
        setIsModpack(true);
        setQuestSource(null);
        setModpackOverrides(null);
        setLangFileMap(null);

        try {
            // PRIORIZAR sistema moderno (lang/)
            if (langFiles.length > 0) {
                log(`🌐 Sistema de idiomas moderno detectado. ${langFiles.length} archivos lang encontrados.`, 'info');

                const result = await processLangFolder(langFiles, log);
                if (!isCurrent()) return;
                const langJson = { ...result.langJson };
                const totalTexts = Object.keys(langJson).length;

                // Guardar el mapeo de archivos para la exportación
                setLangFileMap(result.langFileMap);

                if (totalTexts === 0) {
                    log("No se encontraron textos traducibles en los archivos de idioma.", 'warning');
                    return;
                }

                // The target locale contains no verifiable source fingerprint.
                // Translate every source key; presence alone is unsafe for reuse.
                const remainingTexts = Object.keys(langJson).length;

                const jsonContent = JSON.stringify(langJson, null, 2);
                setFileContent(jsonContent);

                const virtualPath = "ftbquests/lang/en_us.json";
                setQuestSource({ path: virtualPath, content: jsonContent });
                setFilesInJar([virtualPath]);
                setCurrentPath(virtualPath);

                log(`✅ ${remainingTexts} textos pendientes de traducción (de ${totalTexts} totales).`, 'success');
                log(`💡 Al traducir, se generará la carpeta lang/ del idioma destino para copiar al modpack.`, 'info');
            } else {
                // Fallback al sistema legacy
                log(`📦 Misiones con textos dentro de los capítulos: ${chapterFiles.length} archivos encontrados.`, 'info');

                const result = await processFolderModpack(chapterFiles, log);
                if (!isCurrent()) return;

                if (result.count === 0) {
                    log("No se encontraron textos traducibles en las misiones.", 'warning');
                    return;
                }

                setModpackOverrides(result.overridesZip);

                const jsonContent = JSON.stringify(result.langJson, null, 2);
                setFileContent(jsonContent);

                const virtualPath = "ftbquests/lang/en_us.json";
                setQuestSource({ path: virtualPath, content: jsonContent });
                setFilesInJar([virtualPath]);
                setCurrentPath(virtualPath);

                log(`Extracción completada. ${result.count} archivos procesados. ${Object.keys(result.langJson).length} textos extraídos.`, 'success');
            }
        } catch (e) {
            console.error(e);
            if (!isCurrent()) return;
            log("Error procesando la carpeta del modpack: " + e.message, 'error');
        }
    };

    return {
        contentReport, contentAnalysisStatus, analyzeContent,
        isStandaloneJSON,
        files, setFiles,
        filesInJar, setFilesInJar,
        currentPath, setCurrentPath,
        fileContent, setFileContent,
        isModpack, setIsModpack,
        questSource,
        modpackOverrides, setModpackOverrides,
        hardcodedMode, setHardcodedMode,
        basePacks, setBasePacks,
        fileStatuses, setFileStatuses,
        translationDelay, setTranslationDelay,
        autoRateLimit, setAutoRateLimit,
        langFileMap,
        handleBasePacks,
        handleFile,
        handleSelectFile,
        getArchive: (file = files[0]) => archiveCache.current.get(file),
        handleFolder
    };
};
