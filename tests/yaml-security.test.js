import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { test } from 'node:test';
import { parseYaml, stringifyYaml } from '../src/core/parsers/yamlParser.js';

test('parseDocument reports an error for deeply nested collections without overflowing', () => {
    const script = `
        import YAML from 'yaml';
        const source = '['.repeat(5000) + '1' + ']'.repeat(5000);
        try {
            const document = YAML.parseDocument(source);
            process.stdout.write(JSON.stringify({
                errors: document.errors.map(({ code, name, message }) => ({ code, name, message }))
            }));
        } catch (error) {
            process.stdout.write(JSON.stringify({ thrown: { name: error.name, message: error.message } }));
            process.exitCode = 1;
        }
    `;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
        encoding: 'utf8',
        timeout: 5000
    });

    assert.equal(result.error, undefined, `YAML parser subprocess failed: ${result.error?.message}`);
    assert.equal(result.status, 0, `YAML parser subprocess exited with ${result.status}: ${result.stderr}`);

    const outcome = JSON.parse(result.stdout);
    assert.equal(outcome.thrown, undefined, `parseDocument threw ${outcome.thrown?.name}: ${outcome.thrown?.message}`);
    assert.ok(
        outcome.errors.some(({ code }) => code === 'RESOURCE_EXHAUSTION'),
        `Expected a controlled resource/depth diagnostic; received ${JSON.stringify(outcome.errors)}`
    );
});

test('YAML parser and serializer preserve ordinary structured content', () => {
    const input = {
        title: 'The "best" path: C:\\mods\\new\nline',
        items: ['quoted: value', 'apostrophe\'s intact', 'line one\nline two'],
        nested: { placeholder: '{{player.name}}', enabled: true }
    };

    assert.deepEqual(parseYaml(stringifyYaml(input)), input);
});

test('parseYaml rejects invalid YAML through its public wrapper', () => {
    const originalConsoleError = console.error;
    console.error = () => {};
    try {
        assert.throws(() => parseYaml('items: [unterminated'), {
            name: 'Error',
            message: 'Invalid YAML file'
        });
    } finally {
        console.error = originalConsoleError;
    }
});
