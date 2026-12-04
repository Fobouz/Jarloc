import test from 'node:test';
import assert from 'node:assert/strict';
import { injectStringsWithASM } from '../src/core/cheerpj/asmWrapper.js';

test('real ASM injection rejects unavailable runtime instead of returning a successful original', async () => {
    const previous = globalThis.window;
    globalThis.window = {};
    try {
        await assert.rejects(injectStringsWithASM(new Uint8Array([1, 2]), { Hello: 'Hola' }, 'Demo.class', () => {}), /CheerpJ/);
    } finally {
        if (previous === undefined) delete globalThis.window;
        else globalThis.window = previous;
    }
});
