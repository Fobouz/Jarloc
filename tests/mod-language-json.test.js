import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectLanguageJSON, parseModLanguageJSON, partitionLanguageDocument, KNOWN_LANGUAGE_REPAIRS } from '../src/core/parsers/modLanguageJSON.js';
import knownMetadata from '../src/core/parsers/knownLanguageMetadata.json' with { type: 'json' };

test('inspection preserves duplicate definitions and detects escaped-equivalent keys', () => {
    const inspection = inspectLanguageJSON('{"a":"first","\\u0061":"second","__proto__":"safe","empty":""}');
    assert.equal(inspection.uniqueKeys, 3);
    assert.deepEqual(inspection.duplicates, [{ key: 'a', values: ['first', 'second'] }]);
    assert.equal(inspection.entries.length, 4);
});

test('all raw values must be strings, including an invalid value hidden by a later duplicate', () => {
    for (const text of ['{"a":2,"a":"last"}', '{"a":{}}', '{"a":[]}', '[]', 'null', '{']) assert.throws(() => inspectLanguageJSON(text));
});

test('unrecognized duplicates remain rejected, including identical duplicate values', async () => {
    for (const text of ['{"a":"one","a":"two"}', '{"a":"one","a":"one"}']) await assert.rejects(parseModLanguageJSON(text, 'assets/test/lang/en_us.json'), /duplicadas/);
    const text = JSON.stringify(Object.fromEntries([['__proto__', 'safe'], ['empty', '']]));
    assert.deepEqual(await parseModLanguageJSON(text, 'assets/test/lang/en_us.json'), JSON.parse(text));
});

test('the verified-hash resolution requires the exact path and ordered definitions', async t => {
    const rule = KNOWN_LANGUAGE_REPAIRS[0];
    t.mock.method(crypto.subtle, 'digest', async () => Uint8Array.from(rule.sha256.match(/../g), byte => parseInt(byte, 16)).buffer);
    const text = '{' + rule.values.map(value => JSON.stringify(rule.key) + ':' + JSON.stringify(value)).join(',') + '}';
    const repairs = [];
    const value = await parseModLanguageJSON(text, rule.path, repair => repairs.push(repair));
    assert.equal(value[rule.key], rule.values[rule.selected]);
    assert.equal(repairs.length, 1);
    assert.deepEqual(repairs[0].discarded, [rule.values[0]]);
    await assert.rejects(parseModLanguageJSON(text, 'assets/other/lang/en_us.json'), /duplicadas/);
    await assert.rejects(parseModLanguageJSON(text.replace('blood magic 1', 'different'), rule.path), /duplicadas/);
});

test('matching names and values alone cannot authorize a repair without the actual source hash', async () => {
    const rule = KNOWN_LANGUAGE_REPAIRS[0];
    const text = '{' + rule.values.map(value => JSON.stringify(rule.key) + ':' + JSON.stringify(value)).join(',') + '}';
    await assert.rejects(parseModLanguageJSON(text, rule.path), /duplicadas/);
});

test('registered metadata preserves every discarded comment in diagnostics while real duplicates stay rejected', async t => {
    const rule = knownMetadata.sources[0];
    const text = '{"_comment":"First","item":"Compass %s","_comment":"Second"}';
    t.mock.method(crypto.subtle, 'digest', async () => Uint8Array.from(rule.sha256.match(/../g), byte => parseInt(byte, 16)).buffer);
    const repairs = [];
    const value = await parseModLanguageJSON(text, rule.path, repair => repairs.push(repair));
    assert.deepEqual(partitionLanguageDocument(value, rule.path), { texts: { item: 'Compass %s' }, metadata: { _comment: 'Second' } });
    assert.deepEqual(repairs[0].discarded, ['First']);
    assert.equal(repairs[0].kind, 'metadata');
    await assert.rejects(parseModLanguageJSON(text.replaceAll('_comment', 'item'), rule.path), /duplicadas/);
});

test('mod lang comment duplicates resolve automatically as metadata while real duplicates remain rejected', async () => {
    const unknownPath = 'assets/unknown/lang/en_us.json';
    const text = '{"_comment":"First","_comment":"Second","__comment__":"Header 1","__comment__":"Header 2","_comment1":"Part 1","_comment1":"Part 2","item":"Compass %s"}';
    const repairs = [];
    const value = await parseModLanguageJSON(text, unknownPath, repair => repairs.push(repair));
    assert.deepEqual(value, { _comment: 'Second', __comment__: 'Header 2', _comment1: 'Part 2', item: 'Compass %s' });
    assert.equal(repairs.length, 3);
    assert.deepEqual(
        repairs.map(({ key, kind, discarded }) => ({ key, kind, discarded })),
        [
            { key: '_comment', kind: 'metadata', discarded: ['First'] },
            { key: '__comment__', kind: 'metadata', discarded: ['Header 1'] },
            { key: '_comment1', kind: 'metadata', discarded: ['Part 1'] }
        ]
    );
    assert.deepEqual(partitionLanguageDocument(value, unknownPath), {
        texts: { item: 'Compass %s' },
        metadata: { _comment: 'Second', __comment__: 'Header 2', _comment1: 'Part 2' }
    });
    await assert.rejects(parseModLanguageJSON('{"item":"A","item":"B"}', unknownPath), /duplicadas/);
    await assert.rejects(parseModLanguageJSON('{"_comment":"A","_comment":"B"}', 'independent.json'), /duplicadas/);
});

test('unique comment keys in mod lang json are partitioned into metadata', () => {
    const source = {
        __comment__: 'Header',
        _comment1: 'Section 1',
        _comment2: 'Section 2',
        _comment3: 'Section 3',
        comment: 'Real key without leading underscore',
        'item.test.name': 'Test Item'
    };
    const expected = {
        texts: { comment: 'Real key without leading underscore', 'item.test.name': 'Test Item' },
        metadata: { __comment__: 'Header', _comment1: 'Section 1', _comment2: 'Section 2', _comment3: 'Section 3' }
    };
    assert.deepEqual(partitionLanguageDocument(source, 'assets/unknown/lang/en_us.json'), expected);
    assert.deepEqual(partitionLanguageDocument(source, 'mod.jar:assets/unknown/lang/en_us.json'), expected);
});

test('partition preserves generic arrays, nested documents, and unregistered comment keys', () => {
    for (const value of [[{ text: 'Hello' }], { nested: { _comment: 'Text' } }, { _comment: 'User text' }]) {
        assert.equal(partitionLanguageDocument(value, 'independent.json').texts, value);
        assert.deepEqual(partitionLanguageDocument(value).metadata, {});
    }
    const nested = { nested: { _comment: 'Text' } };
    assert.deepEqual(partitionLanguageDocument(nested, 'assets/unknown/lang/en_us.json'), {
        texts: { nested: { _comment: 'Text' } },
        metadata: {}
    });
});

test('mod lang JSON tolerates non-string metadata values and BOM while keeping duplicate rejection strict', async () => {
    const path = 'assets/accessories/lang/en_us.json';
    const text = '\uFEFF{"_meta":{"version":1},"_tags":["a","b"],"_count":42,"_flag":false,"_empty":null,"item.accessories.ring":"Ring of Strength"}';
    const repairs = [];
    const parsed = await parseModLanguageJSON(text, path, repair => repairs.push(repair));
    assert.deepEqual(parsed, { 'item.accessories.ring': 'Ring of Strength' });
    assert.equal(repairs.length, 1);
    assert.equal(repairs[0].kind, 'non-string-values');
    assert.deepEqual(repairs[0].keys, ['_meta', '_tags', '_count', '_flag', '_empty']);

    await assert.rejects(parseModLanguageJSON('{"_num":1,"_obj":{}}', path), /valores de texto/);
    await assert.rejects(parseModLanguageJSON('{"a":2,"a":"last"}', path), /duplicadas/);
});

test('mod lang JSON resolves duplicated #comment keys as metadata and keeps them out of texts', async () => {
    const path = 'assets/accessories/lang/en_us.json';
    const text = '{"#comment":"Section 1","item.accessories.belt":"Belt","#comment":"Section 2"}';
    const repairs = [];
    const parsed = await parseModLanguageJSON(text, path, repair => repairs.push(repair));
    assert.deepEqual(parsed, { '#comment': 'Section 2', 'item.accessories.belt': 'Belt' });
    assert.equal(repairs.length, 1);
    assert.equal(repairs[0].kind, 'metadata');
    assert.deepEqual(partitionLanguageDocument(parsed, path), {
        texts: { 'item.accessories.belt': 'Belt' },
        metadata: { '#comment': 'Section 2' }
    });
});
