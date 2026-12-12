import { useState, useRef, useEffect, useCallback } from 'react';
import JSZip from 'jszip';
import { decodeText } from '../utils/encoding.js';
import { translateHyMT2Document } from '../core/translators/hymt2Document.js';
import { hasInstructionResidue } from '../core/translators/hymt2Experimental.js';
import { validateHyMT2ResourceInput } from '../core/translators/hymt2Resources.js';
import { parseModLanguageJSON, partitionLanguageDocument } from '../core/parsers/modLanguageJSON.js';
import { translateWithGemini } from '../core/translators/gemini';
import { translateWithLocalLLM } from '../core/translators/localLLM';
import { translateWithOpenAICompatible } from '../core/translators/openaiCompatible';
import { splitJson } from '../utils/helpers';
import { prepareTranslation, finalizeTranslation, translateChunks, createOperationGate, validateTranslationShape } from '../core/translation/integrity';
import { validateVariables, validateLineBreaks } from '../utils/tokenizer.js';
import { retryTranslation, isTemporaryProviderError } from '../core/translation/retry.js';
import { createRateLimiter } from '../core/translation/rateLimiter.js';
import { LOCAL_PROVIDERS, createModelRouter, getRouteCapabilities, resolveTranslationRoutes, routeKey } from '../core/translation/modelRouter.js';
import { openDocumentProgress } from '../core/storage/documentProgress.js';
import { guideMEPath, extractGuideMEStrings, applyGuideMETranslations } from '../core/processors/guideME.js';
import { useTranslationTimer } from './useTranslationTimer.js';
import { openTranslationMemory } from '../core/storage/translationMemory.js';
import { partitionMemoryDocument, documentTextEntries } from '../core/translation/memoryDocument.js';
import { memoryContext } from '../core/translation/memoryContext.js';

function countStringLeaves(node) {
    if (typeof node === 'string') return 1;
    if (Array.isArray(node)) return node.reduce((sum, item) => sum + countStringLeaves(item), 0);
    if (node && typeof node === 'object') return Object.values(node).reduce((sum, item) => sum + countStringLeaves(item), 0);
    return 0;
}

function validateChunkIntegrity(sourceNode, translatedNode) {
    validateTranslationShape(sourceNode, translatedNode);
    const walk = (src, dst) => {
        if (typeof src === 'string') {
            validateVariables(src, dst);
            validateLineBreaks(src, dst);
            if (hasInstructionResidue(src, dst)) throw new Error('Residuo de instrucciones en la traducción.');
            return;
        }
        if (Array.isArray(src)) {
            for (let i = 0; i < src.length; i++) walk(src[i], dst[i]);
            return;
        }
        if (src && typeof src === 'object') {
            for (const key of Object.keys(src)) walk(src[key], dst[key]);
        }
    };
    walk(sourceNode, translatedNode);
}

function salvageChunkIntegrity(sourceNode, translatedNode, keyPath = []) {
    validateTranslationShape(sourceNode, translatedNode);
    if (typeof sourceNode === 'string') {
        try {
            validateVariables(sourceNode, translatedNode);
            validateLineBreaks(sourceNode, translatedNode);
            if (hasInstructionResidue(sourceNode, translatedNode)) throw new Error('Residuo de instrucciones en la traducción.');
            return { merged: translatedNode, salvagedPaths: [] };
        } catch {
            return { merged: sourceNode, salvagedPaths: [keyPath] };
        }
    }
    if (Array.isArray(sourceNode)) {
        const merged = [];
        const salvagedPaths = [];
        for (let i = 0; i < sourceNode.length; i++) {
            const child = salvageChunkIntegrity(sourceNode[i], translatedNode[i], [...keyPath, i]);
            merged.push(child.merged);
            salvagedPaths.push(...child.salvagedPaths);
        }
        return { merged, salvagedPaths };
    }
    if (sourceNode && typeof sourceNode === 'object') {
        const merged = {};
        const salvagedPaths = [];
        for (const key of Object.keys(sourceNode)) {
            const child = salvageChunkIntegrity(sourceNode[key], translatedNode[key], [...keyPath, key]);
            merged[key] = child.merged;
            salvagedPaths.push(...child.salvagedPaths);
        }
        return { merged, salvagedPaths };
    }
    return { merged: translatedNode, salvagedPaths: [] };
}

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
    const rateLimiterRef = useRef(null);
    const modelRouterRef = useRef(null);
    const stickyRouteRef = useRef({ scope: null, key: null });
    if (!processingGateRef.current) processingGateRef.current = createOperationGate();
    if (!translationGateRef.current) translationGateRef.current = createOperationGate();
    if (!rateLimiterRef.current) rateLimiterRef.current = createRateLimiter();
    if (!modelRouterRef.current) modelRouterRef.current = createModelRouter({ rateLimiter: rateLimiterRef.current });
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
        stickyRouteRef.current = { scope: null, key: null };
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

    const isStrictLocalActive = () => Boolean(engineSettings.strictLocalModeRef?.current ?? engineSettings.strictLocalMode);

    const invokeProvider = async ({ provider, model, localUrl, chunkContent, lang, signal, timeoutMs }) => {
        if ((isStrictLocalActive() || providerRef.current === 'local') && provider !== 'local') {
            throw new Error('Modo estrictamente local activo: se bloqueó el envío hacia un proveedor externo.');
        }
        const currentKeys = apiKeysRef.current;
        if (provider === 'gemini') {
            return await translateWithGemini(currentKeys.gemini, model, chunkContent, lang, { signal, timeoutMs });
        }
        if (provider === 'local') {
            return await translateWithLocalLLM(localUrl, model, chunkContent, lang, { signal, timeoutMs });
        }
        if (['groq', 'deepseek', 'openrouter'].includes(provider)) {
            return await translateWithOpenAICompatible(provider, currentKeys[provider], model, chunkContent, lang, { signal, timeoutMs });
        }
        throw new Error('Proveedor de traducción desconocido.');
    };

    const acquireAndInvoke = async ({ route, chunkContent, lang, manualDelayMs, minWaitMs = 0, reportToRouter = true, isActive, status, signal }) => {
        const capabilities = getRouteCapabilities(route.provider, route.model);
        await rateLimiterRef.current.acquire({
            provider: route.provider,
            model: route.model,
            chunkText: chunkContent,
            manualDelayMs,
            minWaitMs,
            isActive,
            status,
            signal,
            onWait: ({ waitMs, reason, profile }) => {
                const reasonText = reason === 'tpm'
                    ? 'límite de tokens/min'
                    : reason === 'rpm'
                        ? 'límite de solicitudes/min'
                        : reason === 'cooldown'
                            ? 'enfriamiento del modelo'
                            : reason === 'manual'
                                ? 'espera manual'
                                : 'cadencia del proveedor';
                log(`⏳ Ritmo (${profile.label}): esperando ${(waitMs / 1000).toFixed(1)} s (${reasonText}).`, 'info');
            }
        });

        try {
            const response = await invokeProvider({
                provider: route.provider,
                model: route.model,
                localUrl: route.localUrl,
                chunkContent,
                lang,
                signal,
                timeoutMs: capabilities.timeoutMs
            });
            rateLimiterRef.current.onSuccess({ provider: route.provider, model: route.model });
            if (reportToRouter) modelRouterRef.current.recordSuccess(route);
            return response;
        } catch (error) {
            if (Number(error?.status) === 429) {
                rateLimiterRef.current.onRateLimit({
                    provider: route.provider,
                    model: route.model,
                    retryAfterMs: error.retryAfterMs
                });
            }
            if (reportToRouter) modelRouterRef.current.recordFailure(route, error);
            throw error;
        }
    };

    const isCancellationError = (error, isActive, status, signal) =>
        error?.name === 'AbortError' || signal?.aborted || !isActive() || status() === 'stopped';

    const translateWithRetry = async (model, chunkContent, lang, localUrl, retries = 3, isActive = () => true, status = () => 'running', signal = null, manualDelayMs = null) => {
        return retryTranslation(async () => {
            const route = {
                provider: providerRef.current,
                model: selectedModelRef.current || model,
                localUrl
            };
            return await acquireAndInvoke({ route, chunkContent, lang, manualDelayMs, reportToRouter: false, isActive, status, signal });
        }, {
            attempts: retries, maxRetryAfterMs: 35000, overloadMinDelayMs: 6000, isActive, status, signal,
            onRetry: ({ attempt, retries, delay }) => log(`Proveedor temporalmente no disponible. Reintento ${attempt}/${retries} en ${delay / 1000} s.`, 'warning')
        });
    };

    const invokeRouteWithSubSplit = async ({ pick, chunkObj, chunkContent, keyCount, lang, manualDelayMs, isActive, status, signal }) => {
        const canSubSplit = chunkObj && typeof chunkObj === 'object' && !Array.isArray(chunkObj) && keyCount > 1;
        const needsSubSplit = canSubSplit && (keyCount > pick.capabilities.maxChunkKeys || chunkContent.length > pick.capabilities.maxChunkChars);
        if (!needsSubSplit) {
            return await acquireAndInvoke({
                route: pick.route,
                chunkContent,
                lang,
                manualDelayMs,
                minWaitMs: pick.waitMs || 0,
                reportToRouter: true,
                isActive,
                status,
                signal
            });
        }
        const charBasedKeys = chunkContent.length > pick.capabilities.maxChunkChars
            ? Math.max(1, Math.floor(keyCount * (pick.capabilities.maxChunkChars * 0.85) / chunkContent.length))
            : keyCount;
        const maxKeys = Math.max(1, Math.min(pick.capabilities.maxChunkKeys || 12, charBasedKeys));
        const { chunks: subChunks } = splitJson(chunkObj, maxKeys);
        const parts = subChunks?.length ? subChunks : [chunkObj];
        const merged = {};
        for (const [partIndex, part] of parts.entries()) {
            if (isCancellationError(null, isActive, status, signal)) {
                throw new Error('Traducción detenida por el usuario.');
            }
            const subContent = JSON.stringify(part);
            const subResult = await acquireAndInvoke({
                route: pick.route,
                chunkContent: subContent,
                lang,
                manualDelayMs,
                minWaitMs: partIndex === 0 ? (pick.waitMs || 0) : 0,
                reportToRouter: true,
                isActive,
                status,
                signal
            });
            Object.assign(merged, subResult);
        }
        return merged;
    };

    const translateWithSmartRouting = async ({ routes, chunkObj, chunkContent, keyCount, totalResourceKeys = 0, stickyScope = null, lang, preferredKeyRef, isActive, status, signal, manualDelayMs, onSalvage = null }) => {
        return retryTranslation(async () => {
            const triedKeys = new Set();
            let lastError = null;
            let anyRecoverable = false;
            let integrityFailures = 0;

            while (true) {
                if (isCancellationError(null, isActive, status, signal)) {
                    throw new Error('Traducción detenida por el usuario.');
                }
                const pick = modelRouterRef.current.selectRoute({
                    routes,
                    chunkText: chunkContent,
                    keyCount,
                    totalResourceKeys,
                    preferredKey: preferredKeyRef.current,
                    excludeKeys: triedKeys,
                    manualDelayMs
                });
                if (!pick) break;

                if (preferredKeyRef.current !== pick.key) {
                    preferredKeyRef.current = pick.key;
                    log(`🔀 Ruta inteligente: ${pick.route.provider} (${pick.route.model}) [${pick.workload}]`, 'info');
                }

                try {
                    const response = await invokeRouteWithSubSplit({
                        pick,
                        chunkObj,
                        chunkContent,
                        keyCount,
                        lang,
                        manualDelayMs,
                        isActive,
                        status,
                        signal
                    });
                    if (chunkObj !== undefined) {
                        try {
                            validateChunkIntegrity(chunkObj, response);
                        } catch (validationError) {
                            const nextExclude = new Set(triedKeys);
                            nextExclude.add(pick.key);
                            const hasAnotherRoute = Boolean(modelRouterRef.current.selectRoute({
                                routes,
                                chunkText: chunkContent,
                                keyCount,
                                totalResourceKeys,
                                excludeKeys: nextExclude,
                                manualDelayMs
                            }));
                            if (integrityFailures === 0 && hasAnotherRoute) {
                                integrityFailures++;
                                modelRouterRef.current.recordFailure(pick.route, validationError);
                                throw validationError;
                            }
                            if (chunkObj && typeof chunkObj === 'object') {
                                const { merged, salvagedPaths } = salvageChunkIntegrity(chunkObj, response);
                                const totalLeaves = countStringLeaves(chunkObj);
                                if (salvagedPaths.length > 0 && (salvagedPaths.length < totalLeaves || !hasAnotherRoute)) {
                                    const labels = salvagedPaths.map(path => path.map(String).join('.'));
                                    log(`⚠️ ${pick.route.provider} (${pick.route.model}): se conservó el original en ${salvagedPaths.length} clave(s) por formato/saltos de línea (${labels.slice(0, 3).join(', ')}) para continuar el lote.`, 'warning');
                                    onSalvage?.(salvagedPaths);
                                    if (stickyScope) stickyRouteRef.current = { scope: stickyScope, key: pick.key };
                                    return merged;
                                }
                            }
                            modelRouterRef.current.recordFailure(pick.route, validationError);
                            throw validationError;
                        }
                    }
                    if (stickyScope) stickyRouteRef.current = { scope: stickyScope, key: pick.key };
                    return response;
                } catch (error) {
                    if (isCancellationError(error, isActive, status, signal)) throw error;
                    lastError = error;
                    triedKeys.add(pick.key);
                    const hasFallback = Boolean(modelRouterRef.current.selectRoute({
                        routes,
                        chunkText: chunkContent,
                        keyCount,
                        totalResourceKeys,
                        excludeKeys: triedKeys,
                        manualDelayMs
                    }));
                    if (isTemporaryProviderError(error) && (Number(error?.retryAfterMs) || 0) <= 35_000) {
                        anyRecoverable = true;
                    }
                    if (hasFallback) {
                        log(`🔄 ${pick.route.provider} (${pick.route.model}) falló (${error.message}). Rotando automáticamente a otro modelo/proveedor...`, 'warning');
                        continue;
                    }
                    break;
                }
            }

            if (lastError) {
                if (!anyRecoverable && Number(lastError?.status) === 429) {
                    lastError.retryAfterMs = 86_400_000;
                } else if (anyRecoverable) {
                    const nextAvailable = modelRouterRef.current.selectRoute({
                        routes,
                        chunkText: chunkContent,
                        keyCount,
                        totalResourceKeys,
                        manualDelayMs
                    });
                    if (nextAvailable?.waitMs > 0) {
                        lastError.retryAfterMs = Math.max(Number(lastError.retryAfterMs) || 0, nextAvailable.waitMs);
                    }
                }
                throw lastError;
            }
            throw new Error('Todos los proveedores conectados alcanzaron su límite o no están disponibles.');
        }, {
            attempts: 2,
            maxRetryAfterMs: 35_000,
            overloadMinDelayMs: 6000,
            isActive,
            status,
            signal,
            onRetry: ({ attempt, retries, delay }) => log(`Todos los proveedores ocupados temporalmente. Reintento ${attempt}/${retries} en ${delay / 1000} s.`, 'warning')
        });
    };

    const processSingleFileTranslation = async (content, model, lang, localUrl, isBatchMode = false, batchStatusRef = null, chunkDelay = 1000, resourceId = currentPath || 'archivo', sourceDescriptor = null, externalSignal = null) => {
        const manualDelayMs = engineSettings.autoRateLimit === false
            ? (Number.isFinite(chunkDelay) ? chunkDelay : 1500)
            : null;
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
            if (isStrictLocalActive() && !LOCAL_PROVIDERS.has(providerRef.current)) {
                throw new Error('El modo estrictamente local está activo. Cambiá a Local o Hy-MT2, o desactivá el modo estrictamente local en Opciones avanzadas.');
            }
            const resourcePath = sourceDescriptor?.memoryResource || sourceDescriptor?.path || resourceId;
            let guideSource = sourceDescriptor?.content;
            if (guideMEPath(resourcePath) && guideSource === undefined && /\.(jar|zip)$/i.test(files[0]?.name || '')) {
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
            const keyCount = Array.isArray(protectedSource) ? protectedSource.length : Object.keys(protectedSource).length;
            const totalResourceKeys = Number(sourceDescriptor?.workload?.totalKeys) || 0;
            const stickyScope = sourceDescriptor?.memoryResource
                ? `${resourceId.split(':')[0]}:${sourceDescriptor.memoryResource}`
                : resourceId;
            const stickyPreferred = stickyRouteRef.current.scope === stickyScope ? stickyRouteRef.current.key : null;
            const rawConnections = engineSettings.routableConnectionsRef?.current || engineSettings.routableConnections || [];
            const modelFailoverEnabled = engineSettings.smartRoutingEnabled === false
                ? false
                : (engineSettings.modelFailoverEnabledRef?.current ?? engineSettings.modelFailoverEnabled ?? true);
            const crossProviderRoutingEnabled = engineSettings.smartRoutingEnabled === false
                ? false
                : Boolean(engineSettings.crossProviderRoutingEnabledRef?.current ?? engineSettings.crossProviderRoutingEnabled ?? false);
            const routeResolution = resolveTranslationRoutes({
                activeProvider: providerRef.current,
                selectedModel: selectedModelRef.current || model,
                localUrl,
                routableConnections: rawConnections,
                modelFailoverEnabled,
                crossProviderRoutingEnabled,
                strictLocalMode: isStrictLocalActive()
            });
            if (routeResolution.blockedReason) throw new Error(routeResolution.blockedReason);
            const activeRoutes = routeResolution.routes.length
                ? routeResolution.routes
                : [{ provider: providerRef.current, model: selectedModelRef.current || model, localUrl }];
            const useSmartRouting = routeResolution.useSmartRouting;
            const preferredKeyRef = {
                current: useSmartRouting
                    ? (modelRouterRef.current.selectRoute({ routes: activeRoutes, chunkText: protectedContent, keyCount, totalResourceKeys, preferredKey: stickyPreferred, manualDelayMs })?.key || null)
                    : routeKey(activeRoutes[0])
            };
            const initialCaps = useSmartRouting
                ? (modelRouterRef.current.selectRoute({ routes: activeRoutes, chunkText: protectedContent, keyCount, totalResourceKeys, preferredKey: preferredKeyRef.current, manualDelayMs })?.capabilities || getRouteCapabilities(activeRoutes[0].provider, activeRoutes[0].model))
                : getRouteCapabilities(activeRoutes[0].provider, activeRoutes[0].model);
            const needsSplit = protectedContent.length > initialCaps.maxChunkChars || (initialCaps.maxChunkKeys < 25 && keyCount > initialCaps.maxChunkKeys);
            const chunkSize = (useSmartRouting ? preferredKeyRef.current?.startsWith('local:') : providerRef.current === 'local') ? 8 : initialCaps.maxChunkKeys;
            const splitResult = needsSplit ? splitJson(protectedSource, chunkSize) : null;
            const chunks = splitResult?.chunks?.length ? splitResult.chunks : [protectedSource];
            const salvagedPathKeys = new Set();
            let listOffset = 0;
            const recordSalvagedPaths = (paths, offset = 0) => {
                for (const rawPath of paths) {
                    const normalizedPath = splitResult?.type === 'list' && typeof rawPath[0] === 'number'
                        ? [rawPath[0] + offset, ...rawPath.slice(1)]
                        : rawPath;
                    const serialized = JSON.stringify(normalizedPath);
                    if (salvagedPathKeys.has(serialized)) continue;
                    salvagedPathKeys.add(serialized);
                    sourceDescriptor?.onFallback?.({
                        key: normalizedPath.map(String).join('.'),
                        keyPath: normalizedPath,
                        reason: 'Formato o saltos de línea alterados por el proveedor; original conservado'
                    });
                }
            };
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
                    const currentOffset = listOffset;
                    if (splitResult?.type === 'list' && Array.isArray(chunk)) listOffset += chunk.length;
                    const chunkContent = JSON.stringify(chunk);
                    const chunkKeys = Array.isArray(chunk) ? chunk.length : Object.keys(chunk).length;
                    if (useSmartRouting) {
                        return await translateWithSmartRouting({
                            routes: activeRoutes,
                            chunkObj: chunk,
                            chunkContent,
                            keyCount: chunkKeys,
                            totalResourceKeys,
                            stickyScope,
                            lang,
                            preferredKeyRef,
                            isActive,
                            status,
                            signal: controller.signal,
                            manualDelayMs,
                            onSalvage: paths => recordSalvagedPaths(paths, currentOffset)
                        });
                    }
                    const currentModel = selectedModelRef.current || model;
                    const singleResult = await translateWithRetry(currentModel, chunkContent, lang, localUrl, 3, isActive, status, controller.signal, manualDelayMs);
                    validateChunkIntegrity(chunk, singleResult);
                    return singleResult;
                }
            });
            if (!isActive() || controller.signal.aborted) throw new Error('Traducción detenida por el usuario.');
            const fresh = finalizeTranslation(protectedSource, combined, maps);
            const translated = Array.isArray(fresh) ? fresh : { ...recovered.restored, ...fresh };
            if (guideMEPath(resourcePath)) applyGuideMETranslations(guideSource, translated);
            await waitActive();
            const memoryEntries = documentTextEntries(translated).filter(([path]) => !salvagedPathKeys.has(JSON.stringify(path)));
            await memory?.acceptMany(memoryEntries);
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
