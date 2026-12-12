import test from 'node:test';
import assert from 'node:assert/strict';
import { protectVariables, restoreVariables, validateVariables } from '../src/utils/tokenizer.js';
import { validateLanguageTranslation } from '../src/core/processors/modpackLanguages.js';
import { applyPatchouliTranslations } from '../src/core/processors/patchouliProcessor.js';

test('swapped implicit formatter types are rejected for generated values and included languages', () => {
    const { protectedText, map } = protectVariables('Player %s has %d items');
    const tokens = Object.keys(map);
    assert.equal(restoreVariables(protectedText, map), 'Player %s has %d items');
    assert.throws(() => restoreVariables(`${tokens[1]} objetos de ${tokens[0]}`, map), /Orden/);
    assert.throws(() => validateLanguageTranslation({ message: 'Player %s has %d items' }, { message: '%d objetos de %s' }), /variables/);
    assert.throws(() => applyPatchouliTranslations({ pages: [{ text: 'Player %s has %d items' }] }, { 'pages[0].text': '%d objetos de %s' }), /variables/);
});

test('numbered arguments and unrelated macros can be reordered without changing their identity', () => {
    const { map } = protectVariables('%1$s has %2$d items $(br)');
    const tokens = Object.keys(map);
    assert.equal(restoreVariables(`${tokens[2]} ${tokens[1]} objetos de ${tokens[0]}`, map), '$(br) %2$d objetos de %1$s');
    assert.doesNotThrow(() => validateVariables('%1$s %2$d $(br)', '$(br) %2$d %1$s'));
});

test('an unprotected formatter or macro added by a provider is rejected before restoring output', () => {
    const { protectedText, map } = protectVariables('Power %d');
    for (const extra of [' %s', ' $(br)', ' §c']) assert.throws(() => restoreVariables(protectedText + extra, map), /alteradas/);
});

test('protects and rejects alterations to FTB pagebreak, image tags, hex colors and percent escapes', () => {
    const cases = [
        ['First {@pagebreak} Second', 'First {@salto} Second'],
        ['Look {image:mod:textures/pic.png width:100 height:100} here', 'Look {image:mod:textures/other.png} here'],
        ['Color &#FF55AA text', 'Color &#FF55 text'],
        ['Progress 50%% done', 'Progress 50% done']
    ];
    for (const [source, broken] of cases) {
        const { protectedText, map } = protectVariables(source);
        assert.equal(Object.keys(map).length, 1);
        assert.equal(restoreVariables(protectedText, map), source);
        assert.throws(() => validateVariables(source, broken), /alteradas/);
        assert.throws(() => restoreVariables('broken text', map), /ausente/);
    }
});

test('protects and validates real printf float, width and zero-padded specifiers and their implicit order', () => {
    const cases = [
        ['%s at %.0f ms ticks', '%s a  ms ticks', 2],
        ['%f XP', ' XP', 1],
        ['%d, %04d', '%d, ', 2],
        ['Red: %1s', 'Rojo: ', 1]
    ];
    for (const [source, broken, count] of cases) {
        const { protectedText, map } = protectVariables(source);
        assert.equal(Object.keys(map).length, count);
        assert.equal(restoreVariables(protectedText, map), source);
        assert.throws(() => validateVariables(source, broken), /alteradas/);
        assert.throws(() => validateLanguageTranslation({ k: source }, { k: broken }), /variables/);
    }
    assert.throws(() => validateVariables('%s at %.0f ms ticks', '%.0f a %s ms ticks'), /Orden/);
});
