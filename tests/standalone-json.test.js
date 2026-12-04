import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStandaloneJSON, standaloneOutputName } from '../src/core/parsers/standaloneJSON.js';

test('standalone JSON accepts a flat object of strings, including empty values and keys', () => {
    assert.deepEqual(parseStandaloneJSON('{"":"","hello":"world","blank":""}'), {
        '': '', hello: 'world', blank: '',
    });
    assert.deepEqual(parseStandaloneJSON('{}'), {});
});

test('standalone JSON preserves __proto__ as an own data key', () => {
    const parsed = parseStandaloneJSON('{"__proto__":"safe"}');
    assert.equal(Object.hasOwn(parsed, '__proto__'), true);
    assert.equal(parsed.__proto__, 'safe');
    assert.equal(Object.getPrototypeOf(parsed), Object.prototype);
});

test('standalone JSON rejects malformed input, duplicate decoded keys and non-string values', () => {
    for (const input of ['{', '[]', 'null', '"text"', '{"a":1}', '{"a":null}', '{"a":[]}', '{"a":{}}']) {
        assert.throws(() => parseStandaloneJSON(input), /JSON|valores/);
    }
    assert.throws(() => parseStandaloneJSON('{"a":"first","a":"second"}'), /claves duplicadas/);
    assert.throws(() => parseStandaloneJSON('{"a":"first","\\u0061":"second"}'), /claves duplicadas/);
});

test('standalone output names normalize locale variants and strip paths safely', () => {
    assert.equal(standaloneOutputName('en_us.json', 'es'), 'es_es.json');
    assert.equal(standaloneOutputName('en_US.JSON', 'es_ES'), 'es_es.json');
    assert.equal(standaloneOutputName('messages.json', 'pt_BR'), 'messages_pt_br.json');
    assert.equal(standaloneOutputName('../folder\\messages.json', 'es'), 'messages_es_es.json');
    assert.equal(standaloneOutputName('en_us.json', 'en'), 'en_us.json');
    assert.equal(standaloneOutputName('en_us.json', 'zh'), 'zh_cn.json');
});

test('standalone output names reject invalid extensions, locales and path-like locale input', () => {
    assert.throws(() => standaloneOutputName('messages.lang', 'es'), /\.json/);
    for (const locale of ['e', 'spanish', 'es/../en', '../es', 'es-ES']) {
        assert.throws(() => standaloneOutputName('messages.json', locale), /idioma/);
    }
});
