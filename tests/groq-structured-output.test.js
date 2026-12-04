import test from 'node:test';
import assert from 'node:assert/strict';
import { translateWithOpenAICompatible } from '../src/core/translators/openaiCompatible.js';

async function requestBody(t, provider, model, input) {
    let body;
    t.mock.method(globalThis, 'fetch', async (_url, options) => {
        body = JSON.parse(options.body);
        return new Response(JSON.stringify({ choices: [{ message: { content: '{"key":"translated"}' } }] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
        });
    });
    await translateWithOpenAICompatible(provider, 'test-key', model, input, 'es', { timeoutMs: 1000 });
    return body;
}

for (const model of ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b']) {
    test(`Groq ${model} receives strict schema for flat string translations`, async t => {
        const input = Object.fromEntries(Array.from({ length: 25 }, (_, index) => [`item.key.${index}`, `Value ${index}`]));
        const body = await requestBody(t, 'groq', model, JSON.stringify(input));
        assert.deepEqual(body.response_format, {
            type: 'json_schema',
            json_schema: {
                name: 'minecraft_translations',
                strict: true,
                schema: {
                    type: 'object',
                    properties: Object.fromEntries(Object.keys(input).map(key => [key, { type: 'string' }])),
                    required: Object.keys(input),
                    additionalProperties: false
                }
            }
        });
    });
}

test('Groq strict schema safely represents dotted, marker, and __proto__ keys', async t => {
    const input = '{"item.foo":"A","text.[[VAR_1]]":"B","__proto__":"C"}';
    const body = await requestBody(t, 'groq', 'openai/gpt-oss-20b', input);
    const schema = body.response_format.json_schema.schema;
    assert.deepEqual(schema.required, ['item.foo', 'text.[[VAR_1]]', '__proto__']);
    assert.equal(Object.hasOwn(schema.properties, '__proto__'), true);
    assert.deepEqual(schema.properties['__proto__'], { type: 'string' });
    assert.equal(Object.getPrototypeOf(schema.properties), Object.prototype);
});

for (const [provider, model, input] of [
    ['openrouter', 'openrouter/free', '{"hello":"Hi"}'],
    ['groq', 'llama3-70b-8192', '{"hello":"Hi"}'],
    ['groq', 'openai/gpt-oss-20b', '{"group":{"hello":"Hi"}}'],
    ['groq', 'openai/gpt-oss-20b', 'not json'],
    ['groq', 'openai/gpt-oss-20b', '{}']
]) {
    test(`${provider}/${model} preserves JSON object mode for unsupported schema input`, async t => {
        const body = await requestBody(t, provider, model, input);
        assert.deepEqual(body.response_format, { type: 'json_object' });
    });
}
