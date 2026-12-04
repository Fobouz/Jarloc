import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { translateModLanguages } from '../src/core/processors/modpackLanguages.js';
import { translateHyMT2Document } from '../src/core/translators/hymt2Document.js';

const sourcePath = 'assets/test/lang/en_us.json';
const options = { unitCheckpoints: true, continueOnTranslationError: true };
const hyOptions = { url: 'http://127.0.0.1:18791/v1', model: 'hy-mt2-1.8b-q8', lang: 'es_es' };
const resource = source => new JSZip().file(sourcePath, JSON.stringify(source));
const read = async result => JSON.parse(await result.zip.file('assets/test/lang/es_es.json').async('string'));
const translator = fetchImpl => async (request, _path, accept) => (await translateHyMT2Document(JSON.stringify(request), { ...hyOptions, fetchImpl, onValidated: ([key], value) => accept(key, value) })).document;
const answer = content => ({ ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content } }] }) });

test('Hy saves each accepted unit before interruption and resume requests only missing keys', async () => {
    const checkpoint = {}, saved = [];
    let calls = 0;
    const zip = resource({ first: 'Hello', second: 'Other', empty: '' });
    const translate = translator(async () => { calls++; return answer('Hola'); });
    await assert.rejects(translateModLanguages(zip, 'es_es', translate, checkpoint, undefined, async files => {
        saved.push(structuredClone(files));
        throw new Error('Storage unavailable');
    }, options), /Storage unavailable/);
    assert.equal(calls, 1);
    assert.deepEqual(saved[0][sourcePath], { first: 'Hola' });
    // Simulate a successful persisted snapshot recovered by a new run.
    const recovered = saved[0];
    const resumed = await translateModLanguages(zip, 'es_es', translate, recovered, undefined, undefined, options);
    assert.equal(calls, 2);
    assert.equal(resumed.reused, 1);
    assert.deepEqual(await read(resumed), { first: 'Hola', second: 'Hola', empty: '' });
});

test('bad generations remain original, are not cached and retry alone after valid work is saved', async () => {
    const checkpoint = {}, requested = [];
    const zip = resource({ good: 'Hello', broken: 'Value %s' });
    let repair = false;
    const translate = translator(async (_url, request) => {
        const source = JSON.parse(request.body).messages[0].content.split('\n').at(-1);
        requested.push(source);
        return answer(source.startsWith('Hello') ? 'Hola' : repair ? source.replace('Value', 'Valor') : 'Dañado');
    });
    const first = await translateModLanguages(zip, 'es_es', translate, checkpoint, undefined, undefined, options);
    assert.deepEqual(await read(first), { good: 'Hola', broken: 'Value %s' });
    assert.equal(first.pending.length, 1);
    assert.equal(Object.hasOwn(checkpoint[sourcePath], 'broken'), false);
    repair = true;
    const resumed = await translateModLanguages(zip, 'es_es', translate, checkpoint, undefined, undefined, options);
    assert.equal(requested.length, 4);
    assert.equal(resumed.pending.length, 0);
    assert.deepEqual(await read(resumed), { good: 'Hola', broken: 'Valor %s' });
});

test('a lost server preserves accepted units and stops requests for the rest of that resource', async () => {
    const source = Object.fromEntries(Array.from({ length: 61 }, (_, n) => ['k' + n, n === 0 ? 'Hello' : 'Text ' + n]));
    const checkpoint = {};
    let calls = 0;
    const translate = translator(async () => ++calls === 1 ? answer('Texto') : { ok: false, status: 503, json: async () => ({}) });
    const result = await translateModLanguages(resource(source), 'es_es', translate, checkpoint, undefined, undefined, options);
    assert.equal(calls, 2);
    assert.equal(result.pending.length, 60);
    assert.deepEqual({ ...checkpoint[sourcePath] }, { k0: 'Texto' });
    assert.deepEqual(await read(result), { ...source, k0: 'Texto' });
});

test('cancel after an accepted unit exports nothing and retains only already validated progress', async () => {
    const checkpoint = {};
    let active = true, calls = 0;
    await assert.rejects(translateModLanguages(resource({ a: 'Hello', b: 'Other' }), 'es_es', translator(async () => { calls++; return answer('Hola'); }), checkpoint, undefined, async () => { active = false; }, {
        ...options, assertActive: () => { if (!active) throw new Error('cancelled'); }
    }), /cancelled/);
    assert.equal(calls, 1);
    assert.deepEqual({ ...checkpoint[sourcePath] }, { a: 'Hola' });
});
