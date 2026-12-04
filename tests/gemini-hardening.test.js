import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { discoverGeminiModels, translateWithGemini } from '../src/core/translators/gemini.js';
import { translateWithOpenAICompatible } from '../src/core/translators/openaiCompatible.js';
import { translateWithLocalLLM } from '../src/core/translators/localLLM.js';
import { retryTranslation } from '../src/core/translation/retry.js';
import { downloadBlob } from '../src/utils/download.js';

async function withLocalServer(t, handler, onFetch = () => {}) {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const { port } = server.address();
    const originalFetch = globalThis.fetch;
    t.mock.method(globalThis, 'fetch', (url, options) => {
        onFetch(url, options);
        return originalFetch(`http://127.0.0.1:${port}`, options);
    });
    return server;
}

test('Gemini sends API key via x-goog-api-key header and requests JSON output', async t => {
    const requests = [];
    t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
        requests.push({ url, options });
        if (url.endsWith('/models')) {
            return new Response(JSON.stringify({
                models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }]
            }), { status: 200 });
        }
        return new Response(JSON.stringify({
            candidates: [{ content: { parts: [{ text: '{"hello":"Hola"}' }] } }]
        }), { status: 200 });
    });

    const models = await discoverGeminiModels('SIMULATED-GEMINI-KEY');
    assert.deepEqual(models, ['gemini-2.5-flash']);
    assert.equal(requests[0].url, 'https://generativelanguage.googleapis.com/v1beta/models');
    assert.equal(requests[0].options.headers['x-goog-api-key'], 'SIMULATED-GEMINI-KEY');

    const translated = await translateWithGemini('SIMULATED-GEMINI-KEY', 'gemini-2.5-flash', '{"hello":"Hello"}', 'es_es');
    assert.deepEqual(translated, { hello: 'Hola' });
    assert.equal(requests[1].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
    assert.equal(requests[1].options.headers['x-goog-api-key'], 'SIMULATED-GEMINI-KEY');
    const body = JSON.parse(requests[1].options.body);
    assert.equal(body.generationConfig.responseMimeType, 'application/json');
});

test('Gemini checks res.ok before parsing JSON and parses numeric Retry-After', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response('<html>Bad Gateway</html>', {
        status: 502,
        statusText: 'Bad Gateway',
        headers: { 'Content-Type': 'text/html', 'Retry-After': '4' }
    }));

    await assert.rejects(
        discoverGeminiModels('SIMULATED-KEY'),
        error => !(error instanceof SyntaxError) && error.status === 502 && error.retryAfterMs === 4000
    );

    await assert.rejects(
        translateWithGemini('SIMULATED-KEY', 'gemini-2.5-flash', '{}', 'es_es'),
        error => !(error instanceof SyntaxError) && error.status === 502 && error.retryAfterMs === 4000
    );
});

test('Gemini parses HTTP-date Retry-After headers', async t => {
    const futureDate = new Date(Date.now() + 5000).toUTCString();
    t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ error: { message: 'Busy' } }), {
        status: 429,
        headers: { 'Retry-After': futureDate }
    }));

    let caught;
    try {
        await translateWithGemini('SIMULATED-KEY', 'gemini-2.5-flash', '{}', 'es_es');
    } catch (error) {
        caught = error;
    }
    assert.equal(caught?.status, 429);
    assert.equal(typeof caught?.retryAfterMs, 'number');
    assert.ok(caught.retryAfterMs > 0 && caught.retryAfterMs <= 6000);
});

test('Gemini marks TypeError network failures as retryable and integrates with retryTranslation', async t => {
    let attempts = 0;
    t.mock.method(globalThis, 'fetch', async () => {
        attempts++;
        if (attempts === 1) throw new TypeError('Failed to fetch');
        return new Response(JSON.stringify({
            candidates: [{ content: { parts: [{ text: '{"ok":"Vale"}' }] } }]
        }), { status: 200 });
    });

    const pauses = [];
    const result = await retryTranslation(
        () => translateWithGemini('SIMULATED-KEY', 'gemini-2.5-flash', '{"ok":"OK"}', 'es_es'),
        { wait: async ms => pauses.push(ms) }
    );
    assert.deepEqual(result, { ok: 'Vale' });
    assert.equal(attempts, 2);
    assert.equal(pauses.reduce((sum, ms) => sum + ms, 0), 2000);
});

for (const [name, handler] of [
    ['before headers', () => {}],
    ['while reading JSON body', (_req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.write('{"candidates":'); }]
]) {
    test(`Gemini deadline aborts the real connection ${name}`, async t => {
        let connectionClosed;
        const closed = new Promise(resolve => { connectionClosed = resolve; });
        const server = await withLocalServer(t, (req, res) => {
            handler(req, res);
            res.on('close', connectionClosed);
        });

        let error;
        try {
            await translateWithGemini('SIMULATED-KEY', 'gemini-2.5-flash', '{}', 'es_es', { timeoutMs: 150 });
        } catch (caught) {
            error = caught;
        }
        assert.equal(error?.code, 'PROVIDER_TIMEOUT');
        assert.equal(error?.retryable, false);
        assert.equal(error?.status, undefined);
        await Promise.race([closed, delay(1500).then(() => assert.fail('server connection was not aborted'))]);
        server.closeAllConnections();
    });
}

test('Gemini clears timeout timer on fast response', async t => {
    let requestSignal;
    await withLocalServer(t, (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"hello":"hola"}' }] } }] }));
    }, (_url, options) => { requestSignal = options.signal; });

    const result = await translateWithGemini('SIMULATED-KEY', 'gemini-2.5-flash', '{}', 'es_es', { timeoutMs: 250 });
    assert.deepEqual(result, { hello: 'hola' });
    await delay(300);
    assert.equal(requestSignal.aborted, false);
});

for (const [name, invoke] of [
    ['Gemini', (signal) => translateWithGemini('SIMULATED-KEY', 'gemini-2.5-flash', '{}', 'es_es', { signal, timeoutMs: 5000 })],
    ['OpenAI-compatible', (signal) => translateWithOpenAICompatible('openrouter', 'SIMULATED-KEY', 'openrouter/free', '{}', 'es_es', { signal, timeoutMs: 5000 })],
    ['Local LLM', (signal) => translateWithLocalLLM('http://127.0.0.1:11434/v1', 'mock-model', '{}', 'es_es', { signal, timeoutMs: 5000 })]
]) {
    test(`${name} rejects immediately on pre-aborted AbortSignal without calling fetch`, async t => {
        const preAborted = new AbortController();
        preAborted.abort();
        let fetchCalls = 0;
        t.mock.method(globalThis, 'fetch', async () => { fetchCalls++; throw new Error('should not fetch'); });
        await assert.rejects(invoke(preAborted.signal), error => error.name === 'AbortError');
        assert.equal(fetchCalls, 0);
    });

    test(`${name} aborts in-flight HTTP request and closes connection when AbortSignal fires`, async t => {
        let connectionClosed;
        const closed = new Promise(resolve => { connectionClosed = resolve; });
        let requestStarted;
        const started = new Promise(resolve => { requestStarted = resolve; });
        const server = await withLocalServer(t, (_req, res) => {
            requestStarted();
            res.on('close', connectionClosed);
        });

        const controller = new AbortController();
        const pending = invoke(controller.signal);
        await started;
        controller.abort();

        await assert.rejects(pending, error => error.name === 'AbortError' && !/Timeout/.test(error.message));
        await Promise.race([closed, delay(1500).then(() => assert.fail('server connection was not aborted'))]);
        server.closeAllConnections();
    });
}

test('retryTranslation stops immediately during backoff when AbortSignal fires', async () => {
    const controller = new AbortController();
    let calls = 0;
    const pending = retryTranslation(async () => {
        calls++;
        throw Object.assign(new Error('Busy'), { status: 503 });
    }, { signal: controller.signal });

    await delay(30);
    controller.abort();

    await assert.rejects(pending, /detenida/);
    assert.equal(calls, 1);
});

test('downloadBlob defers ObjectURL revocation by 1000ms and cleans DOM even when click throws', async t => {
    const created = [];
    const revoked = [];
    const scheduled = [];
    let removedCount = 0;
    let shouldThrow = false;
    const fakeLink = {
        href: '',
        download: '',
        click() { if (shouldThrow) throw new Error('Simulated click failure'); },
        remove() { removedCount++; }
    };

    const originalDocument = globalThis.document;
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const originalSetTimeout = globalThis.setTimeout;

    t.after(() => {
        globalThis.document = originalDocument;
        URL.createObjectURL = originalCreateObjectURL;
        URL.revokeObjectURL = originalRevokeObjectURL;
        globalThis.setTimeout = originalSetTimeout;
    });

    globalThis.document = {
        createElement: () => fakeLink,
        body: { appendChild: () => {} }
    };
    URL.createObjectURL = blob => {
        const url = `blob:test/${created.length}`;
        created.push({ url, blob });
        return url;
    };
    URL.revokeObjectURL = url => revoked.push(url);
    globalThis.setTimeout = (fn, ms) => {
        scheduled.push({ fn, ms });
        return scheduled.length;
    };

    downloadBlob(new Blob(['{}'], { type: 'application/json' }), 'ok.json');
    assert.equal(fakeLink.download, 'ok.json');
    assert.equal(removedCount, 1);
    assert.deepEqual(revoked, []);
    assert.equal(scheduled.length, 1);
    assert.equal(scheduled[0].ms, 1000);
    scheduled[0].fn();
    assert.deepEqual(revoked, [created[0].url]);

    shouldThrow = true;
    assert.throws(() => downloadBlob(new Blob(['{}'], { type: 'application/json' }), 'out.json'), /Simulated click failure/);
    assert.equal(fakeLink.download, 'out.json');
    assert.equal(removedCount, 2);
    assert.deepEqual(revoked, [created[0].url]);
    assert.equal(scheduled.length, 2);
    assert.equal(scheduled[1].ms, 1000);
    scheduled[1].fn();
    assert.deepEqual(revoked, [created[0].url, created[1].url]);
});
