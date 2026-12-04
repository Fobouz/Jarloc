import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildDiagnosticReport,
    createDiagnosticEvent,
    sanitizeDiagnosticMessage
} from '../src/core/diagnostics/session.js';

test('sanitizeDiagnosticMessage redacts common credentials, URL queries, and known secrets', () => {
    const message = sanitizeDiagnosticMessage(
        'Bearer abc123 https://example.test/path?key=private sk-abcdefghijklmnop AIza12345678901234567890 ghp_123456789012345678901234',
        ['private']
    );
    assert.doesNotMatch(message, /abc123|private|sk-abcdefghijklmnop|AIza123|ghp_123/);
    assert.match(message, /Bearer \[REDACTED\]/);
    assert.match(sanitizeDiagnosticMessage('x'.repeat(3000), []), /\[truncated\]$/);
});
test('credential URLs and deeply nested context cannot bypass redaction; event context survives export', () => {
    assert.doesNotMatch(sanitizeDiagnosticMessage('http://user:password@localhost:123/path api_key="private-value"'), /password|private-value/);
    const event = createDiagnosticEvent('failure', 'error', [], { provider: 'hymt2', reports: { a: { b: { c: { raw: 'DO-NOT-EXPORT' } } } } });
    const report = buildDiagnosticReport([event]);
    assert.equal(report.logs[0].context.provider, 'hymt2');
    assert.ok(!JSON.stringify(report).includes('DO-NOT-EXPORT'));
    assert.equal(createDiagnosticEvent('failure', 'error', ['error']).type, 'error');
});

test('createDiagnosticEvent sanitizes its message and only retains approved context fields', () => {
    const event = createDiagnosticEvent('Authorization: Bearer abcdef', 'error', [], {
        provider: 'local', model: 'small', language: 'es', currentFile: 'mod/lang/es.json',
        apiKey: 'private', source: 'private source', headers: { Authorization: 'secret' },
        reports: { count: 2, rawRequest: 'private' }
    });
    assert.doesNotMatch(event.msg, /abcdef/);
    assert.deepEqual(event.context, {
        provider: 'local', model: 'small', language: 'es', currentFile: 'mod/lang/es.json',
        reports: { count: 2 }
    });
    assert.equal(Number.isNaN(Date.parse(event.at)), false);
});

test('buildDiagnosticReport emits diagnostic-v1 with whitelisted context and sanitized log text', () => {
    const report = buildDiagnosticReport([
        { id: '1', time: '12:00', at: '2026-01-01T00:00:00.000Z', type: 'error', msg: 'Bearer secret-value' }
    ], { status: 'failed', progress: 0.5, source: 'must not appear', apiKey: 'also private' });
    assert.equal(report.schema, 'diagnostic-v1');
    assert.equal(report.version, 1);
    assert.deepEqual(report.context, { status: 'failed', progress: 0.5 });
    assert.doesNotMatch(JSON.stringify(report), /secret-value|must not appear|also private/);
});
