import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMappingJson } from '../src/core/exporters/mappingExporter.js';
import { validatePrismMapping } from '../src/core/prism/install.js';

test('quest mapping connects extracted IDs to original text and preserves long formatted descriptions', () => {
    const longText = 'A complete mission description. '.repeat(12);
    const source = { title: 'A mission', description: longText, formatted: '&6Bring %s', unchanged: 'Original', empty: '' };
    const translated = { title: 'Una misión', description: 'Descripción completa. '.repeat(12), formatted: '&6Trae %s', unchanged: 'Original', empty: '' };
    const output = generateMappingJson({ quests: translated }, 'es_es', {}, { quests: JSON.stringify(source) });
    assert.deepEqual(output.mappings, translated);
    assert.deepEqual(output.quest_mappings, { 'A mission': 'Una misión', [longText]: translated.description, '&6Bring %s': '&6Trae %s' });
    assert.equal(output.meta.target_lang, 'es_es');
    assert.equal(generateMappingJson({ quests: translated }, 'es_es').quest_mappings, undefined);
});

test('quest mapping rejects missing originals, changed formatting and ambiguous translations', () => {
    assert.throws(() => generateMappingJson({ q: { title: 'Hola' } }, 'es_es', {}, { q: {} }), /Claves/);
    assert.throws(() => generateMappingJson({ q: { title: 'Trae' } }, 'es_es', {}, { q: { title: 'Bring %s' } }), /Variables/);
    assert.throws(() => generateMappingJson({ q: { one: 'Uno', two: 'Dos' } }, 'es_es', {}, { q: { one: 'Same', two: 'Same' } }), /incompatibles/);
});

test('quest mapping preserves literal prototype names without prototype mutation', () => {
    const output = generateMappingJson({ q: { title: 'Texto' } }, 'es_es', {}, { q: { title: '__proto__' } });
    assert.equal(Object.getPrototypeOf(output.quest_mappings), Object.prototype);
    assert.equal(Object.getOwnPropertyDescriptor(output.quest_mappings, '__proto__').value, 'Texto');
});

test('modern quest descriptions map individual lines and retain blanks without joining them', () => {
    const source = { 'quest.a.title': 'Beginning', 'quest.a.quest_desc': ['Bring %s', '', '&6Next line'] };
    const translated = { 'quest.a.title': 'Inicio', 'quest.a.quest_desc': ['Trae %s', '', '&6Otra línea'] };
    const output = generateMappingJson({ q: translated }, 'es_es', {}, { q: source });
    assert.deepEqual(output.quest_mappings, { Beginning: 'Inicio', 'Bring %s': 'Trae %s', '&6Next line': '&6Otra línea' });
    assert.equal(output.mappings['quest.a.quest_desc[1]'], '');
    assert.ok(Object.values(output.mappings).every(value => typeof value === 'string'));
    assert.throws(() => generateMappingJson({ q: translated }, 'es_es'), /no textual/);
    assert.throws(() => generateMappingJson({ q: { ...translated, 'quest.a.quest_desc[0]': 'Collision' } }, 'es_es', {}, { q: source }), /colisión/);
    assert.throws(() => generateMappingJson({ q: { ...translated, 'quest.a.quest_desc': ['Trae', '', '&6Otra línea'] } }, 'es_es', {}, { q: source }), /Variables/);
});

test('generateMappingJson normalizes short targetLang codes into full locales', () => {
    const esMapping = generateMappingJson({ q: { a: 'Hola' } }, 'es');
    assert.equal(esMapping.meta.target_lang, 'es_es');
    assert.doesNotThrow(() => validatePrismMapping(esMapping));

    const frMapping = generateMappingJson({ q: { a: 'Bonjour' } }, 'fr');
    assert.equal(frMapping.meta.target_lang, 'fr_fr');
    assert.throws(() => validatePrismMapping(frMapping), /Español/);
});
