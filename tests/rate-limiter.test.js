import test from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter, estimateTranslationTokens, getProviderRateProfile } from '../src/core/translation/rateLimiter.js';
import { isDailyQuotaError, parseRetryAfterFromMessage } from '../src/core/translators/providerErrors.js';
import { retryTranslation } from '../src/core/translation/retry.js';

test('getProviderRateProfile covers free-tier and local providers with safe headroom', () => {
    assert.deepEqual(
        { rpm: getProviderRateProfile('openrouter', 'openrouter/free').rpm, min: getProviderRateProfile('openrouter', 'openrouter/free').minIntervalMs },
        { rpm: 18, min: 3400 }
    );
    assert.equal(getProviderRateProfile('groq', 'qwen/qwen3.8-27b').tpm, 6000);
    assert.equal(getProviderRateProfile('groq', 'openai/gpt-oss-120b').tpm, 7200);
    assert.equal(getProviderRateProfile('groq', 'llama-3.3-70b-versatile').tpm, 10500);
    assert.equal(getProviderRateProfile('gemini', 'gemini-2.5-flash-lite').rpm, 14);
    assert.equal(getProviderRateProfile('gemini', 'gemini-2.5-flash').rpm, 10);
    assert.equal(getProviderRateProfile('gemini', 'gemini-2.5-pro').rpm, 5);
    assert.equal(getProviderRateProfile('gemini', 'mock-model').rpm, 12);
    assert.equal(getProviderRateProfile('deepseek', 'deepseek-chat').rpm, 60);
    assert.equal(getProviderRateProfile('local', 'qwen').minIntervalMs, 0);
    assert.equal(getProviderRateProfile('hymt2', 'hy-mt2-1.8b-q8').minIntervalMs, 0);
});

test('estimateTranslationTokens grows proportionally with payload length', () => {
    assert.equal(estimateTranslationTokens(''), 180);
    assert.ok(estimateTranslationTokens('{"a":"hello"}') > 180);
    assert.ok(estimateTranslationTokens('a'.repeat(3500)) >= 2180);
});

test('rateLimiter subtracts real elapsed time and enforces RPM sliding window', async () => {
    let clock = 10_000;
    const sleeps = [];
    const wait = async ms => {
        sleeps.push(ms);
        clock += ms;
    };
    const limiter = createRateLimiter({ now: () => clock });

    // First 3 requests use burstSpacingMs (1500 ms), then steady minIntervalMs (3400 ms).
    const first = await limiter.acquire({ provider: 'openrouter', model: 'openrouter/free', wait });
    assert.equal(first.waitedMs, 0);

    // Simulate 1.2s spent waiting on the API itself -> only 300ms remaining of 1500ms burst spacing.
    clock += 1200;
    const second = await limiter.acquire({ provider: 'openrouter', model: 'openrouter/free', wait });
    assert.equal(second.waitedMs, 300);

    // Simulate 2s spent -> elapsed >= 1500ms -> 0ms wait.
    clock += 2000;
    const third = await limiter.acquire({ provider: 'openrouter', model: 'openrouter/free', wait });
    assert.equal(third.waitedMs, 0);

    // Fourth request switches to steady interval (3400ms).
    const fourth = await limiter.acquire({ provider: 'openrouter', model: 'openrouter/free', wait });
    assert.equal(fourth.waitedMs, 3400);

    // Fill remaining up to 18 RPM inside the same 60s window and confirm sliding-window wait on #19.
    for (let i = 4; i < 18; i++) {
        clock += 3400;
        await limiter.acquire({ provider: 'openrouter', model: 'openrouter/free', wait });
    }
    // Total elapsed since request #1 is 1200 + 300 + 2000 + 3400 + 14*3400 = 54500ms (< 60000ms).
    const nineteenth = await limiter.acquire({ provider: 'openrouter', model: 'openrouter/free', wait });
    assert.ok(nineteenth.waitedMs >= 5500, `expected RPM window wait >= 5500ms, got ${nineteenth.waitedMs}`);
});

test('rateLimiter enforces Groq TPM sliding window on consecutive large single-chunk files', async () => {
    let clock = 50_000;
    const wait = async ms => { clock += ms; };
    const limiter = createRateLimiter({ now: () => clock });
    const bigPayload = JSON.stringify({ k: 'x'.repeat(5000) }); // ~3038 estimated tokens

    const r1 = await limiter.acquire({ provider: 'groq', model: 'qwen/qwen3.8-27b', chunkText: bigPayload, wait });
    assert.equal(r1.waitedMs, 0);

    clock += 2200;
    // Second payload (3038 + 3038 > 6000 TPM) must wait for window expiry instead of firing immediately.
    const r2 = await limiter.acquire({ provider: 'groq', model: 'qwen/qwen3.8-27b', chunkText: bigPayload, wait });
    assert.ok(r2.waitedMs > 50_000, `expected TPM wait > 50s, got ${r2.waitedMs}`);
});

test('rateLimiter manual delay mode spaces consecutive calls deducting elapsed time', async () => {
    let clock = 1000;
    const wait = async ms => { clock += ms; };
    const limiter = createRateLimiter({ now: () => clock });

    assert.equal((await limiter.acquire({ provider: 'openrouter', model: 'openrouter/free', manualDelayMs: 500, wait })).waitedMs, 0);
    clock += 200;
    assert.equal((await limiter.acquire({ provider: 'openrouter', model: 'openrouter/free', manualDelayMs: 500, wait })).waitedMs, 300);
    clock += 600;
    assert.equal((await limiter.acquire({ provider: 'openrouter', model: 'openrouter/free', manualDelayMs: 500, wait })).waitedMs, 0);
});

test('rateLimiter applies adaptive backoff on 429 and recovers after 3 successes', async () => {
    let clock = 10_000;
    const wait = async ms => { clock += ms; };
    const limiter = createRateLimiter({ now: () => clock });

    await limiter.acquire({ provider: 'groq', model: 'qwen/qwen3.8-27b', wait });
    limiter.onRateLimit({ provider: 'groq', model: 'qwen/qwen3.8-27b', retryAfterMs: 6500 });

    const planAfter429 = limiter.computeWaitMs({ provider: 'groq', model: 'qwen/qwen3.8-27b' });
    assert.equal(planAfter429.reason, 'cooldown');
    assert.equal(planAfter429.waitMs, 6500);

    await limiter.acquire({ provider: 'groq', model: 'qwen/qwen3.8-27b', wait });
    limiter.onSuccess({ provider: 'groq', model: 'qwen/qwen3.8-27b' });
    limiter.onSuccess({ provider: 'groq', model: 'qwen/qwen3.8-27b' });
    limiter.onSuccess({ provider: 'groq', model: 'qwen/qwen3.8-27b' });

    // After 3 successes, backoffFactor (1.4 -> 1.19) steps down from initial 1.4x.
    clock += 2700; // > 2200 * 1.19 = 2618ms, < 2200 * 1.4 = 3080ms
    const recoveredPlan = limiter.computeWaitMs({ provider: 'groq', model: 'qwen/qwen3.8-27b' });
    assert.equal(recoveredPlan.waitMs, 0);
});

test('rateLimiter acquire supports immediate cancellation and pause/resume', async () => {
    let clock = 1000;
    let status = 'running';
    let pausedTicks = 0;
    const limiter = createRateLimiter({ now: () => clock });
    const wait = async ms => {
        clock += ms;
        if (status === 'paused' && ++pausedTicks === 2) status = 'running';
    };

    await limiter.acquire({ provider: 'openrouter', model: 'openrouter/free', wait });
    status = 'paused';
    const resumed = await limiter.acquire({ provider: 'openrouter', model: 'openrouter/free', status: () => status, wait });
    assert.ok(pausedTicks === 2);
    assert.ok(resumed.waitedMs >= 0);

    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
        limiter.acquire({ provider: 'openrouter', model: 'openrouter/free', signal: controller.signal, wait }),
        /detenida/
    );
});

test('parseRetryAfterFromMessage and daily quota detection prevent wasted retries', async () => {
    assert.equal(parseRetryAfterFromMessage('Rate limit reached. Please try again in 6.42s.'), 6420);
    assert.equal(parseRetryAfterFromMessage('Please try again in 1m 12.5s'), 72500);
    assert.equal(parseRetryAfterFromMessage('Retry after 500ms'), 500);
    assert.equal(parseRetryAfterFromMessage('Generic error'), undefined);

    assert.equal(isDailyQuotaError('Rate limit exceeded: free-models-per-day'), true);
    assert.equal(isDailyQuotaError('Requests per day limit reached (RPD)'), true);
    assert.equal(isDailyQuotaError('Please try again in 4s'), false);

    let calls = 0;
    await assert.rejects(
        retryTranslation(async () => {
            calls++;
            throw Object.assign(new Error('Rate limit exceeded: requests per day'), { status: 429 });
        }, { wait: async () => assert.fail('must not retry daily quota') }),
        /requests per day/
    );
    assert.equal(calls, 1);
});
