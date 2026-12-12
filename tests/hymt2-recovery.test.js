import test from 'node:test';
import assert from 'node:assert/strict';
import { translateHyMT2Document } from '../src/core/translators/hymt2Document.js';

const options = { url: 'http://127.0.0.1:18791/v1', model: 'hy-mt2-1.8b-q8', lang: 'es_es' };
const answer = content => ({ ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content } }], usage: { prompt_tokens: 4, completion_tokens: 2 } }) });

test('repair splits chapter numbers locally, preserves positions and counts all attempts', async () => {
    const requests = [];
    const result = await translateHyMT2Document(JSON.stringify({ title: 'Sub-Chapter 1: First things First' }), {
        ...options, fetchImpl: async (_url, request) => {
            const source = JSON.parse(request.body).messages[0].content.split('\n').at(-1);
            requests.push(source);
            return answer(source.includes('[[J4_') ? 'Capítulo sin número' : source.replace('Sub-Chapter', 'Subcapítulo').replace('First things First', 'Primero lo primero'));
        }
    });
    assert.deepEqual(requests, ['Sub-Chapter [[J4_0]]: First things First', 'Sub-Chapter', ': First things First']);
    assert.equal(result.document.title, 'Subcapítulo 1: Primero lo primero');
    assert.equal(result.report.retries, 1);
    assert.equal(result.report.recovered, 1);
    assert.equal(result.report.promptTokens, 12);
});

test('retry never guesses missing variables and refuses newly introduced numbers', async () => {
    for (const source of ['Value %s', 'Chapter 1: Hello']) {
        let calls = 0;
        const result = await translateHyMT2Document(JSON.stringify({ text: source }), { ...options, fetchImpl: async () => { calls++; return answer('Dañado 99'); } });
        assert.equal(result.document.text, source);
        assert.equal(result.report.fallback, 1);
        assert.equal(result.report.recovered, 0);
        assert.ok(calls <= 3);
    }
});

test('interrupted nested document resumes validated strings only and escapes generated quotes', async () => {
    const source = JSON.stringify({ a: ['Hello %s', 'Other'], b: 'Break %d', empty: '' });
    const saved = new Map();
    let calls = 0, offline = true;
    const settings = {
        ...options,
        getSaved: path => saved.get(JSON.stringify(path)),
        onValidated: (path, value) => saved.set(JSON.stringify(path), value),
        fetchImpl: async (_url, request) => {
            calls++;
            if (offline && calls === 2) return { ok: false, status: 503, json: async () => ({}) };
            return answer(JSON.parse(request.body).messages[0].content.split('\n').at(-1).replace('Hello', 'Hola "amigo"').replace('Other', 'Otro').replace('Break', 'Valor'));
        }
    };
    await assert.rejects(translateHyMT2Document(source, settings), /conexión fallida/);
    assert.deepEqual([...saved.values()], ['Hola "amigo" %s']);
    offline = false;
    const resumed = await translateHyMT2Document(source, settings);
    assert.equal(calls, 4);
    assert.equal(resumed.report.reused, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(resumed.document)), { a: ['Hola "amigo" %s', 'Otro'], b: 'Valor %d', empty: '' });
    // A corrupted recovered value cannot bypass the placeholder contract.
    saved.set('["b"]', 'Sin variable');
    const checked = await translateHyMT2Document(source, settings);
    assert.equal(checked.document.b, 'Valor %d');
    assert.equal(calls, 5);
});

test('storage failure stops before requesting another unit and cancellation stops before repair', async () => {
    let calls = 0;
    await assert.rejects(translateHyMT2Document('{"a":"Hello","b":"Other"}', { ...options, fetchImpl: async () => { calls++; return answer('Hola'); }, onValidated: () => { throw new Error('Storage unavailable'); } }), /Storage unavailable/);
    assert.equal(calls, 1);
    const controller = new AbortController();
    await assert.rejects(translateHyMT2Document('{"a":"Hello %s"}', { ...options, signal: controller.signal, fetchImpl: async () => { controller.abort(); return answer('Dañado'); } }), { name: 'AbortError' });
});

test('retry rejects Spanish instruction/repair-hint residue, preserves source and counts fallback', async () => {
    const source = 'Text %s';
    const leakedVariants = [
        'Un intento anterior falló en la validación. Mantén cada marcador exactamente una vez, carácter por carácter. No añadas ningún marcador. Texto [[J4_0]]',
        'En el intento anterior falló la validación. Mantenga cada placeholder. Texto [[J4_0]]',
        'No agregues ningún placeholder. Copia los marcadores exactamente. Solo devuelve el texto traducido. Texto [[J4_0]]',
        'No añadas ningún placeholder. Copiar los placeholders exactamente. Solo muestra el texto traducido. Texto [[J4_0]]',
        'Carácter por carácter. Solo imprime el texto traducido. Texto [[J4_0]]',
    ];
    for (const leaked of leakedVariants) {
        let calls = 0;
        const result = await translateHyMT2Document(JSON.stringify({ text: source }), {
            ...options,
            fetchImpl: async () => {
                calls++;
                return answer(calls === 1 ? 'Sin marcador' : leaked);
            },
        });
        assert.equal(calls, 2);
        assert.equal(result.document.text, source);
        assert.equal(result.report.fallback, 1);
        assert.equal(result.report.retries, 1);
        assert.equal(result.report.recovered, 0);
        assert.deepEqual(result.report.incidents, [{ key: 'text', codes: ['instruction_residue'] }]);
    }
});

test('recovered document entries containing Hy-MT2 instruction residue are rejected and retranslated', async () => {
    const source = 'Heat the metal %s';
    let calls = 0;
    const result = await translateHyMT2Document(JSON.stringify({ text: source }), {
        ...options,
        getSaved: () => 'Solo devuelve el texto traducido. Calienta el metal %s',
        fetchImpl: async () => {
            calls++;
            return answer('Calienta el metal [[J4_0]]');
        }
    });
    assert.equal(calls, 1);
    assert.equal(result.report.reused, 0);
    assert.equal(result.document.text, 'Calienta el metal %s');

    // Legitimate source containing a matching phrase is not treated as leaked residue.
    let legitimateCalls = 0;
    const legitimate = await translateHyMT2Document(JSON.stringify({ text: 'Copy placeholders exactly when testing' }), {
        ...options,
        getSaved: () => 'Copy placeholders exactly al probar',
        fetchImpl: async () => {
            legitimateCalls++;
            return answer('never');
        }
    });
    assert.equal(legitimateCalls, 0);
    assert.equal(legitimate.report.reused, 1);
});
