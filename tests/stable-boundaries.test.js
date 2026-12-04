import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import { generateMappingJson } from '../src/core/exporters/mappingExporter.js';
import { parseLangSNBT, buildLangSNBT, processSNBT } from '../src/core/parsers/snbtUtils.js';

test('runtime preserves literal translation keys, empty values and __proto__', () => {
    const input = JSON.parse('{"translation":"Traduccion","empty":"","__proto__":"Texto"}');
    const output = generateMappingJson({ a: input }, 'es_es');
    assert.deepEqual(output.mappings, input);
    assert.equal(Object.getPrototypeOf(output.mappings), Object.prototype);
});
test('runtime rejects invalid documents, nested values and conflicting flat keys', () => {
    assert.throws(() => generateMappingJson({ a: '{bad' }, 'es'));
    assert.throws(() => generateMappingJson({ a: '' }, 'es'));
    assert.throws(() => generateMappingJson({ a: { nested: {} } }, 'es'));
    assert.throws(() => generateMappingJson({ a: { key: 'uno' }, b: { key: 'dos' } }, 'es'));
    assert.equal(generateMappingJson({ a: { key: 'uno' }, b: { key: 'uno' } }, 'es').mappings.key, 'uno');
});
test('modern SNBT round trip preserves quotes, newlines, backslashes, arrays and empty entries', () => {
    const data = { 'quest.a.title': 'Hola "mundo" %s\nLinea\\ruta', 'quest.a.desc': ['', 'Texto ] $(br)', '{@pagebreak}'], 'quest.a.empty': '', 'quest.a.list': [] };
    assert.deepEqual(parseLangSNBT(buildLangSNBT(data)), data);
});
test('SNBT rejects unsupported or duplicated entries instead of dropping them', () => {
    for (const text of ['{ quest.a: 7 }', '{ quest.a: "x"\nquest.a: "y" }', '{ quest.a: ["x", 2] }']) assert.throws(() => parseLangSNBT(text));
    assert.throws(() => processSNBT('{title: "Unclosed}', 'chapter'));
    assert.throws(() => processSNBT(String.raw`{title: "Unknown \q escape"}`, 'chapter'));
});
test('Java extraction and injection propagate ASM failures instead of empty/original fallback', async () => {
    const file = await readFile(new URL('../src/core/processors/javaInjector.js', import.meta.url), 'utf8');
    const code = file.replace(/import \{ extractStringsWithASM, injectStringsWithASM \} from [^;]+;/, 'const extractStringsWithASM = async () => { throw new Error("ASM simulated failure"); }; const injectStringsWithASM = extractStringsWithASM;');
    const quiet = code.replace(/console\.(warn|error)\([^;]+;/g, '');
    const module = await import('data:text/javascript;base64,' + Buffer.from(quiet).toString('base64'));
    await assert.rejects(module.extractJavaStrings(new Uint8Array([0xca, 0xfe, 0xba, 0xbe]), 'Fixture.class'), /ASM simulated failure/);
    await assert.rejects(module.injectJavaTranslations(new Uint8Array([0xca, 0xfe, 0xba, 0xbe]), {Hello:'Hola'}, 'Fixture.class'), /ASM simulated failure/);
});
