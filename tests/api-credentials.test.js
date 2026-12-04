import test from 'node:test';
import assert from 'node:assert/strict';
import { readCredentials, saveCredential, forgetCredential } from '../src/core/storage/apiCredentials.js';

const storage = () => {
    const values = new Map();
    return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
};
test('new sessions do not remember credentials; saved and legacy credentials remain distinguishable', () => {
    const db = storage();
    assert.equal(readCredentials(db).remembered.gemini, false);
    db.setItem('groq_key', 'SIMULATED-LEGACY');
    assert.equal(readCredentials(db).legacy.groq, true);
    assert.equal(saveCredential(db, 'gemini', 'SIMULATED-SAVED'), true);
    assert.equal(readCredentials(db).keys.gemini, 'SIMULATED-SAVED');
    assert.equal(readCredentials(db).legacy.gemini, false);
    assert.equal(forgetCredential(db, 'gemini'), true);
    assert.equal(readCredentials(db).keys.gemini, '');
    assert.equal(readCredentials(db).keys.groq, 'SIMULATED-LEGACY');
});
test('blocked storage cannot crash credential initialization and reports write or removal failure', () => {
    const fail = () => { throw new Error('Storage unavailable'); };
    const blocked = { getItem: fail, setItem: fail, removeItem: fail };
    assert.equal(readCredentials(blocked).keys.gemini, '');
    assert.equal(saveCredential(blocked, 'gemini', 'SIMULATED'), false);
    assert.equal(forgetCredential(blocked, 'gemini'), false);
    assert.equal(readCredentials(null).remembered.openrouter, false);
    assert.equal(saveCredential(null, 'groq', 'SIMULATED'), false);
});
test('credential operations reject unsupported providers without modifying unrelated data', () => {
    const db = storage(); db.setItem('jarloc-memory-enabled', 'false');
    assert.equal(saveCredential(db, '__proto__', 'SIMULATED'), false);
    assert.equal(saveCredential(db, 'hymt2', 'SIMULATED'), false);
    assert.equal(forgetCredential(db, 'local'), false);
    assert.equal(db.getItem('jarloc-memory-enabled'), 'false');
});
