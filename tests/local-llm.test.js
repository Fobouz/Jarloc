import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import React from 'react';
import { discoverLocalModels, translateWithLocalLLM } from '../src/core/translators/localLLM.js';
import { retryTranslation } from '../src/core/translation/retry.js';
import { useAIConnection } from '../src/hooks/useAIConnection.js';

async function startLocalServer(t, handler) {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => {
        server.closeAllConnections?.();
        server.close(resolve);
    }));
    const { port } = server.address();
    return { server, baseUrl: `http://127.0.0.1:${port}/v1` };
}

function mountHook(renderHook, t) {
    const internals = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
    const previousDispatcher = internals.H;
    const slots = [];
    let cursor = 0;
    let currentResult;

    const dispatcher = {
        useState(initial) {
            const index = cursor++;
            if (!(index in slots)) {
                slots[index] = typeof initial === 'function' ? initial() : initial;
            }
            const setState = (updater) => {
                slots[index] = typeof updater === 'function' ? updater(slots[index]) : updater;
            };
            return [slots[index], setState];
        },
        useRef(initial) {
            const index = cursor++;
            if (!(index in slots)) {
                slots[index] = { current: initial };
            }
            return slots[index];
        }
    };

    const render = () => {
        cursor = 0;
        internals.H = dispatcher;
        try {
            currentResult = renderHook();
            return currentResult;
        } finally {
            internals.H = previousDispatcher;
        }
    };

    t.after(() => {
        internals.H = previousDispatcher;
    });

    render();
    return {
        get current() { return currentResult; },
        rerender: render
    };
}

test('translateWithLocalLLM retries 503 with Retry-After: 0 and returns translated JSON after 2 attempts', async t => {
    let attempts = 0;
    const { baseUrl } = await startLocalServer(t, (req, res) => {
        assert.equal(req.url, '/v1/chat/completions');
        assert.equal(req.method, 'POST');
        attempts++;
        if (attempts === 1) {
            res.writeHead(503, 'Service Unavailable', {
                'Content-Type': 'text/plain',
                'Retry-After': '0'
            });
            res.end('Model loading');
            return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
            choices: [{ message: { content: '{"hello":"Hola"}' } }]
        }));
    });

    const retries = [];
    const result = await retryTranslation(
        () => translateWithLocalLLM(baseUrl, 'local-model', '{"hello":"Hello"}', 'es_es'),
        { onRetry: info => retries.push(info) }
    );

    assert.equal(attempts, 2);
    assert.equal(retries.length, 1);
    assert.deepEqual(result, { hello: 'Hola' });
});

test('localLLM parses numeric and HTTP-date Retry-After headers and marks network TypeErrors as retryable', async t => {
    const futureDate = new Date(Date.now() + 5000).toUTCString();
    let call = 0;
    const { baseUrl } = await startLocalServer(t, (_req, res) => {
        call++;
        if (call === 1) {
            res.writeHead(502, 'Bad Gateway', { 'Retry-After': '4' });
            res.end('bad gateway');
            return;
        }
        res.writeHead(429, 'Too Many Requests', { 'Retry-After': futureDate });
        res.end('rate limited');
    });

    let err502;
    try {
        await discoverLocalModels(baseUrl);
    } catch (error) {
        err502 = error;
    }
    assert.equal(err502?.status, 502);
    assert.equal(err502?.retryAfterMs, 4000);
    assert.match(err502?.message || '', /\b502\b/);

    let err429;
    try {
        await translateWithLocalLLM(baseUrl, 'local-model', '{}', 'es_es');
    } catch (error) {
        err429 = error;
    }
    assert.equal(err429?.status, 429);
    assert.equal(typeof err429?.retryAfterMs, 'number');
    assert.ok(err429.retryAfterMs > 0 && err429.retryAfterMs <= 6000);
    assert.match(err429?.message || '', /\b429\b/);

    t.mock.method(globalThis, 'fetch', async () => {
        throw new TypeError('Failed to fetch');
    });
    await assert.rejects(
        discoverLocalModels('http://127.0.0.1:11434/v1'),
        error => error instanceof TypeError && error.retryable === true
    );
});

test('discoverLocalModels fails with PROVIDER_TIMEOUT when timeoutMs expires and aborts the connection', async t => {
    let connectionClosed;
    const closed = new Promise(resolve => { connectionClosed = resolve; });
    const { server, baseUrl } = await startLocalServer(t, (_req, res) => {
        res.on('close', connectionClosed);
    });

    let caught;
    try {
        await discoverLocalModels(baseUrl, { timeoutMs: 120 });
    } catch (error) {
        caught = error;
    }

    assert.equal(caught?.code, 'PROVIDER_TIMEOUT');
    assert.equal(caught?.retryable, false);
    assert.equal(caught?.status, undefined);
    await Promise.race([closed, delay(1500).then(() => assert.fail('server connection was not aborted on timeout'))]);
    server.closeAllConnections();
});

test('discoverLocalModels rejects on pre-aborted and in-flight AbortSignal', async t => {
    const preAborted = new AbortController();
    preAborted.abort();
    let fetchCalls = 0;
    const originalFetch = globalThis.fetch;
    const fetchMock = t.mock.method(globalThis, 'fetch', async (...args) => {
        fetchCalls++;
        return originalFetch(...args);
    });

    await assert.rejects(
        discoverLocalModels('http://127.0.0.1:11434/v1', { signal: preAborted.signal }),
        error => error.name === 'AbortError' && !/Timeout/.test(error.message)
    );
    assert.equal(fetchCalls, 0);
    fetchMock.mock.restore();

    let connectionClosed;
    const closed = new Promise(resolve => { connectionClosed = resolve; });
    let requestStarted;
    const started = new Promise(resolve => { requestStarted = resolve; });
    const { server, baseUrl } = await startLocalServer(t, (_req, res) => {
        requestStarted();
        res.on('close', connectionClosed);
    });

    const controller = new AbortController();
    const pending = discoverLocalModels(baseUrl, { timeoutMs: 5000, signal: controller.signal });
    await started;
    controller.abort();

    await assert.rejects(
        pending,
        error => error.name === 'AbortError' && !/Timeout/.test(error.message)
    );
    await Promise.race([closed, delay(1500).then(() => assert.fail('server connection was not aborted on signal'))]);
    server.closeAllConnections();
});

test('useAIConnection invalidates connection state when editing localUrl in local mode and aborts in-flight discovery', async t => {
    let holdFirstConnection = false;
    let firstRequestStarted;
    const started = new Promise(resolve => { firstRequestStarted = resolve; });
    let firstConnectionClosed;
    const closed = new Promise(resolve => { firstConnectionClosed = resolve; });

    const { server, baseUrl } = await startLocalServer(t, (req, res) => {
        if (holdFirstConnection) {
            firstRequestStarted();
            res.on('close', firstConnectionClosed);
            return;
        }
        assert.equal(req.url, '/v1/models');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'qwen-local' }, { id: 'llama-local' }] }));
    });

    const hook = mountHook(() => useAIConnection(() => {}), t);
    hook.current.setProvider('local');
    hook.rerender();
    hook.current.setLocalUrl(baseUrl);
    hook.rerender();

    await hook.current.handleConnect();
    hook.rerender();

    assert.equal(hook.current.connectionStatus, 'success');
    assert.deepEqual(hook.current.modelsList, ['llama-local', 'qwen-local']);
    assert.equal(hook.current.selectedModel, 'llama-local');

    // Re-setting the exact same URL must not clear the connected state.
    hook.current.setLocalUrl(baseUrl);
    hook.rerender();
    assert.equal(hook.current.connectionStatus, 'success');
    assert.deepEqual(hook.current.modelsList, ['llama-local', 'qwen-local']);
    assert.equal(hook.current.selectedModel, 'llama-local');

    // Editing localUrl to a new URL must invalidate the connection.
    hook.current.setLocalUrl('http://127.0.0.1:9999/v1');
    hook.rerender();
    assert.equal(hook.current.connectionStatus, 'idle');
    assert.deepEqual(hook.current.modelsList, []);
    assert.equal(hook.current.selectedModel, '');

    // Editing localUrl while handleConnect is in flight must abort discoverLocalModels via signal.
    holdFirstConnection = true;
    hook.current.setLocalUrl(baseUrl);
    hook.rerender();
    const pendingConnect = hook.current.handleConnect();
    await started;
    hook.current.setLocalUrl('http://127.0.0.1:11435/v1');
    hook.rerender();
    await pendingConnect;
    hook.rerender();

    assert.equal(hook.current.connectionStatus, 'idle');
    assert.deepEqual(hook.current.modelsList, []);
    assert.equal(hook.current.selectedModel, '');
    await Promise.race([closed, delay(1500).then(() => assert.fail('in-flight handleConnect request was not aborted'))]);
    server.closeAllConnections();
});
