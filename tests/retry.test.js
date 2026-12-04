import test from 'node:test';
import assert from 'node:assert/strict';
import { retryTranslation } from '../src/core/translation/retry.js';
import { translateWithOpenAICompatible } from '../src/core/translators/openaiCompatible.js';

test('temporary provider errors retry a bounded number of times and preserve the eventual response', async () => {
    let calls = 0;
    const pauses = [];
    const value = await retryTranslation(async () => {
        if (++calls < 3) throw Object.assign(new Error('Unavailable'), { status: 503 });
        return { key: 'Texto %s' };
    }, { wait: async ms => pauses.push(ms) });
    assert.deepEqual(value, { key: 'Texto %s' });
    assert.equal(calls, 3);
    assert.equal(pauses.reduce((n, ms) => n + ms, 0), 6000);
    calls = 0;
    await assert.rejects(retryTranslation(async () => { calls++; throw Object.assign(new Error('Still unavailable'), { status: 502 }); }, { wait: async () => {} }), /Still unavailable/);
    assert.equal(calls, 3);
});

test('bad credentials, daily quotas, malformed JSON and invalid translations are not retried', async () => {
    for (const error of [Object.assign(new Error('Unauthorized 429 text'), { status: 401 }), Object.assign(new Error('Quota'), { status: 429, retryAfterMs: 86400000 }), new SyntaxError('Not JSON'), new Error('PAUSE_REQUESTED: variables altered')]) {
        let calls = 0;
        await assert.rejects(retryTranslation(async () => { calls++; throw error; }, { wait: async () => assert.fail('must not wait') }), error);
        assert.equal(calls, 1);
    }
});

test('cancellation during backoff prevents another provider request and discards a cancelled response', async () => {
    let active = true;
    let calls = 0;
    await assert.rejects(retryTranslation(async () => { calls++; throw Object.assign(new Error('Unavailable'), { status: 503 }); }, { isActive: () => active, wait: async () => { active = false; } }), /detenida/);
    assert.equal(calls, 1);
    active = true;
    await assert.rejects(retryTranslation(async () => { active = false; return { key: 'stale' }; }, { isActive: () => active }), /detenida/);
});

test('paused retries wait for resume and batch stop cancels without relying on file changes', async () => {
    let status = 'running';
    let calls = 0;
    let waits = 0;
    const result = await retryTranslation(async () => {
        if (++calls === 1) { status = 'paused'; throw Object.assign(new Error('Busy'), { status: 429 }); }
        assert.equal(status, 'running');
        return { key: 'Texto' };
    }, { status: () => status, wait: async () => { if (++waits === 3) status = 'running'; } });
    assert.deepEqual(result, { key: 'Texto' });
    assert.equal(calls, 2);
    status = 'running'; calls = 0;
    await assert.rejects(retryTranslation(async () => { calls++; throw Object.assign(new Error('Busy'), { status: 503 }); }, { status: () => status, wait: async () => { status = 'stopped'; } }), /detenida/);
    assert.equal(calls, 1);
});

test('Retry-After is parsed from the actual HTTP response and its minimum is honored', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response('{"error":{"message":"Busy"}}', { status: 429, headers: { 'Retry-After': '3' } }));
    let failure;
    try { await translateWithOpenAICompatible('openrouter', 'fake', 'openrouter/free', '{}', 'es'); }
    catch (error) { failure = error; }
    assert.equal(failure.status, 429);
    assert.equal(failure.retryAfterMs, 3000);
    let calls = 0;
    let waited = 0;
    await retryTranslation(async () => { if (++calls === 1) throw failure; return {}; }, { wait: async ms => { waited += ms; } });
    assert.equal(waited, 3000);
});
