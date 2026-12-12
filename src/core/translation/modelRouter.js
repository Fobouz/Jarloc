import { isAccountWideDailyQuotaError, isDailyQuotaError } from '../translators/providerErrors.js';

export const SMART_ROUTABLE_PROVIDERS = new Set(['gemini', 'groq', 'openrouter', 'deepseek', 'local']);
export const EXTERNAL_ROUTABLE_PROVIDERS = new Set(['gemini', 'groq', 'openrouter', 'deepseek']);
export const LOCAL_PROVIDERS = new Set(['local', 'hymt2']);

const MAX_TIMED_COOLDOWN_MS = 45_000;
const READY_THRESHOLD_MS = 2_500;
const AFFINITY_BONUS = 1.1;

/**
 * Check whether a model ID is a text/JSON translation model for its provider.
 */
export function isJsonTranslationModel(provider, model = '') {
    const id = String(model || '').toLowerCase();
    if (!id) return false;
    if (provider === 'gemini') {
        if (!id.startsWith('gemini-')) return false;
        return !/embedding|image|tts|audio|live|robotics|computer-use|vision|customtools/i.test(id);
    }
    if (provider === 'groq') {
        return !/whisper|tts|orpheus|guard|safeguard|compound|allam|playai|speech|audio|vision-preview/i.test(id);
    }
    if (provider === 'openrouter') {
        return !/embed|tts|whisper|image|audio|guard/i.test(id);
    }
    if (provider === 'deepseek' || provider === 'local') {
        return !/embed|tts|whisper/i.test(id);
    }
    return true;
}

/**
 * Score a provider model for fast JSON translation (lower score is preferred).
 */
export function rankTranslationModel(provider, model = '') {
    if (!isJsonTranslationModel(provider, model)) return 999;
    const id = String(model || '').toLowerCase();

    if (provider === 'gemini') {
        const versionMatch = id.match(/^gemini-(\d+(?:\.\d+)?)/);
        const version = versionMatch ? Number(versionMatch[1]) : 0;
        const previewPenalty = /preview|exp/.test(id) ? 0.3 : 0;
        let base = 40;
        if (/flash-lite/.test(id)) base = 10;
        else if (/flash/.test(id) && !/thinking|\bpro\b|-pro/.test(id)) base = 20;
        else if (/\bpro\b|-pro/.test(id)) base = 30;
        return base - version * 0.5 + previewPenalty;
    }

    if (provider === 'groq') {
        if (/llama-3\.3-70b/.test(id)) return 10;
        if (/gpt-oss-120b/.test(id)) return 12;
        if (/llama-3\.1-8b-instant|llama-4/.test(id)) return 14;
        if (/gpt-oss-20b/.test(id)) return 16;
        if (/qwen3\.8-27b/.test(id)) return 24;
        if (/\bqwen/.test(id)) return 18;
        return 30;
    }

    if (provider === 'openrouter') {
        if (id === 'openrouter/free') return 10;
        if (!/-vl\b|vision|thinking|reasoning/.test(id)) return 18;
        return 30;
    }

    if (provider === 'deepseek') {
        if (id === 'deepseek-chat') return 10;
        if (id === 'deepseek-reasoner') return 20;
        return 25;
    }

    return 20;
}

/**
 * Sort discovered provider models with the best JSON translation models first.
 */
export function sortModelsForProvider(provider, models = []) {
    if (!Array.isArray(models) || models.length <= 1) return [...(models || [])];
    return [...models].sort((a, b) => {
        const diff = rankTranslationModel(provider, a) - rankTranslationModel(provider, b);
        return diff !== 0 ? diff : String(a).localeCompare(String(b));
    });
}

/**
 * Pick the best default model ID for fast JSON translation.
 */
export function pickBestDefaultModel(provider, models = []) {
    if (!Array.isArray(models) || !models.length) return '';
    const sorted = sortModelsForProvider(provider, models);
    return isJsonTranslationModel(provider, sorted[0]) ? sorted[0] : models[0];
}

function modelBaseFamily(model = '') {
    return String(model || '')
        .toLowerCase()
        .replace(/(?:-\d{2}-\d{4}|-\d{3})$/, '')
        .replace(/-(?:preview|exp|latest)$/, '')
        .replace(/(?:-\d{2}-\d{4}|-\d{3})$/, '');
}

/**
 * Expand connected provider entries into primary + diverse compatible backup model routes.
 */
export function expandSmartRoutes(connections = [], { maxModelsPerProvider = 9 } = {}) {
    const routes = [];
    const seen = new Set();
    for (const entry of connections) {
        if (!entry || !SMART_ROUTABLE_PROVIDERS.has(entry.provider) || !entry.model) continue;
        const primary = {
            provider: entry.provider,
            model: entry.model,
            localUrl: entry.localUrl,
            connectedAt: entry.connectedAt,
            isPrimary: true
        };
        const primaryKey = routeKey(primary);
        if (!seen.has(primaryKey)) {
            seen.add(primaryKey);
            routes.push(primary);
        }
        const maxBackups = Math.max(0, maxModelsPerProvider - 1);
        const seenFamilies = new Set([modelBaseFamily(entry.model)]);
        let geminiLiteCount = entry.provider === 'gemini' && /flash-lite/i.test(entry.model) ? 1 : 0;
        const backups = sortModelsForProvider(
            entry.provider,
            (entry.models || []).filter(model => model !== entry.model && isJsonTranslationModel(entry.provider, model))
        );
        const candidates = [];
        const overflow = [];
        for (const model of backups) {
            const family = modelBaseFamily(model);
            if (seenFamilies.has(family)) continue;
            seenFamilies.add(family);
            if (entry.provider === 'gemini' && /flash-lite/i.test(model) && geminiLiteCount >= 2) {
                overflow.push(model);
                continue;
            }
            if (entry.provider === 'gemini' && /flash-lite/i.test(model)) geminiLiteCount++;
            candidates.push(model);
        }
        let added = 0;
        for (const model of [...candidates, ...overflow]) {
            if (added >= maxBackups) break;
            const backup = {
                provider: entry.provider,
                model,
                localUrl: entry.localUrl,
                connectedAt: entry.connectedAt,
                isPrimary: false
            };
            const backupKey = routeKey(backup);
            if (seen.has(backupKey)) continue;
            seen.add(backupKey);
            routes.push(backup);
            added++;
        }
    }
    return routes;
}

/**
 * Resolve the exact set of translation routes authorized for the active provider and privacy settings.
 * Selecting a local provider or enabling strictLocalMode guarantees zero external API routes.
 */
export function resolveTranslationRoutes({
    activeProvider = 'gemini',
    selectedModel = '',
    localUrl = '',
    routableConnections = [],
    modelFailoverEnabled = true,
    crossProviderRoutingEnabled = false,
    strictLocalMode = false
} = {}) {
    if (strictLocalMode && !LOCAL_PROVIDERS.has(activeProvider)) {
        return {
            routes: [],
            useSmartRouting: false,
            allowedProviders: [],
            mode: 'blocked-by-strict-local',
            blockedReason: 'El modo estrictamente local está activo. Cambiá a Local o Hy-MT2, o desactivá el modo estrictamente local en Opciones avanzadas.'
        };
    }

    if (activeProvider === 'hymt2') {
        return {
            routes: [],
            useSmartRouting: false,
            allowedProviders: selectedModel ? ['hymt2'] : [],
            mode: 'strict-local',
            blockedReason: null
        };
    }

    const fallbackPrimary = selectedModel
        ? [{ provider: activeProvider, model: selectedModel, localUrl, isPrimary: true }]
        : [];
    const maxModelsPerProvider = modelFailoverEnabled ? 9 : 1;

    if (activeProvider === 'local' || strictLocalMode) {
        const localConnections = routableConnections.filter(entry => entry?.provider === 'local');
        const expanded = localConnections.length
            ? expandSmartRoutes(localConnections, { maxModelsPerProvider })
            : [];
        const routes = expanded.length ? expanded : fallbackPrimary;
        return {
            routes,
            useSmartRouting: routes.length >= 2,
            allowedProviders: routes.length ? ['local'] : [],
            mode: 'strict-local',
            blockedReason: null
        };
    }

    const scopedConnections = crossProviderRoutingEnabled
        ? routableConnections.filter(entry => entry && SMART_ROUTABLE_PROVIDERS.has(entry.provider))
        : routableConnections.filter(entry => entry?.provider === activeProvider);

    const expanded = scopedConnections.length
        ? expandSmartRoutes(scopedConnections, { maxModelsPerProvider })
        : [];
    const routes = expanded.length ? expanded : fallbackPrimary;
    const allowedProviders = [...new Set(routes.map(route => route.provider))];
    const mode = allowedProviders.length >= 2
        ? 'multi-provider'
        : routes.length >= 2
            ? 'single-provider-multi-model'
            : 'single-route';

    return {
        routes,
        useSmartRouting: routes.length >= 2,
        allowedProviders,
        mode,
        blockedReason: null
    };
}

/**
 * Describe chunk sizing, request timeout, and workload preferences for a provider/model.
 */
export function getRouteCapabilities(provider, model = '') {
    const normalizedModel = String(model || '').toLowerCase();

    if (provider === 'groq') {
        if (/qwen3\.8-27b/.test(normalizedModel)) {
            return {
                tier: 'fast-small',
                maxChunkKeys: 6,
                maxChunkChars: 1500,
                timeoutMs: 60_000,
                priorityForSize: { small: 1, medium: 2, large: 3 }
            };
        }
        if (/70b/.test(normalizedModel)) {
            return {
                tier: 'fast-small',
                maxChunkKeys: 18,
                maxChunkChars: 6500,
                timeoutMs: 75_000,
                priorityForSize: { small: 1, medium: 2, large: 3 }
            };
        }
        return {
            tier: 'fast-small',
            maxChunkKeys: 12,
            maxChunkChars: 3500,
            timeoutMs: 60_000,
            priorityForSize: { small: 1, medium: 2, large: 3 }
        };
    }

    if (provider === 'gemini') {
        if (/\bpro\b|-pro/.test(normalizedModel)) {
            return {
                tier: 'slow-large',
                maxChunkKeys: 20,
                maxChunkChars: 10_000,
                timeoutMs: 150_000,
                priorityForSize: { small: 3, medium: 2, large: 2 }
            };
        }
        return {
            tier: 'fast-large',
            maxChunkKeys: 25,
            maxChunkChars: 15_000,
            timeoutMs: 90_000,
            priorityForSize: { small: 2, medium: 1, large: 1 }
        };
    }

    if (provider === 'openrouter') {
        return {
            tier: 'slow-dense',
            maxChunkKeys: 20,
            maxChunkChars: 7000,
            timeoutMs: 150_000,
            priorityForSize: { small: 3, medium: 2, large: 2 }
        };
    }

    if (provider === 'deepseek') {
        return {
            tier: 'fast-large',
            maxChunkKeys: 30,
            maxChunkChars: 12_000,
            timeoutMs: 120_000,
            priorityForSize: { small: 1, medium: 1, large: 1 }
        };
    }

    if (provider === 'local') {
        return {
            tier: 'local-fallback',
            maxChunkKeys: 8,
            maxChunkChars: 3000,
            timeoutMs: 300_000,
            priorityForSize: { small: 4, medium: 4, large: 4 }
        };
    }

    return {
        tier: 'standard',
        maxChunkKeys: 25,
        maxChunkChars: 12_000,
        timeoutMs: 120_000,
        priorityForSize: { small: 2, medium: 2, large: 2 }
    };
}

/**
 * Classify a JSON translation payload as small, medium, or large for routing.
 */
export function classifyWorkload(chunkText = '', keyCount = 0, totalResourceKeys = 0) {
    const chars = typeof chunkText === 'string' ? chunkText.length : 0;
    if (totalResourceKeys > 60) return 'large';
    if (chars > 5500 || keyCount > 25) return 'large';
    if (totalResourceKeys > 12) return 'medium';
    if (chars <= 1400 && keyCount <= 12) return 'small';
    return 'medium';
}

/**
 * Return the canonical cache key for a provider/model route.
 */
export function routeKey(route) {
    return `${route?.provider || 'unknown'}:${route?.model || ''}`;
}

function isTransientJson400(error) {
    return Number(error?.status) === 400 &&
        /failed to (?:generate|validate) json|json_validate_failed/i.test(String(error?.message || ''));
}

/**
 * Create a health- and quota-aware router across multiple connected providers.
 */
export function createModelRouter({ rateLimiter = null, now = () => Date.now() } = {}) {
    const states = new Map();
    const exhaustedProviders = new Map();

    const getState = route => {
        const key = routeKey(route);
        let state = states.get(key);
        if (!state) {
            state = {
                exhausted: false,
                exhaustedReason: '',
                cooldownUntil: 0,
                consecutiveTimeouts: 0,
                consecutiveErrors: 0,
                successes: 0,
                failures: 0,
                connectedAt: route?.connectedAt || 0
            };
            states.set(key, state);
        } else if (route?.connectedAt && route.connectedAt !== state.connectedAt) {
            state.exhausted = false;
            state.exhaustedReason = '';
            state.cooldownUntil = 0;
            state.consecutiveTimeouts = 0;
            state.consecutiveErrors = 0;
            state.connectedAt = route.connectedAt;
            rateLimiter?.clearCooldown?.({ provider: route.provider, model: route.model });
        }
        return state;
    };

    const selectRoute = ({
        routes = [],
        chunkText = '',
        keyCount = 0,
        totalResourceKeys = 0,
        preferredKey = null,
        excludeKeys = new Set(),
        manualDelayMs = null
    } = {}) => {
        const currentNow = now();
        const workload = classifyWorkload(chunkText, keyCount, totalResourceKeys);
        const evaluated = [];

        for (const route of routes) {
            if (!route || !SMART_ROUTABLE_PROVIDERS.has(route.provider) || !route.model) continue;
            const providerExhaustion = exhaustedProviders.get(route.provider);
            if (providerExhaustion) {
                if (route?.connectedAt && route.connectedAt !== providerExhaustion.connectedAt) {
                    exhaustedProviders.delete(route.provider);
                } else {
                    continue;
                }
            }
            const key = routeKey(route);
            if (excludeKeys.has(key)) continue;
            const state = getState(route);
            if (state.exhausted) continue;

            const capabilities = getRouteCapabilities(route.provider, route.model);
            const rateWait = rateLimiter
                ? rateLimiter.computeWaitMs({ provider: route.provider, model: route.model, chunkText, manualDelayMs }).waitMs
                : 0;
            const routeCooldown = Math.max(0, state.cooldownUntil - currentNow);
            const waitMs = Math.max(rateWait, routeCooldown);
            const baseRank = capabilities.priorityForSize[workload] ?? 2;
            const fallbackPenalty = route.isPrimary === false ? 0.6 : 0;
            const score = baseRank + fallbackPenalty - (preferredKey && key === preferredKey ? AFFINITY_BONUS : 0);
            evaluated.push({ route, key, waitMs, workload, capabilities, score });
        }

        if (!evaluated.length) return null;

        const readyPool = evaluated.filter(item => item.waitMs <= READY_THRESHOLD_MS);
        const pool = readyPool.length ? readyPool : evaluated;

        pool.sort((a, b) => {
            if (!readyPool.length && a.waitMs !== b.waitMs) return a.waitMs - b.waitMs;
            if (a.score !== b.score) return a.score - b.score;
            if (a.waitMs !== b.waitMs) return a.waitMs - b.waitMs;
            return a.key.localeCompare(b.key);
        });

        const chosen = pool[0];
        return {
            route: chosen.route,
            key: chosen.key,
            waitMs: chosen.waitMs,
            workload: chosen.workload,
            capabilities: chosen.capabilities
        };
    };

    const recordSuccess = route => {
        const state = getState(route);
        state.consecutiveTimeouts = 0;
        state.consecutiveErrors = 0;
        state.cooldownUntil = 0;
        state.successes += 1;
        rateLimiter?.clearCooldown?.({ provider: route.provider, model: route.model });
    };

    const applyCooldown = (route, state, currentNow, cooldownMs) => {
        state.cooldownUntil = Math.max(state.cooldownUntil, currentNow + cooldownMs);
        rateLimiter?.setCooldown?.({ provider: route.provider, model: route.model, cooldownMs });
        return { action: 'cooldown', cooldownMs };
    };

    const recordFailure = (route, error) => {
        const state = getState(route);
        const currentNow = now();
        const status = Number(error?.status);
        state.failures += 1;

        if (
            isDailyQuotaError(error?.message) ||
            (status === 400 && !isTransientJson400(error)) ||
            status === 401 ||
            status === 403 ||
            status === 404 ||
            (status === 429 && Number(error?.retryAfterMs) > 60_000)
        ) {
            state.exhausted = true;
            state.exhaustedReason = error?.message || 'Cuota agotada o modelo/clave incompatible';
            if (status === 401 || status === 403 || isAccountWideDailyQuotaError(error?.message)) {
                exhaustedProviders.set(route.provider, {
                    connectedAt: route?.connectedAt || 0,
                    reason: state.exhaustedReason
                });
            }
            return { action: 'exhausted', reason: state.exhaustedReason };
        }

        if (error?.code === 'PROVIDER_TIMEOUT') {
            state.consecutiveTimeouts += 1;
            const cooldownMs = state.consecutiveTimeouts >= 2 ? 90_000 : 15_000;
            return applyCooldown(route, state, currentNow, cooldownMs);
        }

        if (status === 429) {
            const cooldownMs = Math.min(MAX_TIMED_COOLDOWN_MS, Math.max(Number(error?.retryAfterMs) || 0, 8_000));
            return applyCooldown(route, state, currentNow, cooldownMs);
        }

        if (status === 503 || status === 502 || status === 504) {
            state.consecutiveErrors += 1;
            const cooldownMs = state.consecutiveErrors === 1
                ? 20_000
                : state.consecutiveErrors === 2
                    ? 45_000
                    : state.consecutiveErrors === 3
                        ? 120_000
                        : 300_000;
            return applyCooldown(route, state, currentNow, cooldownMs);
        }

        state.consecutiveErrors += 1;
        const cooldownMs = state.consecutiveErrors >= 2 ? 30_000 : 5_000;
        return applyCooldown(route, state, currentNow, cooldownMs);
    };

    const clearRouteState = provider => {
        exhaustedProviders.delete(provider);
        for (const key of [...states.keys()]) {
            if (key.startsWith(`${provider}:`)) {
                states.delete(key);
                rateLimiter?.clearCooldown?.({ provider, model: key.slice(provider.length + 1) });
            }
        }
    };

    const getSnapshot = (routes = []) => {
        const currentNow = now();
        return routes.map(route => {
            const state = getState(route);
            return {
                provider: route.provider,
                model: route.model,
                exhausted: state.exhausted,
                cooldownMs: Math.max(0, state.cooldownUntil - currentNow),
                successes: state.successes,
                failures: state.failures
            };
        });
    };

    const reset = () => {
        states.clear();
        exhaustedProviders.clear();
    };

    return { selectRoute, recordSuccess, recordFailure, clearRouteState, getSnapshot, reset };
}
