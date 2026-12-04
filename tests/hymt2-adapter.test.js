import test from 'node:test';
import assert from 'node:assert/strict';
import { createHyMT2Translator, protectHyMT2Literals } from '../src/core/translators/hymt2Experimental.js';

const glossary = { locale: 'es_ES', terms: [{ en: 'Brewing', es: 'elaboración de pociones' }] };
const reply = (content, options = {}) => async (_url, request) => {
    const body = JSON.parse(request.body);
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content }, finish_reason: options.finish || 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 2 } }), body };
};

test('Hy conserves the original when implicit formatting arguments change order', async () => {
    const source = 'Value %s costs %d';
    const result = await createHyMT2Translator({ url: 'http://local', glossary, fetchImpl: reply('Valor [[J4_1]] cuesta [[J4_0]]') }).translate(source);
    assert.equal(result.text, source);
    assert.equal(result.route, 'fallback');
    assert.equal(result.incidents[0].code, 'literal_token_contract');
});

test('exact glossary term routes directly without model call', async () => {
    let calls = 0;
    const translator = createHyMT2Translator({ glossary, fetchImpl: async () => { calls++; } });
    const result = await translator.translate('Brewing');
    assert.equal(result.text, 'Elaboración de pociones');
    assert.equal(result.route, 'exact_glossary');
    assert.equal(calls, 0);
});

test('glossary is required and empty glossary is rejected', () => {
    assert.throws(() => createHyMT2Translator(), /glossary\.terms/);
    assert.throws(() => createHyMT2Translator({ glossary: { terms: [] } }), /glossary\.terms/);
});

test('accepts either root URL or /v1 URL without duplicating the path', async () => {
    for (const [url, expected] of [['http://local', 'http://local/v1/chat/completions'], ['http://local/v1/', 'http://local/v1/chat/completions']]) {
        let requested;
        const fetchImpl = async endpoint => {
            requested = endpoint;
            return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'Texto' }, finish_reason: 'stop' }] }) };
        };
        await createHyMT2Translator({ url, glossary, fetchImpl }).translate('Some text');
        assert.equal(requested, expected);
    }
});

test('preserves placeholders and formatting literals and exact paragraph separators', async () => {
    const dynamicFetch = async (_url, request) => {
        const body = JSON.parse(request.body), prompt = body.messages[0].content;
        const markers = [...prompt.matchAll(/\[\[J4_\d+\]\]/g)].map(m => m[0]);
        assert.equal(body.seed, 42); assert.equal(body.temperature, 0.7); assert.equal(body.top_p, 0.6);
        const content = markers.length ? `Pulsa ${markers[0]} para abrir ${markers[1]}` : 'Siguiente';
        return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 2 } }) };
    };
    const result = await createHyMT2Translator({ url: 'http://local', glossary, fetchImpl: dynamicFetch }).translate('Press %s to open $(menu)\n\nNext');
    assert.equal(result.text, 'Pulsa %s para abrir $(menu)\n\nSiguiente');
    assert.equal(result.raw.length, 2);
    assert.deepEqual(result.incidents, []);
});

test('preserves backslash delimiters and leading/trailing whitespace around exact terms', async () => {
    const result = await createHyMT2Translator({ glossary, fetchImpl: async () => { throw new Error('must not fetch'); } }).translate('  Brewing  \\ Brewing ');
    assert.equal(result.text, '  Elaboración de pociones  \\ Elaboración de pociones ');
});

test('protects key chords and pure numbers as exact literals', async () => {
    const fetchImpl = async (_url, request) => {
        const prompt = JSON.parse(request.body).messages[0].content;
        const markers = [...prompt.matchAll(/\[\[J4_\d+\]\]/g)].map(m => m[0]);
        assert.equal(markers.length, 2);
        return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: `Pulsa ${markers[0]} for ${markers[1]}` }, finish_reason: 'stop' }] }) };
    };
    const result = await createHyMT2Translator({ url: 'http://local', glossary, fetchImpl }).translate('Press CTRL+SHIFT for 42');
    assert.equal(result.text, 'Pulsa CTRL+SHIFT for 42');
});

test('source text mentioning an instruction phrase does not trigger contamination fallback', async () => {
    const result = await createHyMT2Translator({ url: 'http://local', glossary, fetchImpl: reply('Traduce lo siguiente: «Translate the following»') }).translate('Translate the following phrase');
    assert.equal(result.text, 'Traduce lo siguiente: «Translate the following»');
    assert.deepEqual(result.incidents, []);
});

test('marker damage falls back to the entire original paragraph', async () => {
    const result = await createHyMT2Translator({ url: 'http://local', glossary, fetchImpl: reply('Pulsa sin marcador') }).translate('Press %s now');
    assert.equal(result.text, 'Press %s now');
    assert.equal(result.route, 'fallback');
    assert.equal(result.incidents[0].code, 'missing_or_duplicate_marker');
});

test('length finish reason is rejected as truncation', async () => {
    const result = await createHyMT2Translator({ url: 'http://local', glossary, fetchImpl: reply('Texto', { finish: 'length' }) }).translate('Some text');
    assert.equal(result.text, 'Some text');
    assert.equal(result.incidents[0].code, 'truncated');
});

test('cancellation throws AbortError', async () => {
    const controller = new AbortController();
    const fetchImpl = async (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    const promise = createHyMT2Translator({ url: 'http://local', glossary, fetchImpl }).translate('Text', { signal: controller.signal });
    controller.abort();
    await assert.rejects(promise, { name: 'AbortError' });
});

test('already cancelled signal throws before translation work', async () => {
    const controller = new AbortController();
    controller.abort();
    const translator = createHyMT2Translator({ glossary, fetchImpl: async () => { throw new Error('must not fetch'); } });
    await assert.rejects(translator.translate('Brewing', { signal: controller.signal }), { name: 'AbortError' });
});

test('timeout includes a stalled response body and preserves source', async () => {
    const fetchImpl = async () => ({ ok: true, json: () => new Promise(() => {}) });
    const result = await createHyMT2Translator({ url: 'http://local', glossary, timeoutMs: 10, fetchImpl }).translate('Text');
    assert.equal(result.text, 'Text');
    assert.equal(result.incidents[0].code, 'timeout');
});

test('a later paragraph failure returns full original and accumulated usage', async () => {
    let calls = 0;
    const fetchImpl = async (_url, request) => {
        calls++;
        const body = JSON.parse(request.body), marker = body.messages[0].content.match(/\[\[J4_\d+\]\]/)?.[0];
        return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: calls === 1 ? `Pulsa ${marker}` : 'dañado' }, finish_reason: 'stop' }], usage: { prompt_tokens: 4, completion_tokens: 2 } }) };
    };
    const result = await createHyMT2Translator({ url: 'http://local', glossary, fetchImpl }).translate('Press %s\nNext %d');
    assert.equal(result.text, 'Press %s\nNext %d');
    assert.equal(result.usage.prompt_tokens, 8);
    assert.equal(result.incidents[0].code, 'missing_or_duplicate_marker');
});
test('protects literal markers, named variables and Windows paths before segmentation', async () => {
    const source = 'Read C:\\Mods\\Data\\config.toml and {player} [[VAR_0]]';
    const fetchImpl = async (_url, request) => {
        const prompt = JSON.parse(request.body).messages[0].content;
        const masked = prompt.split('\n').at(-1);
        return { ok: true, json: async () => ({ choices: [{ message: { content: masked.replace('Read', 'Lee').replace('and', 'y') }, finish_reason: 'stop' }] }) };
    };
    const result = await createHyMT2Translator({ url: 'http://local', glossary, fetchImpl }).translate(source);
    assert.equal(result.text, 'Lee C:\\Mods\\Data\\config.toml y {player} [[VAR_0]]');
    assert.equal(result.incidents.length, 0);
});
test('protects single-colon Minecraft namespaces and code identifiers', () => {
    const protectedText = protectHyMT2Literals('Use minecraft:oak_log and demo:item and EmiStack.EMPTY', [], glossary);
    for (const literal of ['minecraft:oak_log', 'demo:item', 'EmiStack.EMPTY']) assert.ok(Object.values(protectedText.map).includes(literal));
});
test('rejects introduced formatting tokens and separators rather than exporting an invalid LANG value', async () => {
    for (const candidate of ['Hola %s', 'Hola §a', 'Hola\nOtra línea', 'Hola\\Otra línea']) {
        const result = await createHyMT2Translator({ url: 'http://local', glossary, fetchImpl: reply(candidate) }).translate('Hello');
        assert.equal(result.text, 'Hello'); assert.equal(result.route, 'fallback');
    }
});
