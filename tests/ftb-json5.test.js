import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { inspectFTBJSON5, parseFTBJSON5, applyFTBJSON5Translations } from '../src/core/parsers/ftbJSON5.js';
import { isFTBSourceLanguage, translatedFTBLanguagePath, buildFTBLanguageFiles } from '../src/core/exporters/ftbLanguage.js';
import { processLangFolder, processModpack } from '../src/core/processors/modpackProcessor.js';
import { inspectModpackContent } from '../src/core/diagnostics/modpack.js';

const source = `{
    // Keep this comment and the technical key.
    'quest.1234567890ABCDEF.title': 'Hello "world"',
    "quest.1234567890ABCDEF.quest_desc": [
        'Hello %s', /* do not change */ '',
        'Hello \\u0061 \\n next',
    ],
    bare /* key comment */: 'Hello',
    empty: [],
}`;
const path = 'overrides/config/ftbquests/quests/lang/en_us/chapters/start.json5';
const translated = value => typeof value === 'string' ? value.replaceAll('Hello', 'Hola') : Array.isArray(value) ? value.map(translated) : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, translated(item)]));
const descriptor = (relativePath, content) => ({ name: relativePath.split('/').pop(), relativePath, file: { text: async () => content } });

test('FTB JSON5 decodes strings, comments, arrays and continuation lines without changing the original on identity export', () => {
    const values = parseFTBJSON5(source);
    assert.equal(values['quest.1234567890ABCDEF.title'], 'Hello "world"');
    assert.equal(values['quest.1234567890ABCDEF.quest_desc'][1], '');
    assert.equal(applyFTBJSON5Translations(source, values), source);
    assert.equal(parseFTBJSON5("{single:'One\\\ncontinued', hex:'\\x41', unicode:'\\u00F1'}").single, 'Onecontinued');
});

test('FTB JSON5 replaces only value ranges, preserving comments, keys and array structure', () => {
    const result = applyFTBJSON5Translations(source, translated(parseFTBJSON5(source)));
    assert.deepEqual(parseFTBJSON5(result), translated(parseFTBJSON5(source)));
    const mask = text => {
        let value = text;
        for (const token of inspectFTBJSON5(text).tokens.reverse()) value = value.slice(0, token.start) + 'VALUE' + value.slice(token.end);
        return value;
    };
    assert.equal(mask(result), mask(source));
});

test('FTB JSON5 rejects decoded duplicate keys, unsupported values and damaged syntax', () => {
    for (const value of ["{'a':'First',a:'Second'}", '{"a":"First","\\u0061":"Second"}', '{a:1}', '{a:true}', '{a:null}', '{a:{title:"Bad"}}', '{a:["Text",1]}', '{a:"Text" b:"Other"}', '{a:"Unclosed}', '{a:0,a:"Text 0"}', '{a:{hidden:"Value"},a:"Text"}']) assert.throws(() => parseFTBJSON5(value));
});

test('FTB JSON5 rejects missing keys, changed list shapes, empty-line changes and damaged variables', () => {
    const base = { title: 'Hello %s', desc: ['Hello {0}', ''], empty: '' };
    const input = JSON.stringify(base);
    for (const value of [{ title: 'Hola %s' }, { ...base, title: 'Hola' }, { ...base, desc: ['Hola {0}'] }, { ...base, desc: ['Hola {0}', 'Invented'] }, { ...base, title: '' }, { ...base, empty: 'Invented' }]) assert.throws(() => applyFTBJSON5Translations(input, value));
    assert.deepEqual(parseFTBJSON5(applyFTBJSON5Translations(input, { empty: '', desc: ['Hola {0}', ''], title: 'Hola %s' })), { title: 'Hola %s', desc: ['Hola {0}', ''], empty: '' });
});

test('FTB JSON5 handles __proto__ as text data without prototype mutation', () => {
    const input = '{"__proto__":"Hello", "constructor":"Hello"}';
    const values = parseFTBJSON5(input);
    assert.equal(Object.hasOwn(values, '__proto__'), true);
    const result = parseFTBJSON5(applyFTBJSON5Translations(input, translated(values)));
    assert.equal(result.__proto__, 'Hola');
    assert.equal(Object.prototype.polluted, undefined);
});

test('FTB JSON5 escapes Unicode line separators in translated strings', () => {
    const value = 'Hola\u2028segunda línea\u2029final';
    const output = applyFTBJSON5Translations('{a:"Hello"}', { a: value });
    assert.equal(output.includes('\u2028'), false);
    assert.equal(output.includes('\\u2028'), true);
    assert.equal(parseFTBJSON5(output).a, value);
});

test('FTB JSON5 preserves split language paths and exports no quest or objective data', async () => {
    assert.ok(isFTBSourceLanguage(path));
    assert.equal(translatedFTBLanguagePath(path, 'es_es'), 'config/ftbquests/quests/lang/es_es/chapters/start.json5');
    assert.throws(() => translatedFTBLanguagePath(path.replace('/chapters/', '/../'), 'es_es'));
    const result = await processLangFolder([descriptor(path, source)]);
    const output = buildFTBLanguageFiles(translated(result.langJson), result.langFileMap, 'es_es');
    assert.deepEqual(Object.keys(output), ['config/ftbquests/quests/lang/es_es/chapters/start.json5']);
    assert.deepEqual(parseFTBJSON5(Object.values(output)[0]), translated(parseFTBJSON5(source)));
    const chapter = '{id:"1234567890ABCDEF",quests:[{id:"ABCDEF0123456789",tasks:[{id:"AABBCCDDEEFF0011",type:"item",item:{id:"minecraft:stone",count:1},count:8}],rewards:[]}]}';
    const archive = new JSZip().file(path, source).file('overrides/config/ftbquests/quests/chapters/start.json5', chapter);
    const packed = await processModpack(await archive.generateAsync({ type: 'uint8array' }));
    assert.deepEqual(packed.langJson, result.langJson);
    assert.equal(Object.values(packed.overridesZip.files).filter(row => !row.dir).length, 0);
    assert.equal(await archive.file('overrides/config/ftbquests/quests/chapters/start.json5').async('string'), chapter);
});

test('FTB sources reject mixed formats and conflicting translations instead of choosing silently', async () => {
    await assert.rejects(processLangFolder([descriptor(path, source), descriptor('config/ftbquests/quests/lang/en_us.snbt', '{a:"Text"}')]), /SNBT y JSON5/);
    await assert.rejects(processLangFolder([descriptor(path, '{a:"First"}'), descriptor(path.replace('start', 'other'), '{a:"Other"}')]), /colisi[oó]n/);
});

test('FTB JSON5 rejects target paths that collide on Windows and translations without a source', () => {
    const entry = { keys: ['a'], source: '{a:"Hello"}', format: 'json5' };
    assert.throws(() => buildFTBLanguageFiles({ a: 'Hola' }, { [path]: entry, [path.replace('start.json5', 'START.json5')]: entry }, 'es_es'), /misma ruta/);
    assert.throws(() => buildFTBLanguageFiles({ a: 'Hola', extra: 'Extra' }, { [path]: entry }, 'es_es'), /sin archivo/);
});

test('diagnosis separates translatable JSON5 tables from technical chapter data and missing language selection', async () => {
    const chapter = 'config/ftbquests/quests/chapters/start.json5';
    const input = await new JSZip().file(chapter, '{quests:[{tasks:[{item:{id:"ftbquests:missing_item"}}]}]}').file(path, source).generateAsync({ type: 'uint8array' });
    const report = await inspectModpackContent([{ name: 'pack.zip', arrayBuffer: async () => input }]);
    assert.equal(report.summary.technical, 1);
    assert.equal(report.summary.supported, 1);
    assert.ok(report.references.some(row => row.status === 'missing-placeholder'));
    const onlyData = await new JSZip().file(chapter, '{}').generateAsync({ type: 'uint8array' });
    const limited = await inspectModpackContent([{ name: 'only.zip', arrayBuffer: async () => onlyData }]);
    assert.ok(limited.issues.some(row => row.path === 'ftbquests/lang/en_us'));
});
