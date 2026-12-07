import { isDailyQuotaError } from '../translators/providerErrors.js';

const temporaryStatuses = new Set([429, 500, 502, 503, 504]);

export function isTemporaryProviderError(error) {
    if (error?.status) {
        if (Number(error.status) === 429 && isDailyQuotaError(error?.message)) return false;
        return temporaryStatuses.has(Number(error.status));
    }
    if (isDailyQuotaError(error?.message)) return false;
    return error?.retryable === true || /\b429\b|overloaded|resource_exhausted|temporarily unavailable/i.test(error?.message || '');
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

export async function retryTranslation(operation, {
    attempts = 3, maxRetryAfterMs = 10000, overloadMinDelayMs = 0, isActive = () => true, status = () => 'running', signal,
    wait, onRetry = () => {}
} = {}) {
    const sleep = wait || (ms => waitWithSignal(ms, signal));
    const assertActive = () => {
        if (signal?.aborted || !isActive() || status() === 'stopped') throw new Error('Traducción detenida por el usuario.');
    };
    const awaitReady = async () => {
        assertActive();
        while (status() === 'paused') { await sleep(250); assertActive(); }
    };
    for (let attempt = 0; attempt < attempts; attempt++) {
        await awaitReady();
        try {
            const result = await operation();
            assertActive();
            return result;
        } catch (error) {
            assertActive();
            // Long quotas, permanent failures and invalid output pause instead of consuming more calls.
            if (!isTemporaryProviderError(error) || attempt + 1 >= attempts || error.retryAfterMs > maxRetryAfterMs) throw error;
            const baseDelay = overloadMinDelayMs > 0 && [502, 503, 504].includes(Number(error?.status))
                ? overloadMinDelayMs * (attempt + 1)
                : 2000 * (attempt + 1);
            const delay = Math.max(baseDelay, error.retryAfterMs || 0);
            onRetry({ attempt: attempt + 1, retries: attempts - 1, delay });
            for (let elapsed = 0; elapsed < delay; elapsed += 250) {
                await sleep(Math.min(250, delay - elapsed));
                await awaitReady();
            }
        }
    }
    throw new Error('No se pudo completar la traducción.');
}
