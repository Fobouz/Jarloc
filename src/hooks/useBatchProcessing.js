import { checkpointId, loadCheckpoint, saveCheckpoint, exportCheckpoints, importCheckpoints } from '../core/storage/batchProgressStore.js';
import { languagePaths, localeFor, translateModLanguages, combineResourcePacks, selectBatchResourcePaths } from '../core/processors/modpackLanguages.js';
import { useState, useRef, useEffect } from 'react';
import JSZip from 'jszip';
import { processModpack, normalizeLegacyQuestPath } from '../core/processors/modpackProcessor';
import { isFTBSourceLanguage, buildFTBLanguageFiles } from '../core/exporters/ftbLanguage.js';
import { parseLang, stringifyLang } from '../core/parsers/langParser';
import { parseToml, stringifyToml } from '../core/parsers/tomlParser';
import { parseYaml, stringifyYaml } from '../core/parsers/yamlParser';
import { extractTranslatableStrings, applyTranslationsToConfig } from '../core/processors/configProcessor';
import { extractPatchouliStrings, applyPatchouliTranslations } from '../core/processors/patchouliProcessor';
import { extractJavaStrings, injectJavaTranslations } from '../core/processors/javaInjector';
import { translatedResourcePath } from '../core/exporters/resourcePaths';
import { parseStandaloneJSON, standaloneOutputName } from '../core/parsers/standaloneJSON';
import { parseModLanguageJSON } from '../core/parsers/modLanguageJSON.js';
import { decodeText } from '../utils/encoding';
import { validatePrismBook } from '../core/exporters/prismResourcePack.js';
import { createOperationGate } from '../core/translation/integrity';
import { guideMEPath, extractGuideMEStrings, applyGuideMETranslations } from '../core/processors/guideME.js';
import { ftbMemoryFormat } from '../core/translation/memoryContext.js';

export const useBatchProcessing = (
    processSingleFileTranslation,
    selectedModel,
    targetLang,
    localUrl,
    selectedModelRef, // Need ref for runtime switching
    basePacks,
    log,
    translationDelay = 1500, // New: configurable delay between chunks
    engineKey = 'api',
    hardcodedMode = false
) => {
    const [reuseExisting, setReuseExisting] = useState(false);
    const [minecraftVersion, setMinecraftVersion] = useState('1.20.1');
    const [batchMode, setBatchMode] = useState(false);
    const [batchFiles, setBatchFiles] = useState([]); // { name, file, status: 'pending'|'translating'|'done'|'error', result: blob }
    const [batchStatus, setBatchStatus] = useState('idle'); // 'idle' | 'running' | 'paused' | 'stopped'
    const batchStatusRef = useRef(batchStatus);
    const runnerRef = useRef(null);
    const batchControllerRef = useRef(null);
    const gateRef = useRef(null);
    if (!gateRef.current) gateRef.current = createOperationGate();
    const contextRef = useRef(null);
    contextRef.current = { files: batchFiles.map(entry => entry.file), targetLang, engineKey, reuseExisting };
    const previousContextRef = useRef(contextRef.current);

    useEffect(() => () => batchControllerRef.current?.abort(), []);

    useEffect(() => {
        const previous = previousContextRef.current;
        const current = contextRef.current;
        previousContextRef.current = current;
        const sourceChanged = previous.reuseExisting !== current.reuseExisting || previous.targetLang !== current.targetLang || previous.files.length !== current.files.length || previous.files.some((file, index) => file !== current.files[index]);
        if (sourceChanged) {
            batchControllerRef.current?.abort();
            batchControllerRef.current = null;
            gateRef.current.start();
            batchStatusRef.current = 'idle';
            // External queue/locale changes invalidate completed and in-flight results.
            setBatchStatus('idle');
            setBatchFiles(prev => prev.map(entry => ({ ...entry, status: 'pending', result: null, summary: '', resourcePack: false, resultName: null, retryable: false, pendingTranslations: [] })));
        } else if (previous.engineKey !== current.engineKey) {
            // A different engine invalidates the old runner, not validated output.
            // Per-key checkpoints survive too; resume starts with current settings.
            batchControllerRef.current?.abort();
            batchControllerRef.current = null;
            gateRef.current.start();
            if (batchStatusRef.current === 'running' || batchStatusRef.current === 'paused') {
                batchStatusRef.current = 'paused';
                setBatchStatus('paused');
            }
            setBatchFiles(prev => prev.map(entry => entry.status === 'translating' ? { ...entry, status: 'pending' } : entry));
        }
    }, [batchFiles, targetLang, engineKey, reuseExisting]);

    useEffect(() => {
        batchStatusRef.current = batchStatus;
    }, [batchStatus]);

    const delay = (ms, signal) => {
        if (!signal) return new Promise(resolve => setTimeout(resolve, ms));
        if (signal.aborted) return Promise.resolve();
        return new Promise(resolve => {
            const onAbort = () => { clearTimeout(timer); resolve(); };
            const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(); }, ms);
            signal.addEventListener('abort', onAbort, { once: true });
        });
    };

    const handlePauseBatch = () => { batchStatusRef.current = 'paused'; setBatchStatus('paused'); };
    const handleResumeBatch = () => {
        if (runnerRef.current?.()) {
            batchStatusRef.current = 'running';
            setBatchStatus('running');
        } else {
            void handleBatchTranslate();
        }
    };
    const handleStopBatch = () => {
        batchControllerRef.current?.abort();
        batchControllerRef.current = null;
        gateRef.current.start();
        batchStatusRef.current = 'stopped';
        setBatchStatus('stopped');
        setBatchFiles(prev => prev.map(entry => entry.status === 'translating' ? { ...entry, status: 'pending', result: null } : entry));
    };
    const handleClearBatch = () => {
        batchControllerRef.current?.abort();
        batchControllerRef.current = null;
        gateRef.current.start();
        batchStatusRef.current = 'stopped';
        setBatchFiles([]);
        setBatchStatus('idle');
        setBatchMode(false);
    };

    const handleBatchTranslate = async () => {
        if (batchFiles.length === 0) return;
        batchControllerRef.current?.abort();
        const controller = new AbortController();
        batchControllerRef.current = controller;
        const isLatest = gateRef.current.start();
        const sourceFiles = batchFiles.map(entry => entry.file);
        const isActive = () => isLatest() && contextRef.current.reuseExisting === reuseExisting && contextRef.current.engineKey === engineKey && contextRef.current.targetLang === targetLang &&
            contextRef.current.files.length === sourceFiles.length &&
            sourceFiles.every((file, index) => file === contextRef.current.files[index]) && batchStatusRef.current !== 'stopped';
        const operationStatusRef = { get current() { return isActive() ? batchStatusRef.current : 'stopped'; } };
        runnerRef.current = isActive;
        batchStatusRef.current = 'running';
        setBatchStatus('running');

        // Resume may replace a paused runner with a request still in flight.
        // Its generation is invalidated above; retry only its unfinished entry.
        const newBatchFiles = batchFiles.map(entry => ({ ...entry, status: entry.status === 'translating' ? 'pending' : entry.status }));

        try {
        for (let i = 0; i < newBatchFiles.length; i++) {
            if (!isActive()) break;

            while (batchStatusRef.current === 'paused') {
                if (!isActive()) break;
                await delay(500, controller.signal);
            }

            if (!isActive()) break;

            if (newBatchFiles[i].status === 'pending' || newBatchFiles[i].status === 'error' || newBatchFiles[i].retryable) {
                newBatchFiles[i].status = 'translating';
                newBatchFiles[i].retryable = false;
                newBatchFiles[i].pendingTranslations = [];
                newBatchFiles[i].result = null;
                newBatchFiles[i].summary = '';
                if (isActive()) setBatchFiles([...newBatchFiles]);

                let translationRequested = false;
                let pendingLanguages = 0;
                const recordFallback = path => entry => {
                    pendingLanguages++;
                    newBatchFiles[i].retryable = true;
                    newBatchFiles[i].pendingTranslations.push({ path, key: entry.key, reason: entry.reason || 'Respuesta local inválida; original conservado' });
                };
                try {
                    if (/\.json$/i.test(newBatchFiles[i].name)) {
                        const text = decodeText(await newBatchFiles[i].file.arrayBuffer());
                        const source = parseStandaloneJSON(text);
                        if (!isActive()) break;
                        translationRequested = true;
                        const result = await processSingleFileTranslation(JSON.stringify(source), selectedModelRef?.current || selectedModel, targetLang, localUrl, true, operationStatusRef, translationDelay, newBatchFiles[i].name, { path: newBatchFiles[i].name, content: text, onFallback: recordFallback(newBatchFiles[i].name) }, controller.signal);
                        if (!isActive()) break;
                        newBatchFiles[i].result = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json;charset=utf-8' });
                        newBatchFiles[i].resultName = standaloneOutputName(newBatchFiles[i].name, targetLang);
                        newBatchFiles[i].summary = pendingLanguages ? `Traducido · ${pendingLanguages} pendientes con original` : '';
                        newBatchFiles[i].status = pendingLanguages ? 'warning' : 'done';
                    } else {
                        const tempZip = new JSZip();
                        const loadedZip = await tempZip.loadAsync(newBatchFiles[i].file);
                        const isFTB = Object.keys(loadedZip.files).some(path => path.includes('config/ftbquests/quests/chapters/') || isFTBSourceLanguage(path));

                        let finalTranslation = null;

                        if (isFTB) {
                            log(`[Batch] Procesando Modpack: ${newBatchFiles[i].name}`, 'info');
                            const result = await processModpack(newBatchFiles[i].file);
                            if (result.count > 0) {
                                const jsonContent = JSON.stringify(result.langJson, null, 2);
                                translationRequested = true;
                                // Pass batchStatusRef to processSingleFileTranslation
                                finalTranslation = await processSingleFileTranslation(jsonContent, selectedModelRef?.current || selectedModel, targetLang, localUrl, true, operationStatusRef, translationDelay, `${newBatchFiles[i].name}:FTB`, { memoryResource: 'ftbquests/lang/en_us.json', memoryFormat: ftbMemoryFormat(result.langFileMap), onFallback: recordFallback('ftbquests/lang/en_us.json') }, controller.signal);

                                const miniZip = new JSZip();
                                const overridesFiles = Object.keys(result.overridesZip.files);
                                const seenOverrides = new Set();
                                for (const path of overridesFiles) {
                                    if (!result.overridesZip.files[path].dir) {
                                        const targetPath = normalizeLegacyQuestPath(path);
                                        if (seenOverrides.has(targetPath.toLowerCase())) throw new Error(`Conflicto de ruta al normalizar misión legacy: ${targetPath}`);
                                        seenOverrides.add(targetPath.toLowerCase());
                                        const content = await result.overridesZip.file(path).async('string');
                                        miniZip.file(targetPath, content);
                                    }
                                }
                                const langCode = localeFor(targetLang);
                                if (result.langFileMap) {
                                    for (const [path, content] of Object.entries(buildFTBLanguageFiles(finalTranslation, result.langFileMap, targetLang))) miniZip.file(path, content);
                                } else miniZip.file(`kubejs/assets/kubejs/lang/${langCode}.json`, JSON.stringify(finalTranslation, null, 2));

                                const blob = await miniZip.generateAsync({ type: "blob" });
                                if (!isActive()) throw new Error('Traducción detenida por el usuario.');
                                newBatchFiles[i].result = blob;
                                newBatchFiles[i].summary = pendingLanguages ? `Traducido · ${pendingLanguages} pendientes con original` : '';
                                newBatchFiles[i].status = pendingLanguages ? 'warning' : 'done';
                            } else {
                                newBatchFiles[i].status = 'warning';
                            }

                        } else {
                            log('[Batch] Traduciendo: ' + newBatchFiles[i].name, 'info');
                            const paths = Object.keys(loadedZip.files).filter(path => !loadedZip.files[path].dir);
                            const { selected: resourcePaths, warnings: selectionWarnings } = selectBatchResourcePaths(paths);
                            for (const warning of selectionWarnings) log(`[Batch] ${newBatchFiles[i].name}: ${warning}`, 'warning');
                            let multiClassSkipped = false;
                            if (!resourcePaths.length) {
                                const classPaths = paths.filter(path => path.endsWith('.class'));
                                if (classPaths.length > 1) {
                                    multiClassSkipped = true;
                                    newBatchFiles[i].status = 'warning';
                                    newBatchFiles[i].summary = 'Sin archivos de idioma ni guías (Batch .class múltiple no validado)';
                                    log(`[Batch] ${newBatchFiles[i].name}: sin archivos de idioma ni guías (Batch .class múltiple no validado) - Omitido.`, 'warning');
                                } else if (hardcodedMode && classPaths.length === 1) {
                                    resourcePaths.push(classPaths[0]);
                                }
                            }
                            if (!resourcePaths.length) {
                                if (!multiClassSkipped) {
                                    newBatchFiles[i].status = 'warning';
                                    log('[Batch] No se encontró archivo traducible en ' + newBatchFiles[i].name, 'warning');
                                }
                            } else {
                                const miniZip = new JSZip();
                                const packOnly = resourcePaths.every(path => guideMEPath(path) || /^assets\/[^/]+\/(lang\/|patchouli_books\/)/.test(path));
                                for (const pack of packOnly ? [] : basePacks || []) {
                                    try {
                                        const packZip = await new JSZip().loadAsync(pack);
                                        for (const [path, entry] of Object.entries(packZip.files)) {
                                            if (!isActive()) break;
                                            if (!entry.dir) miniZip.file(path, await entry.async('uint8array'));
                                        }
                                    } catch (error) {
                                        log('[Batch] Error leyendo pack base ' + pack.name + ': ' + error.message, 'warning');
                                    }
                                }
                                const languageSources = languagePaths(loadedZip);
                                const writtenOutputs = new Set();
                                // Hy-MT2 retains full-resource validation and fallback reports; no fallback is cached as a successful translation.
                                if (languageSources.length) {
                                    const id = await checkpointId(newBatchFiles[i].file, localeFor(targetLang));
                                    if (!isActive()) break;
                                    let checkpoint;
                                    try { checkpoint = await loadCheckpoint(id); }
                                    catch (error) { throw new Error('PAUSE_REQUESTED: no se pudo recuperar el progreso: ' + error.message); }
                                    const assertActive = () => { if (!isActive()) throw new Error('Traducción detenida por el usuario.'); };
                                    const result = await translateModLanguages(loadedZip, targetLang, async (content, path, acceptUnit, chunkMeta) => {
                                        translationRequested = true;
                                        if (chunkMeta && chunkMeta.totalChunks > 1) {
                                            const remainingKeys = Math.max(0, chunkMeta.totalKeys - chunkMeta.chunkIndex * 25);
                                            log(`[Batch] ${newBatchFiles[i].name}: bloque ${chunkMeta.chunkIndex + 1}/${chunkMeta.totalChunks} (${remainingKeys}/${chunkMeta.totalKeys} claves restantes)...`, 'info');
                                        }
                                        return processSingleFileTranslation(JSON.stringify(content), selectedModelRef.current || selectedModel, targetLang, localUrl, true, operationStatusRef, translationDelay, newBatchFiles[i].name + ':' + path, {
                                            memoryResource: path,
                                            workload: chunkMeta,
                                            ...(acceptUnit ? { onValidated: (keyPath, value) => acceptUnit(keyPath[0], value) } : {}),
                                            onFallback: entry => chunkMeta?.reportFallback?.(entry.keyPath?.[0] ?? entry.key, entry.reason)
                                        }, controller.signal);
                                    }, checkpoint, async () => {
                                        while (batchStatusRef.current === 'paused' && isActive()) await delay(250, controller.signal);
                                        assertActive();
                                    }, async (files, progress) => {
                                        assertActive();
                                        try { await saveCheckpoint(id, files); }
                                        catch (error) { throw new Error('PAUSE_REQUESTED: no se pudo guardar el progreso: ' + error.message); }
                                        assertActive();
                                        newBatchFiles[i].summary = progress.translated + ' nuevos · ' + progress.reused + ' reutilizados · Guardado' + (progress.pending ? ` · ${progress.pending} pendientes con original` : '');
                                        setBatchFiles([...newBatchFiles]);
                                    }, {
                                        reuseExisting, assertActive,
                                        unitCheckpoints: engineKey !== 'api',
                                        continueOnTranslationError: engineKey !== 'api',
                                        onSourceRepair: repair => log(repair.kind === 'non-string-values' ? `[Fuente] ${repair.path}: ${repair.reason}` : `[Fuente] ${repair.path}: duplicado ${repair.key} resuelto explícitamente para SHA-256 ${repair.sha256}. ${repair.reason}`, 'warning'),
                                        onIgnoredExisting: entry => log(`[Idioma incluido] ${entry.path}: ${entry.key} necesita nueva traducción por variables o formato distintos.`, 'warning'),
                                        onIgnoredSaved: entry => log(`[Progreso guardado] ${entry.path}: ${entry.key} descartado por residuo de instrucciones; se retraducirá.`, 'warning')
                                    });
                                    pendingLanguages = result.pending.length;
                                    newBatchFiles[i].pendingTranslations = result.pending;
                                    newBatchFiles[i].retryable = pendingLanguages > 0;
                                    if (pendingLanguages) log(`[Batch] ${newBatchFiles[i].name}: ${pendingLanguages} cadenas pendientes; se conserva el original y continúa el lote.`, 'warning');
                                    for (const [path, entry] of Object.entries(result.zip.files)) {
                                        if (!entry.dir) {
                                            writtenOutputs.add(path);
                                            miniZip.file(path, await entry.async('uint8array'));
                                        }
                                    }
                                }
                                for (const langPath of resourcePaths.filter(path => !languageSources.includes(path))) {
                                    while (batchStatusRef.current === 'paused' && isActive()) await delay(250, controller.signal);
                                    if (!isActive()) break;
                                    const outputPath = translatedResourcePath(langPath, targetLang);
                                    if (writtenOutputs.has(outputPath)) {
                                        log(`[Batch] ${newBatchFiles[i].name}: se omite ${langPath} porque ${outputPath} ya fue generado.`, 'warning');
                                        continue;
                                    }
                                    let buffer = null;
                                    let text = '';
                                    let source;
                                    if (langPath.endsWith('.class')) {
                                        buffer = await loadedZip.file(langPath).async('uint8array');
                                        source = await extractJavaStrings(buffer, langPath.split('/').pop(), log);
                                    } else {
                                        text = await loadedZip.file(langPath).async('string');
                                        if (langPath.endsWith('.lang')) source = parseLang(text);
                                        else if (langPath.endsWith('.toml')) source = extractTranslatableStrings(parseToml(text));
                                        else if (/\.ya?ml$/.test(langPath)) source = extractTranslatableStrings(parseYaml(text));
                                        else if (guideMEPath(langPath)) source = extractGuideMEStrings(text);
                                        else if (langPath.includes('patchouli_books/')) source = extractPatchouliStrings(JSON.parse(text));
                                        else source = langPath.includes('/lang/') ? await parseModLanguageJSON(text, langPath, repair => log(`[Fuente] ${repair.path}: ${repair.reason}`, 'warning')) : JSON.parse(text);
                                    }
                                    if (!isActive()) break;
                                    const hasEntries = Array.isArray(source) ? source.length > 0 : Object.keys(source || {}).length > 0;
                                    if (!hasEntries) {
                                        finalTranslation = source;
                                    } else {
                                        translationRequested = true;
                                        try {
                                            finalTranslation = await processSingleFileTranslation(JSON.stringify(source), selectedModelRef?.current || selectedModel, targetLang, localUrl, true, operationStatusRef, translationDelay, `${newBatchFiles[i].name}:${langPath}`, {
                                                path: langPath, content: text,
                                                onFallback: recordFallback(langPath)
                                            }, controller.signal);
                                        } catch (error) {
                                            if (!isActive() || engineKey === 'api' || !packOnly || error.checkpointFailure) throw error;
                                            finalTranslation = source;
                                            const pending = Object.keys(source).map(key => ({ path: langPath, key, reason: 'Recurso no completado; original conservado' }));
                                            pendingLanguages += pending.length;
                                            newBatchFiles[i].retryable = true;
                                            newBatchFiles[i].pendingTranslations.push(...pending);
                                            log(`[Batch] ${langPath}: se conserva el recurso original y continúa el lote. ${error.message}`, 'warning');
                                        }
                                    }
                                    if (!isActive()) break;
                                    if (writtenOutputs.has(outputPath)) {
                                        log(`[Batch] ${newBatchFiles[i].name}: se omite ${langPath} porque ${outputPath} ya fue generado.`, 'warning');
                                        continue;
                                    }
                                    writtenOutputs.add(outputPath);
                                    if (langPath.endsWith('.lang')) miniZip.file(outputPath, stringifyLang(finalTranslation));
                                    else if (langPath.endsWith('.toml')) miniZip.file(outputPath, stringifyToml(applyTranslationsToConfig(parseToml(text), finalTranslation)));
                                    else if (/\.ya?ml$/.test(langPath)) miniZip.file(outputPath, stringifyYaml(applyTranslationsToConfig(parseYaml(text), finalTranslation)));
                                    else if (guideMEPath(langPath)) miniZip.file(outputPath, applyGuideMETranslations(text, finalTranslation));
                                    else if (langPath.includes('patchouli_books/')) miniZip.file(outputPath, JSON.stringify(applyPatchouliTranslations(JSON.parse(text), finalTranslation), null, 2));
                                    else if (langPath.endsWith('.class')) miniZip.file(outputPath, await injectJavaTranslations(buffer, finalTranslation, langPath.split('/').pop(), log));
                                    else miniZip.file(outputPath, JSON.stringify(finalTranslation, null, 2));
                                }
                                if (!isActive()) break;
                                if (packOnly) miniZip.file('pack.mcmeta', JSON.stringify({ pack: { pack_format: 15, description: 'JarLoc · Minecraft 1.20.1' } }));
                                const blob = await miniZip.generateAsync({ type: 'blob' });
                                if (!isActive()) break;
                                newBatchFiles[i].resourcePack = packOnly;
                                newBatchFiles[i].locale = localeFor(targetLang);
                                newBatchFiles[i].result = blob;
                                if (pendingLanguages) newBatchFiles[i].summary = (newBatchFiles[i].summary || 'Recursos procesados').replace(/ · \d+ pendientes con original$/, '') + ` · ${pendingLanguages} pendientes con original`;
                                newBatchFiles[i].status = pendingLanguages ? 'warning' : 'done';
                            }
                        }

                    }
                } catch (err) {
                    if (!isActive()) break;
                    console.error(err);
                    const errorMsg = err.message.toLowerCase();

                    // Check if it's an AI/network error (should pause) vs corrupted file (should skip)
                    const isAIError =
                        errorMsg.includes('fetch') ||
                        errorMsg.includes('network') ||
                        errorMsg.includes('rate') ||
                        errorMsg.includes('limit') ||
                        errorMsg.includes('quota') ||
                        errorMsg.includes('429') ||
                        errorMsg.includes('500') ||
                        errorMsg.includes('503') ||
                        errorMsg.includes('timeout') ||
                        errorMsg.includes('api') ||
                        errorMsg.includes('token') ||
                        errorMsg.includes('pause_requested');

                    if (batchStatusRef.current === 'stopped') {
                        newBatchFiles[i].status = 'pending';
                        newBatchFiles[i].result = null;
                    } else if (engineKey !== 'api' && translationRequested && !err.checkpointFailure) {
                        // Unsupported/failed resources remain supplied by the original mod.
                        newBatchFiles[i].status = 'warning';
                        newBatchFiles[i].result = null;
                        newBatchFiles[i].summary = 'Original conservado · Pendiente de traducción';
                        newBatchFiles[i].retryable = true;
                        newBatchFiles[i].pendingTranslations = [{ path: null, reason: 'Recurso no completado; se conserva el mod original.' }];
                        log(`[Batch] ${newBatchFiles[i].name}: original conservado; continúa con el siguiente mod. ${err.message}`, 'warning');
                    } else if (isAIError || translationRequested) {
                        // AI/Network error - PAUSE for retry
                        log(`[Batch] Error de IA en ${newBatchFiles[i].name}: ${err.message}`, 'error');
                        newBatchFiles[i].status = 'error';
                        newBatchFiles[i].result = null;
                        batchStatusRef.current = 'paused';
                        setBatchStatus('paused');
                        log(`[Batch] ⏸️ PAUSADO - Error de IA/Red. Revisa y pulsa Reanudar para reintentar.`, 'warning');
                    } else {
                        // Corrupted file - SKIP and continue
                        log(`[Batch] Archivo corrupto/inválido: ${newBatchFiles[i].name}: ${err.message} - Saltando...`, 'warning');
                        newBatchFiles[i].status = 'warning';
                        // Don't pause, just continue to next file
                    }
                }

                if (isActive()) setBatchFiles([...newBatchFiles]);
                if (isActive() && batchStatusRef.current === 'paused') i--;
            }
        }

        if (isActive() && batchStatusRef.current !== 'paused') {
            setBatchStatus('idle');
        }
        } finally {
            if (batchControllerRef.current === controller) batchControllerRef.current = null;
            if (isLatest()) runnerRef.current = null;
        }
    };

    const createBatchCombineOptions = () => {
        const langConflicts = new Map();
        return {
            options: {
                patchouliConflictPolicy: 'last-wins',
                onPatchouliConflict: ({ path }) => log(`[Batch] Colisión Patchouli resuelta por orden de carga: ${path}`, 'warning'),
                langConflictPolicy: 'last-wins',
                onLangConflict: ({ path, key }) => {
                    if (!langConflicts.has(path)) langConflicts.set(path, []);
                    langConflicts.get(path).push(key);
                }
            },
            flushWarnings: () => {
                for (const [path, keys] of langConflicts.entries()) {
                    const sample = keys.slice(0, 5).join(', ') + (keys.length > 5 ? ', ...' : '');
                    log(`[Batch] Colisión de idioma resuelta por orden de carga en ${path}: ${keys.length} clave(s) (${sample}).`, 'warning');
                }
            }
        };
    };

    const preparePrismResources = async version => {
        if (batchStatusRef.current !== 'idle' || !batchFiles.length || batchFiles.some(file => !['done', 'warning'].includes(file.status) || !file.resourcePack || !file.result)) throw new Error('Terminá el lote de idiomas y libros antes de instalarlo en Prism.');
        if (basePacks.length) throw new Error('La instalación guiada admite solo traducciones. Descargá el lote para incluir tus paquetes base.');
        if (batchFiles.some(file => file.locale !== localeFor(targetLang))) throw new Error('El idioma del lote no coincide con el seleccionado.');
        for (const file of batchFiles) {
            const output = await JSZip.loadAsync(file.result);
            const books = new Set(Object.keys(output.files).map(path => path.match(/^(assets\/[a-z0-9_.-]+\/patchouli_books\/[a-z0-9_.-]+)\//)?.[1]).filter(Boolean));
            if (books.size) {
                const original = await JSZip.loadAsync(file.file);
                for (const root of books) await validatePrismBook(original, root);
            }
        }
        const { options, flushWarnings } = createBatchCombineOptions();
        const combined = await combineResourcePacks(batchFiles.map(file => file.result), [], version, options);
        flushWarnings();
        return combined.generateAsync({ type: 'uint8array' });
    };

    // Download all completed translations as a ZIP
    const handleDownloadAll = async () => {
        const completedFiles = batchFiles.filter(f => ['done', 'warning'].includes(f.status) && f.result);
        if (completedFiles.length === 0) {
            log('[Batch] No hay archivos completados para descargar.', 'warning');
            return;
        }

        try {
            const megaZip = new JSZip();

            const languagePacks = completedFiles.filter(file => file.resourcePack);
            const otherFiles = completedFiles.filter(file => !file.resourcePack);
            let downloadZip = megaZip;
            if (languagePacks.length) {
                if (new Set(languagePacks.map(file => file.locale)).size !== 1) throw new Error('El lote contiene idiomas distintos.');
                const { options, flushWarnings } = createBatchCombineOptions();
                const combined = await combineResourcePacks(languagePacks.map(file => file.result), basePacks, minecraftVersion, options);
                flushWarnings();
                if (!otherFiles.length) downloadZip = combined;
                else megaZip.file(`Jarloc-resourcepack-${minecraftVersion}.zip`, await combined.generateAsync({ type: 'uint8array' }));
            }
            const pending = batchFiles.filter(file => file.pendingTranslations?.length).map(file => ({ mod: file.name, entries: file.pendingTranslations }));
            if (pending.length) downloadZip.file('jarloc-pendientes.json', JSON.stringify({ version: 1, locale: localeFor(targetLang), files: pending }, null, 2));
            const usedNames = new Set();
            for (const [index, file] of otherFiles.entries()) {
                // Each file.result is already a blob/zip, add it to the mega zip
                let fileName = file.resultName || file.name.replace(/\.(jar|zip|mrpack)$/i, '_translated.zip');
                if (usedNames.has(fileName)) fileName = `${index + 1}/${fileName}`;
                usedNames.add(fileName);
                megaZip.file(fileName, file.result);
            }

            const blob = await downloadZip.generateAsync({ type: 'blob' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `jarloc_batch_${completedFiles.length}_mods.zip`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            log(`[Batch] Descargados ${completedFiles.length} resultados validados${pending.length ? `; ${pending.length} mods conservan textos pendientes.` : '.'}`, pending.length ? 'warning' : 'success');
        } catch (err) {
            log(`[Batch] Error al descargar: ${err.message}`, 'error');
        }
    };

    const handleExportProgress = async () => {
        try {
            const backup = await exportCheckpoints();
            const url = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }));
            const link = document.createElement('a');
            link.href = url; link.download = 'Jarloc-progreso-modpacks.json'; link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            log('Copia de progreso: ' + backup.entries.length + ' archivos.', 'success');
        } catch (error) { log('No se pudo exportar el progreso: ' + error.message, 'error'); }
    };
    const handleImportProgress = async event => {
        if (batchStatusRef.current === 'running' || batchStatusRef.current === 'paused') return;
        const file = event.target.files?.[0];
        if (!file) return;
        try {
            if (file.size > 50 * 1024 * 1024) throw new Error('La copia supera 50 MB');
            const count = await importCheckpoints(JSON.parse(await file.text()));
            log('Progreso importado para ' + count + ' archivos. Selecciona los mismos mods e idioma para continuar.', 'success');
        } catch (error) { log('No se pudo importar el progreso: ' + error.message, 'error'); }
        event.target.value = '';
    };

    const handleReexportCached = async () => {
        if (batchStatusRef.current === 'running' || batchStatusRef.current === 'paused' || !batchFiles.length) return;
        const isLatest = gateRef.current.start();
        const sourceFiles = batchFiles.map(entry => entry.file);
        const isActive = () =>
            isLatest() &&
            batchStatusRef.current !== 'running' &&
            batchStatusRef.current !== 'paused' &&
            contextRef.current.reuseExisting === reuseExisting &&
            contextRef.current.targetLang === targetLang &&
            contextRef.current.files.length === sourceFiles.length &&
            sourceFiles.every((file, index) => file === contextRef.current.files[index]);

        const locale = localeFor(targetLang);
        const updatedFiles = batchFiles.map(entry => ({ ...entry }));
        const isPackResourcePath = path => guideMEPath(path) || /^assets\/[^/]+\/(lang\/|patchouli_books\/)/.test(path);
        let rebuiltCount = 0;

        for (let i = 0; i < updatedFiles.length; i++) {
            if (!isActive()) return;
            const entry = updatedFiles[i];
            if (/\.json$/i.test(entry.name)) continue;

            let loadedZip;
            try {
                loadedZip = await new JSZip().loadAsync(entry.file);
            } catch {
                continue;
            }
            if (!isActive()) return;

            const isFTB = Object.keys(loadedZip.files).some(path => path.includes('config/ftbquests/quests/chapters/') || isFTBSourceLanguage(path));
            if (isFTB) continue;

            const languageSources = languagePaths(loadedZip);
            if (!languageSources.length) continue;

            const id = await checkpointId(entry.file, locale);
            if (!isActive()) return;
            let checkpoint;
            try {
                checkpoint = await loadCheckpoint(id);
            } catch (error) {
                log(`[Batch] ${entry.name}: no se pudo leer la caché (${error.message}).`, 'warning');
                continue;
            }
            if (!isActive()) return;

            try {
                const miniZip = new JSZip();
                let existingResultHadNonPack = false;
                if (entry.result) {
                    try {
                        const existingZip = await JSZip.loadAsync(entry.result);
                        for (const [path, zipEntry] of Object.entries(existingZip.files)) {
                            if (!isActive()) return;
                            if (zipEntry.dir || path === 'pack.mcmeta') continue;
                            if (!isPackResourcePath(path)) existingResultHadNonPack = true;
                            miniZip.file(path, await zipEntry.async('uint8array'));
                        }
                    } catch {
                        // Rebuild language files cleanly if an earlier blob cannot be reopened.
                    }
                }

                const result = await translateModLanguages(
                    loadedZip,
                    targetLang,
                    async () => {
                        throw new Error('Sin traducción en caché; original conservado');
                    },
                    checkpoint,
                    async () => {},
                    async () => {},
                    {
                        reuseExisting,
                        assertActive: () => { if (!isActive()) throw new Error('Reexportación cancelada.'); },
                        unitCheckpoints: true,
                        continueOnTranslationError: true,
                        onSourceRepair: repair => log(repair.kind === 'non-string-values' ? `[Fuente] ${repair.path}: ${repair.reason}` : `[Fuente] ${repair.path}: duplicado ${repair.key} resuelto explícitamente para SHA-256 ${repair.sha256}. ${repair.reason}`, 'warning'),
                        onIgnoredExisting: item => log(`[Idioma incluido] ${item.path}: ${item.key} necesita nueva traducción por variables o formato distintos.`, 'warning'),
                        onIgnoredSaved: item => log(`[Progreso guardado] ${item.path}: ${item.key} descartado por residuo de instrucciones; requiere revisión.`, 'warning')
                    }
                );
                if (!isActive()) return;

                for (const [path, zipEntry] of Object.entries(result.zip.files)) {
                    if (!zipEntry.dir) miniZip.file(path, await zipEntry.async('uint8array'));
                }

                const packOnly = !existingResultHadNonPack;
                if (packOnly) {
                    miniZip.file('pack.mcmeta', JSON.stringify({ pack: { pack_format: minecraftVersion === '1.21.1' ? 34 : 15, description: `JarLoc · Minecraft ${minecraftVersion}` } }));
                }

                const blob = await miniZip.generateAsync({ type: 'blob' });
                if (!isActive()) return;

                const languageSourceSet = new Set(languageSources);
                const preservedPending = entry.result && Array.isArray(entry.pendingTranslations)
                    ? entry.pendingTranslations.filter(item => item.path && !languageSourceSet.has(item.path))
                    : [];
                const allPending = [...preservedPending, ...result.pending];

                updatedFiles[i] = {
                    ...entry,
                    result: blob,
                    resourcePack: packOnly,
                    locale,
                    pendingTranslations: allPending,
                    retryable: allPending.length > 0,
                    status: allPending.length > 0 ? 'warning' : 'done',
                    summary: `${result.reused} reutilizados desde caché` + (allPending.length ? ` · ${allPending.length} pendientes con original` : '')
                };
                rebuiltCount++;
            } catch (error) {
                if (!isActive()) return;
                log(`[Batch] ${entry.name}: no se pudo reconstruir desde caché (${error.message}).`, 'warning');
            }
        }

        if (!isActive()) return;
        setBatchFiles(updatedFiles);
        if (rebuiltCount > 0) {
            log(`[Batch] Exportación desde caché lista para ${rebuiltCount} archivo(s).`, 'success');
        } else {
            log('[Batch] No se encontraron archivos de idioma para exportar desde caché.', 'warning');
        }
    };

    return {
        reuseExisting, setReuseExisting, minecraftVersion, setMinecraftVersion, handleExportProgress, handleImportProgress,
        batchMode, setBatchMode,
        batchFiles, setBatchFiles,
        batchStatus, setBatchStatus,
        handleBatchTranslate,
        handlePauseBatch,
        handleResumeBatch,
        handleStopBatch,
        handleClearBatch,
        handleDownloadAll,
        handleReexportCached,
        preparePrismResources
    };
};
