import { useState, useRef, useEffect, useCallback } from 'react';
import { translateHyMT2Document } from '../core/translators/hymt2Document.js';
import { validateHyMT2ResourceInput } from '../core/translators/hymt2Resources.js';
import { parseModLanguageJSON, partitionLanguageDocument } from '../core/parsers/modLanguageJSON.js';
import { translateWithGemini } from '../core/translators/gemini';
import { translateWithLocalLLM } from '../core/translators/localLLM';
import { translateWithOpenAICompatible } from '../core/translators/openaiCompatible';
import { splitJson } from '../utils/helpers';
import { prepareTranslation, finalizeTranslation, translateChunks, createOperationGate } from '../core/translation/integrity';
import { retryTranslation } from '../core/translation/retry.js';
import { openDocumentProgress } from '../core/storage/documentProgress.js';
import { guideMEPath, extractGuideMEStrings, applyGuideMETranslations } from '../core/processors/guideME.js';
import { useTranslationTimer } from './useTranslationTimer.js';
import { openTranslationMemory } from '../core/storage/translationMemory.js';
import { partitionMemoryDocument, documentTextEntries } from '../core/translation/memoryDocument.js';
import { memoryContext } from '../core/translation/memoryContext.js';

export const useTranslation = (
    files,
    currentPath,
    fileContent,
    targetLang,
    selectedModel,
    providerRef,
    apiKeysRef,
    selectedModelRef,
    log,
    engineSettings = {}
) => {
    const timer = useTranslationTimer();
    const [translation, setTranslation] = useState('');
    const [translationsState, setTranslationsState] = useState({ map: {}, revision: 0 });
    const translationsMap = translationsState.map;
    const translationsRevision = translationsState.revision;
    const setTranslationsMap = useCallback((update) => {
        setTranslationsState(prev => {
            const nextMap = typeof update === 'function' ? update(prev.map) : update;
            if (nextMap === prev.map) return prev;
            return { map: nextMap, revision: prev.revision + 1 };
        });
    }, []);
    const [isTranslating, setIsTranslating] = useState(false);
    const [translationStatus, setTranslationStatus] = useState('idle'); // 'idle' | 'translating' | 'paused' | 'stopped'
    const [chunkProgress, setChunkProgress] = useState({ current: 0, total: 0 }); // For large file chunk tracking
    const [hyMT2Reports, setHyMT2Reports] = useState({});
    const activeControllerRef = useRef(null);
    const engineKey = engineSettings.provider === 'hymt2' ? JSON.stringify([engineSettings.url, engineSettings.model, engineSettings.apiKey]) : 'api';
    const translationStatusRef = useRef(translationStatus);
    const processingGateRef = useRef(null);
    const translationGateRef = useRef(null);
    if (!processingGateRef.current) processingGateRef.current = createOperationGate();
    if (!translationGateRef.current) translationGateRef.current = createOperationGate();
    const contextRef = useRef({ files, targetLang });
    contextRef.current = { files, targetLang, currentPath, engineKey };
    const isCurrentContext = (sourceFiles, locale) =>
        contextRef.current.files === sourceFiles && contextRef.current.targetLang === locale && contextRef.current.engineKey === engineKey;

    useEffect(() => {
        activeControllerRef.current?.abort();
        setHyMT2Reports({});
        processingGateRef.current.start();
        translationGateRef.current.start();
        setTranslationsState(prev => ({ map: {}, revision: prev.revision + 1 }));
        setTranslation('');
        setIsTranslating(false);
        translationStatusRef.current = 'idle';
        setTranslationStatus('idle');
        setChunkProgress({ current: 0, total: 0 });
        timer.resetTimer();
        return () => activeControllerRef.current?.abort();
    // The clock belongs to this source/language/provider operation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [files, targetLang, engineKey]);

    useEffect(() => {
        translationStatusRef.current = translationStatus;
    }, [translationStatus]);

    // Load existing translation from map if available when switching files
    useEffect(() => {
        if (currentPath && translationsMap[currentPath]) {
            setTranslation(translationsMap[currentPath]);
        } else {
            setTranslation('');
        }
    }, [currentPath, translationsMap]);

    const delay = (ms, signal) => {
        if (!signal) return new Promise(resolve => setTimeout(resolve, ms));
        if (signal.aborted) return Promise.resolve();
        return new Promise(resolve => {
            const onAbort = () => { clearTimeout(timerId); resolve(); };
            const timerId = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(); }, ms);
            signal.addEventListener('abort', onAbort, { once: true });
        });
    };

    const translateWithRetry = async (model, chunkContent, lang, localUrl, retries = 3, isActive = () => true, status = () => 'running', signal = null) => {
        return retryTranslation(async () => {
            const currentProvider = providerRef.current;
            const currentKeys = apiKeysRef.current;
            const currentModel = selectedModelRef.current || model;

            if (currentProvider === 'gemini') {
                return await translateWithGemini(currentKeys.gemini, currentModel, chunkContent, lang, { signal });
            } else if (currentProvider === 'local') {
                return await translateWithLocalLLM(localUrl, currentModel, chunkContent, lang, { signal });
            } else if (['groq', 'deepseek', 'openrouter'].includes(currentProvider)) {
                return await translateWithOpenAICompatible(currentProvider, currentKeys[currentProvider], currentModel, chunkContent, lang, { signal });
            }
            throw new Error('Proveedor de traducción desconocido.');
        }, {
            attempts: retries, isActive, status, signal,
            onRetry: ({ attempt, retries, delay }) => log(`Proveedor temporalmente no disponible. Reintento ${attempt}/${retries} en ${delay / 1000} s.`, 'warning')
        });
    };

    const processSingleFileTranslation = async (content, model, lang, localUrl, isBatchMode = false, batchStatusRef = null, chunkDelay = 1000, resourceId = currentPath || 'archivo', sourceDescriptor = null, externalSignal = null) => {
        const { texts: translatable, metadata } = partitionLanguageDocument(JSON.parse(content), sourceDescriptor?.path || resourceId);
        const isLatest = processingGateRef.current.start();
        const isActive = () => isLatest() && isCurrentContext(files, lang);
        const status = () => !isActive() ? 'stopped' : isBatchMode ? batchStatusRef?.current : translationStatusRef.current;

        activeControllerRef.current?.abort();
        const controller = new AbortController();
        activeControllerRef.current = controller;
        const callerSignal = externalSignal || sourceDescriptor?.signal || null;
        let onCallerAbort;
        if (callerSignal) {
            if (callerSignal.aborted) {
                controller.abort();
            } else {
                onCallerAbort = () => controller.abort();
                callerSignal.addEventListener('abort', onCallerAbort, { once: true });
            }
        }
        const monitor = setInterval(() => {
            if (!isActive() || status() === 'stopped') controller.abort();
        }, 50);

        const assertActive = () => {
            if (controller.signal.aborted || !isActive() || status() === 'stopped') throw new Error('Traducción detenida por el usuario.');
        };
        const waitActive = async () => { while (status() === 'paused') { await delay(50, controller.signal); assertActive(); } assertActive(); };

        try {
            await waitActive();
            const resourcePath = sourceDescriptor?.memoryResource || sourceDescriptor?.path || resourceId;
            let guideSource = sourceDescriptor?.content;
            if (guideMEPath(resourcePath) && guideSource === undefined && /\.(jar|zip)$/i.test(files[0]?.name || '')) {
                const { default: JSZip } = await import('jszip');
                const zip = engineSettings.getArchive ? await engineSettings.getArchive(files[0]) : await JSZip.loadAsync(files[0]);
                guideSource = await zip.file(resourcePath)?.async('string');
            }
            const checkMemoryUnit = (keyPath, value) => {
                if (guideMEPath(resourcePath)) {
                    if (typeof guideSource !== 'string') throw new Error('No se encuentra la fuente GuideME.');
                    applyGuideMETranslations(guideSource, { ...translatable, [keyPath[0]]: value });
                }
                return value;
            };
            const context = memoryContext(resourcePath, sourceDescriptor?.memoryFormat || (engineSettings.questSource?.path === resourceId ? engineSettings.questMemoryFormat : undefined));
            const memory = context && engineSettings.memoryEnabled !== false ? await openTranslationMemory(translatable, {
                ...context, lang, onError: () => log('No se pudo acceder a la memoria de traducciones. Se continúa con el proveedor; los checkpoints siguen disponibles.', 'warning')
            }) : null;
            await waitActive();
            if (providerRef.current === 'hymt2') {
                // Quest text is an extracted virtual document, not a JSON member of the ZIP.
                let originalResource = (sourceDescriptor?.path ? sourceDescriptor : null) || (!isBatchMode && engineSettings.questSource?.path === resourceId ? engineSettings.questSource : null);
                if (!originalResource && !isBatchMode && /\.(jar|zip)$/i.test(files[0]?.name || '') && (/\.(json|lang)$/i.test(resourceId) || guideMEPath(resourceId))) {
                    const { default: JSZip } = await import('jszip');
                    const { decodeText } = await import('../utils/encoding.js');
                    const zip = engineSettings.getArchive ? await engineSettings.getArchive(files[0]) : await JSZip.loadAsync(files[0]);
                    const entry = zip.file(resourceId);
                    if (!entry) throw new Error('No se encuentra la fuente original para validar Hy-MT2.');
                    originalResource = { path: resourceId, content: decodeText(await entry.async('uint8array')) };
                }
                if (originalResource && (/\.(json|lang)$/i.test(originalResource.path) || guideMEPath(originalResource.path))) {
                    if (/^assets\/[^/]+\/lang\/[^/]+\.json$/.test(originalResource.path)) {
                        const canonical = await parseModLanguageJSON(originalResource.content, originalResource.path, repair => log(`[Fuente] ${repair.path}: ${repair.reason}`, 'warning'));
                        originalResource = { ...originalResource, content: JSON.stringify(canonical) };
                    }
                    const { source } = validateHyMT2ResourceInput(originalResource.path, originalResource.content);
                    if (JSON.stringify(source) !== JSON.stringify(JSON.parse(content))) throw new Error('La extracción difiere de la fuente original; se detuvo Hy-MT2 para evitar pérdidas.');
                }
                controller.signal.throwIfAborted();
                // Language batches already provide their own durable per-key callback.
                // Other documents (including quest batches) use content-derived progress.
                const progress = !sourceDescriptor?.onValidated ? await openDocumentProgress(JSON.stringify(translatable), resourceId, model, lang) : null;
                controller.signal.throwIfAborted();
                const checkGuideUnit = (keyPath, value) => {
                    if (originalResource && guideMEPath(originalResource.path)) applyGuideMETranslations(originalResource.content, { ...translatable, [keyPath[0]]: value });
                    return value;
                };
                const result = await translateHyMT2Document(JSON.stringify(translatable), {
                    url: localUrl, model, lang, apiKey: apiKeysRef.current.hymt2,
                    signal: controller.signal, status,
                    getSaved: keyPath => {
                        const saved = progress?.get(keyPath) ?? memory?.get(keyPath);
                        if (saved === undefined) return undefined;
                        try { checkMemoryUnit(keyPath, saved); return checkGuideUnit(keyPath, saved); } catch { return undefined; }
                    },
                    onValidated: async (keyPath, value) => {
                        assertActive();
                        checkGuideUnit(keyPath, value);
                        checkMemoryUnit(keyPath, value);
                        if (progress) await progress.accept(keyPath, value);
                        assertActive();
                        await sourceDescriptor?.onValidated?.(keyPath, value);
                        assertActive();
                        await memory?.accept(keyPath, value);
                    },
                    onFallback: sourceDescriptor?.onFallback,
                    onProgress: (current, total) => { if (isActive()) setChunkProgress({ current, total }); }
                });
                if (!isActive() || controller.signal.aborted) throw new DOMException('Traducción detenida por el usuario.', 'AbortError');
                setHyMT2Reports(previous => ({ ...previous, [resourceId]: result.report }));
                log(`Hy-MT2: ${result.report.changed}/${result.report.units} cadenas cambiadas; ${result.report.fallback} originales conservados por fallo técnico.`, result.report.fallback ? 'warning' : 'success');
                if (result.report.reused || result.report.retries) log(`Progreso recuperado: ${result.report.reused} textos. Reintentos: ${result.report.retries}; recuperados: ${result.report.recovered}.`, 'info');
                return Object.keys(metadata).length ? { ...result.document, ...metadata } : result.document;
            }
            const recovered = memory ? partitionMemoryDocument(translatable, memory.get, checkMemoryUnit) : { pending: translatable, restored: {}, reused: 0 };
            const source = recovered.pending;
            if (recovered.reused) log(`Memoria: ${recovered.reused} textos reutilizados y validados.`, 'info');
            if (!Array.isArray(source) && Object.keys(source).length === 0) {
                await waitActive();
                return { ...recovered.restored, ...metadata };
            }
            const { protectedSource, maps } = prepareTranslation(source);
            const protectedContent = JSON.stringify(protectedSource);
            const isLargeFile = protectedContent.length > 15000;
            const splitResult = isLargeFile ? splitJson(protectedSource, providerRef.current === 'local' ? 8 : 25) : null;
            const chunks = splitResult?.chunks?.length ? splitResult.chunks : [protectedSource];
            setChunkProgress({ current: 0, total: chunks.length > 1 ? chunks.length : 0 });
            const combined = await translateChunks({
                chunks,
                splitType: splitResult?.type,
                status,
                wait: () => delay(250, controller.signal),
                onChunk: (index, total) => {
                    if (isActive() && total > 1) {
                        setChunkProgress({ current: index + 1, total });
                        log(`Traduciendo parte ${index + 1} de ${total}...`, 'info');
                    }
                },
                translate: async chunk => {
                    const currentModel = selectedModelRef.current || model;
                    const result = await translateWithRetry(currentModel, JSON.stringify(chunk), lang, localUrl, 3, isActive, status, controller.signal);
                    if (chunks.length > 1) await delay(chunkDelay, controller.signal);
                    return result;
                }
            });
            if (!isActive() || controller.signal.aborted) throw new Error('Traducción detenida por el usuario.');
            const fresh = finalizeTranslation(protectedSource, combined, maps);
            const translated = Array.isArray(fresh) ? fresh : { ...recovered.restored, ...fresh };
            if (guideMEPath(resourcePath)) applyGuideMETranslations(guideSource, translated);
            await waitActive();
            await memory?.acceptMany(documentTextEntries(translated));
            assertActive();
            return Object.keys(metadata).length ? { ...translated, ...metadata } : translated;
        } finally {
            clearInterval(monitor);
            if (callerSignal && onCallerAbort) callerSignal.removeEventListener('abort', onCallerAbort);
            if (activeControllerRef.current === controller) activeControllerRef.current = null;
            if (isActive()) setChunkProgress({ current: 0, total: 0 });
        }
    };

    const handleTranslate = async (localUrl) => {
        if (!selectedModel || !fileContent) return;
        const isLatest = translationGateRef.current.start();
        const isActive = () => isLatest() && isCurrentContext(files, targetLang);
        setIsTranslating(true);
        translationStatusRef.current = 'translating';
        setTranslationStatus('translating');
        timer.startTimer(1);

        try {
            log(`Iniciando traducción a ${targetLang} con ${selectedModel}...`, 'info');

            const result = await processSingleFileTranslation(fileContent, selectedModel, targetLang, localUrl);
            if (!isActive()) return;
            if (providerRef.current !== 'hymt2') log("Traducción completada correctamente.", 'success');

            if (guideMEPath(currentPath)) {
                const { default: JSZip } = await import('jszip');
                const zip = engineSettings.getArchive ? await engineSettings.getArchive(files[0]) : await JSZip.loadAsync(files[0]);
                const original = await zip.file(currentPath).async('string');
                if (JSON.stringify(extractGuideMEStrings(original)) !== JSON.stringify(JSON.parse(fileContent))) throw new Error('La fuente GuideME cambió durante la traducción.');
                applyGuideMETranslations(original, result);
                if (!isActive()) return;
            }
            if (contextRef.current.currentPath === currentPath) {
                setTranslation(JSON.stringify(result, null, 2));
            }
            if (currentPath) {
                setTranslationsMap(prev => ({
                    ...prev,
                    [currentPath]: JSON.stringify(result, null, 2)
                }));
            }
            timer.completeTimerUnit();

        } catch (err) {
            if (!isActive()) return;
            console.error(err);
            if (err.name === 'AbortError' || err.message === "Traducción detenida por el usuario.") {
                log("Traducción detenida.", 'warning');
            } else if (err.message === "PAUSE_REQUESTED") {
                // Handled by loop
            } else {
                log(`Error: ${err.message}`, 'error');
                if (providerRef.current === 'hymt2') log('Los textos válidos ya guardados se recuperarán al volver a traducir el mismo archivo e idioma.', 'info');
            }
        } finally {
            if (isActive()) {
                timer.finishTimer();
                setIsTranslating(false);
                translationStatusRef.current = 'idle';
                setTranslationStatus('idle');
            }
        }
    };

    const handlePauseTranslation = () => { timer.pauseTimer(); translationStatusRef.current = 'paused'; setTranslationStatus('paused'); };
    const handleResumeTranslation = () => { timer.resumeTimer(); translationStatusRef.current = 'translating'; setTranslationStatus('translating'); };
    const handleStopTranslation = () => { timer.finishTimer('cancelled'); activeControllerRef.current?.abort(); translationStatusRef.current = 'stopped'; setTranslationStatus('stopped'); };

    return {
        ...timer,
        translation, setTranslation,
        translationsMap, setTranslationsMap,
        translationsRevision,
        isTranslating, setIsTranslating,
        translationStatus, setTranslationStatus,
        chunkProgress, // New: track chunk translation progress
        hyMT2Reports,
        engineKey,
        handleTranslate,
        handlePauseTranslation,
        handleResumeTranslation,
        handleStopTranslation,
        processSingleFileTranslation,
        isCurrentContext,
        startTranslationOperation: () => translationGateRef.current.start(),
        getTranslationStatus: () => translationStatusRef.current
    };
};
