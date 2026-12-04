import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { checkpointId, validateCheckpoint } from '../src/core/storage/batchProgressStore.js';
import { translateModLanguages } from '../src/core/processors/modpackLanguages.js';
import { discoverOpenAIModels, translateWithOpenAICompatible } from '../src/core/translators/openaiCompatible.js';

test('checkpoints distinguish file content and locale, not just filename', async () => {
    const file = new Blob(['version one']);
    const id = await checkpointId(file, 'es_es');
    assert.equal(id, await checkpointId(new Blob(['version one']), 'es_es'));
    assert.notEqual(id, await checkpointId(new Blob(['version two']), 'es_es'));
    assert.notEqual(id, await checkpointId(file, 'pt_pt'));
});

test('backup validation keeps only translation fields and rejects malformed data', () => {
    const record = { version: 1, id: `${'a'.repeat(64)}:es_es`, files: { 'assets/test/lang/en_us.json': { hello: 'Hola' } }, apiKey: 'not-a-real-key' };
    assert.equal(Object.hasOwn(validateCheckpoint(record), 'apiKey'), false);
    assert.throws(() => validateCheckpoint({ ...record, id: 'filename-only' }));
    assert.throws(() => validateCheckpoint({ ...record, files: { '../path': {} } }));
    assert.throws(() => validateCheckpoint({ ...record, files: { 'assets/test/lang/en_us.json': { hello: 42 } } }));
});

test('serialized progress resumes after process restart and skips already translated chunks', async () => {
    const source = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`k${i}`, `Item ${i} %s`]));
    const zip = new JSZip().file('assets/test/lang/en_us.json', JSON.stringify(source));
    let durableCopy;
    let requests = 0;
    await assert.rejects(translateModLanguages(zip, 'es', async input => {
        if (++requests === 2) throw new Error('daily quota');
        return input;
    }, {}, async () => {}, async files => { durableCopy = JSON.stringify(files); }), /daily quota/);
    const restored = JSON.parse(durableCopy);
    let resumedKeys = 0;
    const result = await translateModLanguages(zip, 'es', async input => { resumedKeys += Object.keys(input).length; return input; }, restored);
    assert.equal(resumedKeys, 26);
    assert.equal(Object.keys(JSON.parse(await result.zip.file('assets/test/lang/es_es.json').async('string'))).length, 51);
});

test('failed durable save stops further API consumption', async () => {
    const zip = new JSZip().file('assets/test/lang/en_us.json', JSON.stringify(Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`k${i}`, 'Text']))));
    let requests = 0;
    await assert.rejects(translateModLanguages(zip, 'es', async input => { requests++; return input; }, {}, async () => {}, async () => { throw new Error('disk full'); }), /disk full/);
    assert.equal(requests, 1);
});

test('OpenRouter blocks paid models before any request and sends zero-price constraints', async t => {
    let calls = 0;
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        calls++;
        const body = JSON.parse(options.body);
        assert.equal(body.model, 'openrouter/free');
        assert.deepEqual(body.provider.max_price, { prompt: 0, completion: 0 });
        return new Response(JSON.stringify({ choices: [{ message: { content: '{"hello":"Hola"}' } }] }));
    });
    await assert.rejects(translateWithOpenAICompatible('openrouter', 'fake', 'paid/model', '{"hello":"Hello"}', 'es'), /gratuitos/);
    assert.equal(calls, 0);
    assert.deepEqual(await translateWithOpenAICompatible('openrouter', 'fake', 'openrouter/free', '{"hello":"Hello"}', 'es'), { hello: 'Hola' });
    assert.equal(calls, 1);
});

test('OpenRouter discovery excludes paid endpoints and does not hide authentication failures', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ data: [
        { id: 'paid/model', pricing: { prompt: '0.1', completion: '0.2' } },
        { id: 'x:free', pricing: { prompt: '0', completion: '0' } },
        { id: 'openrouter/free', pricing: { prompt: '0', completion: '0' } },
        { id: 'bad:free', pricing: { prompt: '0', completion: '1' } }
    ] })));
    assert.deepEqual(await discoverOpenAIModels('openrouter', 'fake'), ['openrouter/free', 'x:free']);
    globalThis.fetch = async () => new Response('{"error":{"message":"Unauthorized"}}', { status: 401 });
    await assert.rejects(discoverOpenAIModels('openrouter', 'fake'), /401/);
});

test('provider failures retain HTTP status and non-JSON classifications never become translations', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response('{"error":{"message":"Provider returned error"}}', { status: 503 }));
    await assert.rejects(translateWithOpenAICompatible('openrouter', 'fake', 'openrouter/free', '{}', 'es'), /Error 503: Provider returned error/);
    globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: 'User Safety: safe' } }] }));
    await assert.rejects(translateWithOpenAICompatible('openrouter', 'fake', 'openrouter/free', '{}', 'es'), error => error instanceof SyntaxError && /Cambia de modelo/.test(error.message));
});
