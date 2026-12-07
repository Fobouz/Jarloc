import { isDailyQuotaError } from '../translators/providerErrors.js';

export const SMART_ROUTABLE_PROVIDERS = new Set(['gemini', 'groq', 'openrouter', 'deepseek', 'local']);

const MAX_TIMED_COOLDOWN_MS = 45_000;
const READY_THRESHOLD_MS = 2_500;
const AFFINITY_BONUS = 1.1;

/**
 * Describe chunk sizing, request timeout, and workload preferences for a provider/model.
 */
export function getRouteCapabilities(provider, model = '') {
    const normalizedModel = String(model || '').toLowerCase();

    if (provider === 'groq') {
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

/**
 * Create a health- and quota-aware router across multiple connected providers.
 */
export function createModelRouter({ rateLimiter = null, now = () => Date.now() } = {}) {
    const states = new Map();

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
            const score = baseRank - (preferredKey && key === preferredKey ? AFFINITY_BONUS : 0);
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
    };

    const recordFailure = (route, error) => {
        const state = getState(route);
        const currentNow = now();
        const status = Number(error?.status);
        state.failures += 1;

        if (
            isDailyQuotaError(error?.message) ||
            status === 401 ||
            status === 403 ||
            (status === 429 && Number(error?.retryAfterMs) > 60_000)
        ) {
            state.exhausted = true;
            state.exhaustedReason = error?.message || 'Cuota agotada o clave inválida';
            return { action: 'exhausted', reason: state.exhaustedReason };
        }

        if (error?.code === 'PROVIDER_TIMEOUT') {
            state.consecutiveTimeouts += 1;
            const cooldownMs = state.consecutiveTimeouts >= 2 ? 90_000 : 15_000;
            state.cooldownUntil = Math.max(state.cooldownUntil, currentNow + cooldownMs);
            return { action: 'cooldown', cooldownMs };
        }

        if (status === 429) {
            const cooldownMs = Math.min(MAX_TIMED_COOLDOWN_MS, Math.max(Number(error?.retryAfterMs) || 0, 8_000));
            state.cooldownUntil = Math.max(state.cooldownUntil, currentNow + cooldownMs);
            return { action: 'cooldown', cooldownMs };
        }

        if (status === 503 || status === 502 || status === 504) {
            state.consecutiveErrors += 1;
            const cooldownMs = state.consecutiveErrors >= 2 ? 45_000 : 20_000;
            state.cooldownUntil = Math.max(state.cooldownUntil, currentNow + cooldownMs);
            return { action: 'cooldown', cooldownMs };
        }

        state.consecutiveErrors += 1;
        const cooldownMs = state.consecutiveErrors >= 2 ? 30_000 : 5_000;
        state.cooldownUntil = Math.max(state.cooldownUntil, currentNow + cooldownMs);
        return { action: 'cooldown', cooldownMs };
    };

    const clearRouteState = provider => {
        for (const key of [...states.keys()]) {
            if (key.startsWith(`${provider}:`)) states.delete(key);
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

    const reset = () => states.clear();

    return { selectRoute, recordSuccess, recordFailure, clearRouteState, getSnapshot, reset };
}
