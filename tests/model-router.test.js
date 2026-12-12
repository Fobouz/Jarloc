import test from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter } from '../src/core/translation/rateLimiter.js';
import { classifyWorkload, createModelRouter, expandSmartRoutes, getRouteCapabilities, pickBestDefaultModel, resolveTranslationRoutes } from '../src/core/translation/modelRouter.js';

test('classifyWorkload and getRouteCapabilities differentiate small fast routes from large-TPM and slower routes', () => {
    assert.equal(classifyWorkload('{"a":"hello"}', 1), 'small');
    assert.equal(classifyWorkload('x'.repeat(2500), 15), 'medium');
    assert.equal(classifyWorkload('x'.repeat(6500), 30), 'large');

    const groqCaps = getRouteCapabilities('groq', 'qwen/qwen3.8-27b');
    const geminiCaps = getRouteCapabilities('gemini', 'gemini-2.5-flash-lite');
    const openrouterCaps = getRouteCapabilities('openrouter', 'openrouter/free');
    const localCaps = getRouteCapabilities('local', 'qwen');

    assert.ok(groqCaps.maxChunkChars < geminiCaps.maxChunkChars);
    assert.ok(openrouterCaps.timeoutMs > groqCaps.timeoutMs);
    assert.equal(localCaps.maxChunkKeys, 8);
});

test('modelRouter routes small payloads to Groq, large payloads to Gemini Flash-Lite, and bypasses saturated routes', async () => {
    let clock = 10_000;
    const wait = async ms => { clock += ms; };
    const limiter = createRateLimiter({ now: () => clock });
    const router = createModelRouter({ rateLimiter: limiter, now: () => clock });

    const routes = [
        { provider: 'openrouter', model: 'openrouter/free', connectedAt: 1 },
        { provider: 'groq', model: 'qwen/qwen3.8-27b', connectedAt: 1 },
        { provider: 'gemini', model: 'gemini-2.5-flash-lite', connectedAt: 1 },
        { provider: 'local', model: 'qwen2.5', connectedAt: 1 }
    ];

    const smallPick = router.selectRoute({ routes, chunkText: '{"k":"Sword"}', keyCount: 1 });
    assert.equal(smallPick.route.provider, 'groq');
    assert.equal(smallPick.workload, 'small');

    const largeText = JSON.stringify(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, 'Long description '.repeat(12)])));
    const largePick = router.selectRoute({ routes, chunkText: largeText, keyCount: 30 });
    assert.equal(largePick.route.provider, 'gemini');
    assert.equal(largePick.workload, 'large');

    // Saturate Groq TPM so its waitMs exceeds 2.5s -> router switches immediately to Gemini even for small payloads.
    const bigForGroq = JSON.stringify({ big: 'x'.repeat(5000) });
    await limiter.acquire({ provider: 'groq', model: 'qwen/qwen3.8-27b', chunkText: bigForGroq, wait });
    clock += 1000;
    const divertedPick = router.selectRoute({ routes, chunkText: bigForGroq, keyCount: 1 });
    assert.equal(divertedPick.route.provider, 'gemini');
    assert.ok(divertedPick.waitMs <= 1000);
});

test('modelRouter respects file affinity while healthy and switches immediately on failure or exhaustion', () => {
    let clock = 20_000;
    const limiter = createRateLimiter({ now: () => clock });
    const router = createModelRouter({ rateLimiter: limiter, now: () => clock });

    const routes = [
        { provider: 'groq', model: 'qwen/qwen3.8-27b', connectedAt: 1 },
        { provider: 'gemini', model: 'gemini-2.5-flash-lite', connectedAt: 1 },
        { provider: 'openrouter', model: 'openrouter/free', connectedAt: 1 }
    ];

    // Keep same provider within the same file when healthy (gemini preferredKey).
    const sameFilePick = router.selectRoute({
        routes,
        chunkText: '{"a":"hello"}',
        keyCount: 1,
        preferredKey: 'gemini:gemini-2.5-flash-lite'
    });
    assert.equal(sameFilePick.route.provider, 'gemini');

    // Timeout on OpenRouter puts it in 15s cooldown (90s on 2nd consecutive timeout).
    const t1 = router.recordFailure(routes[2], Object.assign(new Error('Timeout'), { code: 'PROVIDER_TIMEOUT' }));
    assert.deepEqual(t1, { action: 'cooldown', cooldownMs: 15_000 });
    const t2 = router.recordFailure(routes[2], Object.assign(new Error('Timeout'), { code: 'PROVIDER_TIMEOUT' }));
    assert.deepEqual(t2, { action: 'cooldown', cooldownMs: 90_000 });

    router.recordSuccess(routes[2]);
    const t3 = router.recordFailure(routes[2], Object.assign(new Error('Timeout'), { code: 'PROVIDER_TIMEOUT' }));
    assert.deepEqual(t3, { action: 'cooldown', cooldownMs: 15_000 });

    // Daily quota exhausts route permanently for the session until reconnected with a new connectedAt.
    const exhausted = router.recordFailure(routes[0], Object.assign(new Error('Rate limit exceeded: free-models-per-day'), { status: 429 }));
    assert.equal(exhausted.action, 'exhausted');
    const afterGroqExhausted = router.selectRoute({ routes, chunkText: '{"a":"hello"}', keyCount: 1 });
    assert.equal(afterGroqExhausted.route.provider, 'gemini');

    // Reconnecting Groq with a newer connectedAt restores its health automatically.
    const reconnectedRoutes = [
        { provider: 'groq', model: 'qwen/qwen3.8-27b', connectedAt: 2 },
        routes[1]
    ];
    const restoredPick = router.selectRoute({ routes: reconnectedRoutes, chunkText: '{"a":"hello"}', keyCount: 1 });
    assert.equal(restoredPick.route.provider, 'groq');
});

test('modelRouter returns null when every connected route is exhausted or excluded', () => {
    const router = createModelRouter();
    const routes = [{ provider: 'groq', model: 'qwen/qwen3.8-27b', connectedAt: 1 }];
    router.recordFailure(routes[0], Object.assign(new Error('Unauthorized'), { status: 401 }));
    assert.equal(router.selectRoute({ routes, chunkText: '{}', keyCount: 0 }), null);
});

test('modelRouter applies longer cooldown on 503 overload and classifies big mods as large from totalResourceKeys', () => {
    let clock = 50_000;
    const router = createModelRouter({ now: () => clock });
    const routes = [
        { provider: 'groq', model: 'qwen/qwen3.8-27b', connectedAt: 1 },
        { provider: 'gemini', model: 'gemini-2.5-flash-lite', connectedAt: 1 }
    ];

    const first503 = router.recordFailure(routes[1], Object.assign(new Error('Error 503: high demand'), { status: 503 }));
    assert.deepEqual(first503, { action: 'cooldown', cooldownMs: 20_000 });
    const second503 = router.recordFailure(routes[1], Object.assign(new Error('Error 503: high demand'), { status: 503 }));
    assert.deepEqual(second503, { action: 'cooldown', cooldownMs: 45_000 });

    clock += 50_000;
    const largeByTotal = router.selectRoute({
        routes,
        chunkText: '{"a":"One","b":"Two"}',
        keyCount: 25,
        totalResourceKeys: 120
    });
    assert.equal(largeByTotal.workload, 'large');
    assert.equal(largeByTotal.route.provider, 'gemini');
});

test('pickBestDefaultModel skips incompatible models and expandSmartRoutes enables intra-provider failover', () => {
    const geminiModels = [
        'antigravity-preview-05-2026',
        'gemini-2.0-flash-exp-image-generation',
        'gemini-2.5-flash',
        'gemini-3.5-flash-lite',
        'gemma-3-27b-it'
    ];
    assert.equal(pickBestDefaultModel('gemini', geminiModels), 'gemini-3.5-flash-lite');

    const groqModels = [
        'allam-2-7b',
        'canopylabs/orpheus-v1-english',
        'llama-3.3-70b-versatile',
        'whisper-large-v3'
    ];
    assert.equal(pickBestDefaultModel('groq', groqModels), 'llama-3.3-70b-versatile');

    const expanded = expandSmartRoutes([
        { provider: 'gemini', model: 'gemini-3.5-flash-lite', models: geminiModels, connectedAt: 1 },
        { provider: 'openrouter', model: 'openrouter/free', models: ['openrouter/free'], connectedAt: 1 }
    ]);
    assert.deepEqual(
        expanded.filter(r => r.provider === 'gemini').map(r => r.model),
        ['gemini-3.5-flash-lite', 'gemini-2.5-flash']
    );

    const router = createModelRouter();
    // 400 permanently exhausts only the failing route, preserving sibling models of the same provider.
    const badResult = router.recordFailure({ provider: 'gemini', model: 'antigravity-preview-05-2026' }, Object.assign(new Error('Error 400: JSON mode is not enabled'), { status: 400 }));
    assert.equal(badResult.action, 'exhausted');

    // 503 on primary Gemini large route fails over to backup Gemini model before OpenRouter.
    router.recordFailure(expanded[0], Object.assign(new Error('Error 503: high demand'), { status: 503 }));
    const nextLarge = router.selectRoute({
        routes: expanded,
        chunkText: 'x'.repeat(6500),
        keyCount: 30,
        excludeKeys: new Set(['gemini:gemini-3.5-flash-lite'])
    });
    assert.equal(nextLarge.route.provider, 'gemini');
    assert.equal(nextLarge.route.model, 'gemini-2.5-flash');
});

test('expandSmartRoutes diversifies Gemini families, skips duplicate previews, exhausts provider on account-wide quota, and escalates 503 cooldown', () => {
    const geminiPool = [
        'gemini-3.5-flash-lite',
        'gemini-3.1-flash-lite',
        'gemini-3.1-flash-lite-preview',
        'gemini-2.5-flash-lite',
        'gemini-3.8-flash',
        'gemini-2.5-flash',
        'gemini-2.0-flash'
    ];
    const openrouterPool = ['openrouter/free', 'google/gemma-4-31b-it:free'];
    const routes = expandSmartRoutes([
        { provider: 'gemini', model: 'gemini-3.5-flash-lite', models: geminiPool, connectedAt: 1 },
        { provider: 'openrouter', model: 'openrouter/free', models: openrouterPool, connectedAt: 1 }
    ]);
    const geminiSelected = routes.filter(r => r.provider === 'gemini').map(r => r.model);
    assert.equal(geminiSelected.includes('gemini-3.1-flash-lite-preview'), false);
    assert.ok(geminiSelected.includes('gemini-3.8-flash'));
    assert.ok(geminiSelected.includes('gemini-2.5-flash'));

    let clock = 100_000;
    const router = createModelRouter({ now: () => clock });
    const first503 = router.recordFailure(routes[0], Object.assign(new Error('503'), { status: 503 }));
    const second503 = router.recordFailure(routes[0], Object.assign(new Error('503'), { status: 503 }));
    const third503 = router.recordFailure(routes[0], Object.assign(new Error('503'), { status: 503 }));
    const fourth503 = router.recordFailure(routes[0], Object.assign(new Error('503'), { status: 503 }));
    assert.deepEqual(
        [first503.cooldownMs, second503.cooldownMs, third503.cooldownMs, fourth503.cooldownMs],
        [20_000, 45_000, 120_000, 300_000]
    );

    // Account-wide free-models-per-day on one OpenRouter model exhausts all OpenRouter models until reconnected.
    const orPrimary = routes.find(r => r.provider === 'openrouter' && r.model === 'openrouter/free');
    router.recordFailure(orPrimary, Object.assign(new Error('Rate limit exceeded: free-models-per-day'), { status: 429 }));
    const orOnly = routes.filter(r => r.provider === 'openrouter');
    assert.equal(router.selectRoute({ routes: orOnly, chunkText: '{"a":"b"}', keyCount: 1 }), null);

    // Reconnecting OpenRouter with a newer connectedAt restores it.
    const reconnectedOr = expandSmartRoutes([{ provider: 'openrouter', model: 'openrouter/free', models: openrouterPool, connectedAt: 2 }]);
    assert.equal(router.selectRoute({ routes: reconnectedOr, chunkText: '{"a":"b"}', keyCount: 1 }).route.provider, 'openrouter');
});

test('Groq qwen3.8-27b uses bounded 1000-OTPM chunk capabilities and ranks behind higher-TPM models', () => {
    const caps = getRouteCapabilities('groq', 'qwen/qwen3.8-27b');
    assert.equal(caps.maxChunkKeys, 6);
    assert.equal(caps.maxChunkChars, 1500);
    assert.equal(pickBestDefaultModel('groq', ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b']), 'openai/gpt-oss-120b');
});

test('transient Groq 400 JSON generation errors cooldown without exhausting the model, and expandSmartRoutes covers 2.5/2.0 Flash', () => {
    const router = createModelRouter();
    const groq120b = { provider: 'groq', model: 'openai/gpt-oss-120b', connectedAt: 1 };
    const groq20b = { provider: 'groq', model: 'openai/gpt-oss-20b', connectedAt: 1 };

    const r1 = router.recordFailure(groq120b, Object.assign(new Error('Error 400: Failed to generate JSON.'), { status: 400 }));
    const r2 = router.recordFailure(groq20b, Object.assign(new Error('Error 400: Failed to validate JSON.'), { status: 400 }));
    assert.equal(r1.action, 'cooldown');
    assert.equal(r2.action, 'cooldown');

    const incompatible = router.recordFailure(
        { provider: 'gemini', model: 'antigravity-preview-05-2026', connectedAt: 1 },
        Object.assign(new Error('Error 400: JSON mode is not enabled'), { status: 400 })
    );
    assert.equal(incompatible.action, 'exhausted');

    const fullGeminiPool = [
        'gemini-3.5-flash-lite',
        'gemini-3.1-flash-lite',
        'gemini-3.8-flash',
        'gemini-3.7-flash',
        'gemini-3.6-flash',
        'gemini-3.5-flash',
        'gemini-2.5-flash',
        'gemini-2.0-flash',
        'gemini-2.5-pro'
    ];
    const expanded = expandSmartRoutes([{ provider: 'gemini', model: 'gemini-3.5-flash-lite', models: fullGeminiPool, connectedAt: 1 }]);
    const selected = expanded.map(r => r.model);
    assert.ok(selected.includes('gemini-2.5-flash'));
    assert.ok(selected.includes('gemini-2.0-flash'));
});

test('resolveTranslationRoutes isolates Local LLM, enforces strictLocalMode, and requires opt-in for cross-provider routing', () => {
    const connections = [
        { provider: 'gemini', model: 'gemini-2.5-flash-lite', models: ['gemini-2.5-flash-lite', 'gemini-2.5-flash'], connectedAt: 1 },
        { provider: 'groq', model: 'llama-3.3-70b-versatile', models: ['llama-3.3-70b-versatile'], connectedAt: 2 },
        { provider: 'local', model: 'qwen2.5:7b', models: ['qwen2.5:7b', 'llama3:8b'], localUrl: 'http://localhost:11434/v1', connectedAt: 3 }
    ];

    // Selecting Local LLM guarantees strictly local routes even when Gemini/Groq are connected and cross-provider is true.
    const localPlan = resolveTranslationRoutes({
        activeProvider: 'local',
        selectedModel: 'qwen2.5:7b',
        localUrl: 'http://localhost:11434/v1',
        routableConnections: connections,
        modelFailoverEnabled: true,
        crossProviderRoutingEnabled: true,
        strictLocalMode: false
    });
    assert.equal(localPlan.mode, 'strict-local');
    assert.deepEqual(localPlan.allowedProviders, ['local']);
    assert.ok(localPlan.routes.every(route => route.provider === 'local'));

    // strictLocalMode blocks any external provider before emitting requests.
    const blockedPlan = resolveTranslationRoutes({
        activeProvider: 'gemini',
        selectedModel: 'gemini-2.5-flash-lite',
        routableConnections: connections,
        strictLocalMode: true
    });
    assert.equal(blockedPlan.mode, 'blocked-by-strict-local');
    assert.equal(blockedPlan.routes.length, 0);
    assert.ok(blockedPlan.blockedReason);

    // By default (crossProviderRoutingEnabled = false), Gemini rotates only its own models and never spills over to Groq.
    const singleProviderPlan = resolveTranslationRoutes({
        activeProvider: 'gemini',
        selectedModel: 'gemini-2.5-flash-lite',
        routableConnections: connections,
        modelFailoverEnabled: true,
        crossProviderRoutingEnabled: false
    });
    assert.equal(singleProviderPlan.mode, 'single-provider-multi-model');
    assert.deepEqual(singleProviderPlan.allowedProviders, ['gemini']);
    assert.deepEqual(singleProviderPlan.routes.map(route => route.model), ['gemini-2.5-flash-lite', 'gemini-2.5-flash']);

    // Disabling model failover keeps strictly the selected model only.
    const fixedModelPlan = resolveTranslationRoutes({
        activeProvider: 'gemini',
        selectedModel: 'gemini-2.5-flash-lite',
        routableConnections: connections,
        modelFailoverEnabled: false,
        crossProviderRoutingEnabled: false
    });
    assert.equal(fixedModelPlan.useSmartRouting, false);
    assert.deepEqual(fixedModelPlan.routes.map(route => `${route.provider}:${route.model}`), ['gemini:gemini-2.5-flash-lite']);

    // Opting into cross-provider routing enables all connected routable providers explicitly.
    const multiPlan = resolveTranslationRoutes({
        activeProvider: 'gemini',
        selectedModel: 'gemini-2.5-flash-lite',
        routableConnections: connections,
        modelFailoverEnabled: true,
        crossProviderRoutingEnabled: true
    });
    assert.equal(multiPlan.mode, 'multi-provider');
    assert.ok(multiPlan.allowedProviders.includes('gemini'));
    assert.ok(multiPlan.allowedProviders.includes('groq'));
});

test('modelRouter synchronizes 503 cooldowns with rateLimiter and acquire honors pause and cancellation without firing early', async () => {
    let clock = 1_000_000;
    let status = 'running';
    let pausedTicks = 0;
    const wait = async ms => {
        clock += ms;
        if (status === 'paused' && ++pausedTicks === 2) status = 'running';
    };
    const limiter = createRateLimiter({ now: () => clock });
    const router = createModelRouter({ rateLimiter: limiter, now: () => clock });
    const routes = [
        { provider: 'gemini', model: 'gemini-2.5-flash-lite', connectedAt: 1 },
        { provider: 'gemini', model: 'gemini-2.5-flash', connectedAt: 1 }
    ];
    const err503 = Object.assign(new Error('503 High demand'), { status: 503 });

    router.recordFailure(routes[0], err503);
    router.recordFailure(routes[1], err503);

    const pick = router.selectRoute({ routes, chunkText: '{}', keyCount: 1 });
    const limiterPlan = limiter.computeWaitMs({ provider: pick.route.provider, model: pick.route.model, chunkText: '{}' });
    assert.equal(pick.waitMs, 20_000);
    assert.equal(limiterPlan.waitMs, 20_000);
    assert.equal(limiterPlan.reason, 'cooldown');

    const startedAt = clock;
    status = 'paused';
    const acquired = await limiter.acquire({
        provider: pick.route.provider,
        model: pick.route.model,
        chunkText: '{}',
        minWaitMs: pick.waitMs,
        status: () => status,
        wait
    });
    assert.equal(pausedTicks, 2);
    assert.ok(clock - startedAt >= 20_000, `expected >= 20000ms elapsed, got ${clock - startedAt}`);
    assert.ok(acquired.waitedMs >= 19_500);

    // Cancellation during router cooldown aborts immediately.
    router.recordFailure(routes[0], err503);
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
        limiter.acquire({ provider: routes[0].provider, model: routes[0].model, minWaitMs: 45_000, signal: controller.signal, wait }),
        /detenida/
    );
});
