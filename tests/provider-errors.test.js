import test from 'node:test';
import assert from 'node:assert/strict';
import { translateWithOpenAICompatible } from '../src/core/translators/openaiCompatible.js';
import { translateWithGemini } from '../src/core/translators/gemini.js';
import { explainRateLimit } from '../src/core/translators/providerErrors.js';

for (const engine of ['gemini', 'openrouter']) test(`${engine} explains rate limits while preserving HTTP status`, async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ error: { code: 429, message: 'Provider returned error' } }), { status: 429, headers: { 'retry-after': '3' } }));
    const request = engine === 'gemini' ? translateWithGemini('SIMULATED', 'mock-model', '{}', 'es_es') : translateWithOpenAICompatible('openrouter', 'SIMULATED', 'openrouter/free', '{}', 'es_es');
    await assert.rejects(request, error => {
        assert.equal(error.status, 429);
        assert.match(error.message, /límite de solicitudes/); assert.match(error.message, /originales se conservan/);
        return true;
    });
});

test('a readable explanation preserves the original provider detail for diagnosis', () => {
    assert.match(explainRateLimit(429, 'Daily quota exceeded'), /Daily quota exceeded/);
    assert.equal(explainRateLimit(401, 'Unauthorized'), 'Unauthorized');
});
