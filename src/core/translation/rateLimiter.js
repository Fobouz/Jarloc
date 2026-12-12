const WINDOW_MS = 60_000;
const WINDOW_SAFETY_BUFFER_MS = 150;
const MAX_ADAPTIVE_INTERVAL_MS = 20_000;
const MAX_COOLDOWN_MS = 45_000;
const MIN_RATE_LIMIT_COOLDOWN_MS = 3_000;

/**
 * Return pacing limits tailored to the selected provider and model.
 * Values leave safety headroom below published free-tier quotas.
 */
export function getProviderRateProfile(provider, model = '') {
    const normalizedModel = String(model || '').toLowerCase();

    if (provider === 'openrouter') {
        return {
            rpm: 18,
            tpm: null,
            burst: 3,
            burstSpacingMs: 1500,
            minIntervalMs: 3400,
            label: 'OpenRouter gratis (~18 req/min)'
        };
    }

    if (provider === 'groq') {
        if (/70b/.test(normalizedModel)) {
            return {
                rpm: 28,
                tpm: 10500,
                burst: 3,
                burstSpacingMs: 1200,
                minIntervalMs: 2200,
                label: 'Groq gratis (~28 req/min · 10.5k tok/min)'
            };
        }
        if (/120b/.test(normalizedModel)) {
            return {
                rpm: 28,
                tpm: 7200,
                burst: 2,
                burstSpacingMs: 1200,
                minIntervalMs: 2200,
                label: 'Groq gratis (~28 req/min · 7.2k tok/min)'
            };
        }
        return {
            rpm: 28,
            tpm: 6000,
            burst: 2,
            burstSpacingMs: 1200,
            minIntervalMs: 2200,
            label: 'Groq gratis (~28 req/min · 6k tok/min)'
        };
    }

    if (provider === 'gemini') {
        if (/lite/.test(normalizedModel)) {
            return {
                rpm: 14,
                tpm: 200000,
                burst: 3,
                burstSpacingMs: 1500,
                minIntervalMs: 4300,
                label: 'Gemini Flash-Lite (~14 req/min)'
            };
        }
        if (/\bpro\b|-pro/.test(normalizedModel)) {
            return {
                rpm: 5,
                tpm: 100000,
                burst: 2,
                burstSpacingMs: 1500,
                minIntervalMs: 12200,
                label: 'Gemini Pro (~5 req/min)'
            };
        }
        if (/flash/.test(normalizedModel)) {
            return {
                rpm: 10,
                tpm: 200000,
                burst: 3,
                burstSpacingMs: 1500,
                minIntervalMs: 6100,
                label: 'Gemini Flash (~10 req/min)'
            };
        }
        return {
            rpm: 12,
            tpm: 200000,
            burst: 3,
            burstSpacingMs: 1500,
            minIntervalMs: 5000,
            label: 'Gemini (~12 req/min)'
        };
    }

    if (provider === 'deepseek') {
        return {
            rpm: 60,
            tpm: null,
            burst: 5,
            burstSpacingMs: 300,
            minIntervalMs: 1000,
            label: 'DeepSeek (cadencia rápida)'
        };
    }

    if (provider === 'local' || provider === 'hymt2') {
        return {
            rpm: null,
            tpm: null,
            burst: Infinity,
            burstSpacingMs: 0,
            minIntervalMs: 0,
            label: 'Local (sin espera artificial)'
        };
    }

    return {
        rpm: 30,
        tpm: null,
        burst: 3,
        burstSpacingMs: 1000,
        minIntervalMs: 1500,
        label: 'Estándar'
    };
}

/**
 * Estimate prompt + completion tokens for a JSON translation chunk.
 */
export function estimateTranslationTokens(chunkText = '') {
    const chars = typeof chunkText === 'string' ? chunkText.length : 0;
    return 180 + Math.ceil((chars * 2) / 3.5);
}

const waitWithSignal = (ms, signal) => {
    if (!signal) return new Promise(resolve => setTimeout(resolve, ms));
    if (signal.aborted) return Promise.resolve();
    return new Promise(resolve => {
        const onAbort = () => {
            clearTimeout(timer);
            resolve();
        };
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        signal.addEventListener('abort', onAbort, { once: true });
    });
};

/**
 * Create a sliding-window RPM/TPM + adaptive cooldown rate limiter per provider/model.
 */
export function createRateLimiter({ now = () => Date.now() } = {}) {
    const buckets = new Map();

    const getBucket = (provider, model = '') => {
        const key = `${provider || 'unknown'}:${model || ''}`;
        let bucket = buckets.get(key);
        if (!bucket) {
            bucket = {
                window: [],
                lastRequestAt: 0,
                cooldownUntil: 0,
                backoffFactor: 1,
                consecutiveSuccess: 0
            };
            buckets.set(key, bucket);
        }
        return bucket;
    };

    const prune = (bucket, currentNow) => {
        while (bucket.window.length > 0 && currentNow - bucket.window[0].at >= WINDOW_MS) {
            bucket.window.shift();
        }
    };

    const computeWaitMs = ({ provider, model = '', chunkText = '', manualDelayMs = null } = {}) => {
        const profile = getProviderRateProfile(provider, model);
        const bucket = getBucket(provider, model);
        const currentNow = now();
        prune(bucket, currentNow);

        const cooldownWait = Math.max(0, bucket.cooldownUntil - currentNow);

        if (manualDelayMs !== null && Number.isFinite(manualDelayMs)) {
            const clampedManual = Math.max(0, manualDelayMs);
            const elapsed = bucket.lastRequestAt ? Math.max(0, currentNow - bucket.lastRequestAt) : Infinity;
            const spacingWait = bucket.lastRequestAt ? Math.max(0, clampedManual - elapsed) : 0;
            const waitMs = Math.max(spacingWait, cooldownWait);
            const reason = waitMs === 0 ? 'none' : cooldownWait > spacingWait ? 'cooldown' : 'manual';
            return { waitMs, reason, profile };
        }

        if (profile.minIntervalMs === 0 && !profile.rpm && !profile.tpm) {
            return {
                waitMs: cooldownWait,
                reason: cooldownWait > 0 ? 'cooldown' : 'none',
                profile
            };
        }

        const elapsed = bucket.lastRequestAt ? Math.max(0, currentNow - bucket.lastRequestAt) : Infinity;
        const baseInterval = bucket.window.length < (profile.burst || 1) && bucket.backoffFactor === 1
            ? (profile.burstSpacingMs ?? profile.minIntervalMs)
            : Math.min(MAX_ADAPTIVE_INTERVAL_MS, Math.round(profile.minIntervalMs * bucket.backoffFactor));
        const spacingWait = bucket.lastRequestAt ? Math.max(0, baseInterval - elapsed) : 0;

        let rpmWait = 0;
        if (profile.rpm && bucket.window.length >= profile.rpm) {
            rpmWait = Math.max(0, (bucket.window[0].at + WINDOW_MS) - currentNow + WINDOW_SAFETY_BUFFER_MS);
        }

        let tpmWait = 0;
        if (profile.tpm && bucket.window.length > 0) {
            const needed = estimateTranslationTokens(chunkText);
            const usedTokens = bucket.window.reduce((sum, entry) => sum + entry.tokens, 0);
            if (usedTokens + needed > profile.tpm) {
                let freed = 0;
                for (const entry of bucket.window) {
                    freed += entry.tokens;
                    if (usedTokens - freed + needed <= profile.tpm) {
                        tpmWait = Math.max(0, (entry.at + WINDOW_MS) - currentNow + WINDOW_SAFETY_BUFFER_MS);
                        break;
                    }
                }
                if (tpmWait === 0) {
                    const lastEntry = bucket.window[bucket.window.length - 1];
                    tpmWait = Math.max(0, (lastEntry.at + WINDOW_MS) - currentNow + WINDOW_SAFETY_BUFFER_MS);
                }
            }
        }

        const waitMs = Math.max(spacingWait, rpmWait, tpmWait, cooldownWait);
        let reason = 'none';
        if (waitMs > 0) {
            if (cooldownWait === waitMs) reason = 'cooldown';
            else if (tpmWait === waitMs) reason = 'tpm';
            else if (rpmWait === waitMs) reason = 'rpm';
            else reason = 'spacing';
        }
        return { waitMs, reason, profile };
    };

    const acquire = async ({
        provider,
        model = '',
        chunkText = '',
        manualDelayMs = null,
        minWaitMs = 0,
        wait,
        isActive = () => true,
        status = () => 'running',
        signal,
        onWait = () => {}
    } = {}) => {
        const sleep = wait || (ms => waitWithSignal(ms, signal));
        const assertActive = () => {
            if (signal?.aborted || !isActive() || status() === 'stopped') {
                throw new Error('Traducción detenida por el usuario.');
            }
        };
        const awaitReady = async () => {
            assertActive();
            while (status() === 'paused') {
                await sleep(250);
                assertActive();
            }
        };

        let notified = false;
        let totalWaited = 0;
        let lastProfile = getProviderRateProfile(provider, model);
        const minDeadline = minWaitMs > 0 ? now() + Math.max(0, Number(minWaitMs) || 0) : 0;

        while (true) {
            await awaitReady();
            const plan = computeWaitMs({ provider, model, chunkText, manualDelayMs });
            const extraWait = minDeadline > 0 ? Math.max(0, minDeadline - now()) : 0;
            const effectiveWaitMs = Math.max(plan.waitMs, extraWait);
            const effectiveReason = extraWait > plan.waitMs ? 'cooldown' : plan.reason;
            lastProfile = plan.profile;
            if (effectiveWaitMs <= 0) break;

            if (!notified && effectiveWaitMs >= 1000) {
                notified = true;
                onWait({ waitMs: effectiveWaitMs, reason: effectiveReason, profile: plan.profile });
            }

            let remaining = effectiveWaitMs;
            while (remaining > 0) {
                const step = Math.min(250, remaining);
                await sleep(step);
                totalWaited += step;
                remaining -= step;
                await awaitReady();
            }
        }

        const currentNow = now();
        const bucket = getBucket(provider, model);
        prune(bucket, currentNow);
        bucket.window.push({ at: currentNow, tokens: estimateTranslationTokens(chunkText) });
        bucket.lastRequestAt = currentNow;
        return { waitedMs: totalWaited, profile: lastProfile };
    };

    const setCooldown = ({ provider, model = '', cooldownMs = 0 } = {}) => {
        const duration = Math.max(0, Number(cooldownMs) || 0);
        if (!duration) return;
        const bucket = getBucket(provider, model);
        const currentNow = now();
        bucket.cooldownUntil = Math.max(bucket.cooldownUntil, currentNow + duration);
    };

    const clearCooldown = ({ provider, model = '' } = {}) => {
        const bucket = getBucket(provider, model);
        bucket.cooldownUntil = 0;
    };

    const onRateLimit = ({ provider, model = '', retryAfterMs = 0 } = {}) => {
        const bucket = getBucket(provider, model);
        const currentNow = now();
        bucket.consecutiveSuccess = 0;
        bucket.backoffFactor = Math.min(2.5, Number((bucket.backoffFactor * 1.4).toFixed(2)));
        const cooldownMs = Math.min(MAX_COOLDOWN_MS, Math.max(retryAfterMs || 0, MIN_RATE_LIMIT_COOLDOWN_MS));
        bucket.cooldownUntil = Math.max(bucket.cooldownUntil, currentNow + cooldownMs);
    };

    const onSuccess = ({ provider, model = '' } = {}) => {
        const bucket = getBucket(provider, model);
        bucket.cooldownUntil = 0;
        bucket.consecutiveSuccess += 1;
        if (bucket.consecutiveSuccess >= 3 && bucket.backoffFactor > 1) {
            bucket.backoffFactor = Math.max(1, Number((bucket.backoffFactor * 0.85).toFixed(2)));
        }
    };

    const reset = () => buckets.clear();

    return { computeWaitMs, acquire, setCooldown, clearCooldown, onRateLimit, onSuccess, reset };
}
