import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { inspectModLanguages } from '../src/core/processors/modpackInventory.js';

test('inventory keeps default and included-language projections distinct and validates progress', async () => {
    const path = 'assets/test/lang/en_us.json';
    const zip = new JSZip().file(path, JSON.stringify({ a: 'Hello %s', b: 'Two', c: 'Three %d' }));
    zip.file('assets/test/lang/es_es.json', JSON.stringify({ a: 'Hola %s', c: 'Tres' }));
    const result = await inspectModLanguages(zip, 'es', { [path]: { b: 'Dos', c: 'Wrong', stale: 'Extra' } });
    const file = result.files[0];
    assert.equal(file.sourceKeys, 3);
    assert.equal(file.includedValid, 1);
    assert.deepEqual(file.includedInvalid, ['c']);
    assert.equal(file.checkpointValid, 1);
    assert.deepEqual(file.checkpointInvalid, ['c']);
    assert.deepEqual(file.checkpointExtraKeys, ['stale']);
    assert.equal(file.pendingDefault, 2);
    assert.equal(file.pendingWithIncluded, 1);
    assert.equal(file.recoveredWithoutIncluded, 1);
});

test('unknown duplicate sources remain blocked with raw definitions available in diagnostics', async () => {
    const zip = new JSZip().file('assets/test/lang/en_us.json', '{"a":"One","a":"Two"}');
    const result = await inspectModLanguages(zip, 'es');
    assert.equal(result.files[0].sourceBlocked, true);
    assert.equal(result.files[0].sourceKeys, 1);
    assert.equal(result.files[0].rawEntries, 2);
    assert.equal(result.files[0].pendingDefault, 0);
    assert.deepEqual(result.files[0].duplicates, [{ key: 'a', values: ['One', 'Two'] }]);
});

test('missing English assets and Patchouli-only content are represented without inventing language work', async () => {
    const zip = new JSZip().file('assets/test/patchouli_books/guide/en_us/entries/start.json', JSON.stringify({ name: 'Book', pages: [{ text: 'Hello' }] }));
    const result = await inspectModLanguages(zip, 'es');
    assert.equal(result.files.length, 0);
    assert.equal(result.patchouli.length, 1);
    assert.equal(result.patchouli[0].texts, 2);
});
