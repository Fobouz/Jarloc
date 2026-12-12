import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareTranslation, finalizeTranslation, validateTranslationShape, translateChunks, createOperationGate } from '../src/core/translation/integrity.js';
import { parseLang, stringifyLang } from '../src/core/parsers/langParser.js';
import { extractPatchouliStrings, applyPatchouliTranslations } from '../src/core/processors/patchouliProcessor.js';
import { translateWithGemini } from '../src/core/translators/gemini.js';
import { translateWithOpenAICompatible } from '../src/core/translators/openaiCompatible.js';
import { translateWithLocalLLM } from '../src/core/translators/localLLM.js';
import { splitJson, mergeJson } from '../src/utils/helpers.js';
import { parseToml, stringifyToml } from '../src/core/parsers/tomlParser.js';
import { parseYaml, stringifyYaml } from '../src/core/parsers/yamlParser.js';
import { extractTranslatableStrings, applyTranslationsToConfig } from '../src/core/processors/configProcessor.js';
import JSZip from 'jszip';

test('JSON, LANG and Patchouli preserve macros, format codes and literal legacy markers', () => {
    const value = 'Hi $(k:jump) %s %1$s {0} §a [[VAR_0]] $(br)';
    const inputs = [
        JSON.parse('{"translation":"' + value + '","__proto__":"plain"}'),
        parseLang(`translation=${value}\nother=Value`),
        extractPatchouliStrings({ pages: [{ text: value }], name: 'Book' })
    ];
    for (const source of inputs) {
        const { protectedSource, maps } = prepareTranslation(source);
        const translated = Object.fromEntries(Object.entries(protectedSource).map(([key, text]) => [key, `${text} translated`]));
        const result = finalizeTranslation(protectedSource, translated, maps);
        for (const [key, text] of Object.entries(source)) assert.equal(result[key], `${text} translated`);
        assert.equal(Object.getPrototypeOf(result), Object.prototype);
    }
    const lang = parseLang(`translation=${value}\nother=Value`);
    assert.deepEqual(parseLang(stringifyLang(lang)), lang);
    const book = { pages: [{ text: value }], name: 'Book', secret: 7 };
    const extracted = extractPatchouliStrings(book);
    assert.deepEqual(applyPatchouliTranslations(book, extracted), book);
});

test('rejects missing, extra, changed nesting and wrong value types', () => {
    const source = { a: 'A', nested: { b: 'B' }, list: ['C', 4] };
    for (const invalid of [
        { a: 'A', nested: { b: 'B' } },
        { ...source, extra: 'X' },
        { ...source, nested: 'B' },
        { ...source, a: 3 },
        { ...source, list: ['C', 5] }
    ]) assert.throws(() => validateTranslationShape(source, invalid));
});

test('rejects empty or whitespace-only translations for non-empty source strings while keeping empty ones allowed', () => {
    assert.throws(() => validateTranslationShape({ menu: 'Play' }, { menu: '' }), /Traducción vacía/);
    assert.throws(() => validateTranslationShape({ menu: 'Play' }, { menu: '   ' }), /Traducción vacía/);
    assert.doesNotThrow(() => validateTranslationShape({ empty: '' }, { empty: '' }));
    assert.doesNotThrow(() => validateTranslationShape({ blank: '   ' }, { blank: '' }));
});

test('rejects duplicated, missing and moved tokens per string', () => {
    const source = { a: '%s', b: '{0}' };
    const { protectedSource, maps } = prepareTranslation(source);
    assert.throws(() => finalizeTranslation(protectedSource, { ...protectedSource, a: protectedSource.a + protectedSource.a }, maps));
    assert.throws(() => finalizeTranslation(protectedSource, { ...protectedSource, a: 'missing' }, maps));
    assert.throws(() => finalizeTranslation(protectedSource, { a: protectedSource.b, b: protectedSource.a }, maps));
});

test('distinct nested paths cannot share a protection map', () => {
    const source = { 'a.b': '%s', a: { b: '{0}' } };
    const { protectedSource, maps } = prepareTranslation(source);
    assert.deepEqual(finalizeTranslation(protectedSource, protectedSource, maps), source);
});

test('protects all Patchouli macros including empty macro, and restores literal dollar sequences', () => {
    const source = { text: 'Start $(br) $() <tag$&> %s' };
    const { protectedSource, maps } = prepareTranslation(source);
    assert.equal(protectedSource.text.includes('$('), false);
    assert.equal(protectedSource.text.includes('<tag$&>'), false);
    assert.equal(finalizeTranslation(protectedSource, protectedSource, maps).text, source.text);
});

test('rejects foreign token inserted while own token remains present', () => {
    const source = { a: '%s', b: '{0}' };
    const { protectedSource, maps } = prepareTranslation(source);
    const invalid = { ...protectedSource, a: `${protectedSource.a} ${protectedSource.b}` };
    assert.throws(() => finalizeTranslation(protectedSource, invalid, maps), /inesperado/);
});

test('finalizeTranslation rejects altered line breaks across flat, nested objects and arrays', () => {
    const flat = { tip: 'Line 1\nLine 2' };
    const flatPrep = prepareTranslation(flat);
    assert.throws(() => finalizeTranslation(flatPrep.protectedSource, { tip: 'Line 1 Line 2' }, flatPrep.maps), /Saltos de línea/);

    const nested = { book: { desc: ['First\nSecond'] } };
    const nestedPrep = prepareTranslation(nested);
    assert.throws(() => finalizeTranslation(nestedPrep.protectedSource, { book: { desc: ['First Second'] } }, nestedPrep.maps), /Saltos de línea/);
    assert.deepEqual(finalizeTranslation(nestedPrep.protectedSource, { book: { desc: ['Primero\nSegundo'] } }, nestedPrep.maps), { book: { desc: ['Primero\nSegundo'] } });
});

test('chunk split and merge retain __proto__ as a data key', () => {
    const source = JSON.parse('{"__proto__":"plain","other":"value"}');
    const { chunks, type } = splitJson(source, 1);
    assert.equal(Object.hasOwn(chunks[0], '__proto__'), true);
    assert.deepEqual(mergeJson(chunks, type), source);
});

test('TOML and YAML config round trips preserve untranslatable fields in a ZIP', async () => {
    const cases = [
        ['config/client.toml', 'title = "Hello world"\ncount = 3\n', parseToml, stringifyToml],
        ['config/client.yaml', 'title: Hello world\ncount: 3\n', parseYaml, stringifyYaml]
    ];
    const archive = new JSZip();
    for (const [path, text, parse, stringify] of cases) {
        const source = parse(text);
        const extracted = extractTranslatableStrings(source);
        const { protectedSource, maps } = prepareTranslation(extracted);
        const translated = { ...protectedSource, title: `Translated ${protectedSource.title}` };
        const result = finalizeTranslation(protectedSource, translated, maps);
        archive.file(path, stringify(applyTranslationsToConfig(source, result)));
    }
    const zip = await JSZip.loadAsync(await archive.generateAsync({ type: 'nodebuffer' }));
    for (const [path, , parse] of cases) {
        const result = parse(await zip.file(path).async('string'));
        assert.equal(result.title, 'Translated Hello world');
        assert.equal(result.count, 3);
    }
});

test('cancellation after one valid chunk rejects the whole result', async () => {
    let state = 'running';
    let calls = 0;
    await assert.rejects(translateChunks({
        chunks: [{ a: 'A' }, { b: 'B' }], splitType: 'dict', status: () => state,
        translate: async chunk => { calls++; state = 'stopped'; return chunk; }
    }), /detenida/);
    assert.equal(calls, 1);
});

test('a delayed old response cannot finish or reset newer translation state', async () => {
    const gate = createOperationGate();
    let releaseOld;
    let state = 'translating';
    const oldActive = gate.start();
    const old = (async () => {
        try {
            await translateChunks({
                chunks: [{ a: 'old' }],
                status: () => oldActive() ? 'running' : 'stopped',
                translate: () => new Promise(resolve => { releaseOld = resolve; })
            });
        } finally {
            if (oldActive()) state = 'idle';
        }
    })();
    const newActive = gate.start();
    state = 'translating';
    releaseOld({ a: 'old result' });
    await assert.rejects(old, /detenida/);
    assert.equal(newActive(), true);
    assert.equal(state, 'translating');
});

test('providers reject truncated JSON instead of repairing it', async () => {
    const originalFetch = globalThis.fetch;
    try {
        globalThis.fetch = async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"a":"ok"' }] } }] }) });
        await assert.rejects(translateWithGemini('key', 'model', '{}', 'es'), SyntaxError);
        globalThis.fetch = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '{"a":"ok"' } }] }) });
        await assert.rejects(translateWithOpenAICompatible('groq', 'key', 'model', '{}', 'es'), SyntaxError);
        await assert.rejects(translateWithLocalLLM('http://localhost', 'model', '{}', 'es'), SyntaxError);
    } finally { globalThis.fetch = originalFetch; }
});
