import test from 'node:test';
import assert from 'node:assert/strict';
import { processSNBT } from '../src/core/parsers/snbtUtils.js';

test('legacy quest extraction keeps translating after empty and one-character description lines', () => {
    const source = '{id:"ABCDEF0123456789", description:["First line", "", "Congratulations!", "!", "Last line"]}';
    const result = processSNBT(source, 'real_pack');
    assert.deepEqual(Object.values(result.keys), ['First line', 'Congratulations!', '!', 'Last line']);
    assert.ok(result.snbt.includes('""'));
    assert.ok(result.snbt.includes('id:"ABCDEF0123456789"'));
    for (const key of Object.keys(result.keys)) assert.ok(result.snbt.includes(`"{${key}}"`));
});
