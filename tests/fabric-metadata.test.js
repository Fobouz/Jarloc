import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFabricMetadata } from '../src/core/parsers/fabricMetadata.js';

test('Fabric manifest inspection reads literal description newlines accepted by its loader', () => {
    const source = '{"id":"original_mod","version":"1.0","description":"First\nSecond\tThird","escaped":"A \\"quote\\" and \\\\ path"}';
    const parsed = parseFabricMetadata(source);
    assert.equal(parsed.id, 'original_mod');
    assert.equal(parsed.description, 'First\nSecond\tThird');
    assert.equal(parsed.escaped, 'A "quote" and \\ path');
    for (const invalid of ['{"id":', '{"id":3,"version":"1"}', '{"id":"x"}']) assert.throws(() => parseFabricMetadata(invalid));
});
