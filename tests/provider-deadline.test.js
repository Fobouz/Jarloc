import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { translateWithOpenAICompatible } from '../src/core/translators/openaiCompatible.js';

async function withLocalProvider(t, handler, onFetch = () => {}) {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const address = server.address();
    const originalFetch = globalThis.fetch;
    t.mock.method(globalThis, 'fetch', (url, options) => { onFetch(options); return originalFetch(`http://127.0.0.1:${address.port}/chat/completions`, options); });
    return server;
}

for (const [name, handler] of [
    ['before headers', () => {}],
    ['while reading JSON body', (req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.write('{"choices":'); }]
]) {
    test(`provider deadline aborts the real connection ${name}`, async t => {
        let connectionClosed;
        const closed = new Promise(resolve => { connectionClosed = resolve; });
        const server = await withLocalProvider(t, (req, res) => {
            handler(req, res);
            res.on('close', connectionClosed);
        });
        let error;
        try {
            await translateWithOpenAICompatible('openrouter', 'fake', 'openrouter/free', '{}', 'es', { timeoutMs: 200 });
        } catch (caught) { error = caught; }
        assert.equal(error?.code, 'PROVIDER_TIMEOUT');
        assert.equal(error?.retryable, false);
        assert.equal(error?.status, undefined);
        await Promise.race([closed, delay(1500).then(() => assert.fail('server connection was not aborted'))]);
        server.closeAllConnections();
    });
}

test('fast provider response succeeds and its timer is cleared', async t => {
    let requestSignal;
    await withLocalProvider(t, (req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: '{"hello":"hola"}' } }] }));
    }, options => { requestSignal = options.signal; });
    const result = await translateWithOpenAICompatible('openrouter', 'fake', 'openrouter/free', '{}', 'es', { timeoutMs: 300 });
    assert.deepEqual(result, { hello: 'hola' });
    await delay(350);
    assert.equal(requestSignal.aborted, false);
});

test('invalid translation JSON keeps its provider validation error', async t => {
    await withLocalProvider(t, (req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: '{broken' } }] }));
    });
    await assert.rejects(
        translateWithOpenAICompatible('openrouter', 'fake', 'openrouter/free', '{}', 'es', { timeoutMs: 100 }),
        error => error instanceof SyntaxError && /JSON de traducción válido/.test(error.message)
    );
});
