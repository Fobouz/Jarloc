import assert from 'node:assert/strict';

export const RELEASE_CREDENTIAL_PATTERN = /(?:sk-or-v1-[a-zA-Z0-9]{20,}|\bsk-[A-Za-z0-9_-]{12,}|gsk_[a-zA-Z0-9]{20,}|AIza[a-zA-Z0-9_-]{25,}|gh[pousr]_[a-zA-Z0-9]{25,}|github_pat_[a-zA-Z0-9_]{30,}|BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY)/;
export const RELEASE_PERSONAL_PATH_PATTERN = /(?:[A-Z]:[\\/]Users[\\/][^\s"']+|\/(?:home|Users)\/[^/\s"']+\/)/i;

export function checkReleaseText(name, bytes) {
    assert.ok(name && !name.includes('\\') && !name.startsWith('/') && !name.split('/').some(part => !part || part === '..' || part === '.'), 'Unsafe release path');
    assert.ok(!name.split('/').some(part => /^(?:\.git|\.codex|\.env(?:\..*)?|node_modules|saves|backups?|agent-system)$/i.test(part)), 'Private release path');
    const text = bytes.toString('utf8');
    assert.ok(!RELEASE_CREDENTIAL_PATTERN.test(text), `Potential credential: ${name}`);
    assert.ok(!RELEASE_PERSONAL_PATH_PATTERN.test(text), `Personal home path: ${name}`);
}
