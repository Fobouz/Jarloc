import test from 'node:test';
import assert from 'node:assert/strict';
import { openTranslationMemory, memoryIdentity, validMemoryText } from '../src/core/storage/translationMemory.js';
import { partitionMemoryDocument, documentTextEntries } from '../src/core/translation/memoryDocument.js';
import { memoryContext, ftbMemoryFormat } from '../src/core/translation/memoryContext.js';

const options = { resource: 'assets/demo/lang/en_us.json', format: 'json', lang: 'es' };
function storage() {
    const rows = new Map();
    return { rows, read: async ids => new Map(ids.filter(id => rows.has(id)).map(id => [id, rows.get(id)])), write: async records => records.forEach(record => rows.set(record.id, structuredClone(record))) };
}

test('a new document reuses only unchanged text at the same typed path', async () => {
    const store = storage();
    const first = await openTranslationMemory({ a: 'Hello %s', b: 'Old', removed: 'Removed' }, { ...options, store });
    await first.acceptMany([[['a'], 'Hola %s'], [['b'], 'Viejo'], [['removed'], 'Quitado']]);
    const next = await openTranslationMemory({ a: 'Hello %s', b: 'New', added: 'Added' }, { ...options, store });
    const partition = partitionMemoryDocument({ a: 'Hello %s', b: 'New', added: 'Added' }, next.get);
    assert.deepEqual(partition.restored, { a: 'Hola %s' });
    assert.deepEqual(partition.pending, { b: 'New', added: 'Added' });
    assert.equal(partition.reused, 1);
    assert.equal(next.get(['removed']), undefined);
});

test('identities distinguish locale, resource, format, source locale, key path and exact source', async () => {
    const context = { ...options, locale: 'es_es', sourceLocale: 'en_us' };
    const id = await memoryIdentity(context, ['a', 0], 'Hello');
    for (const changed of [{ locale: 'es_mx' }, { resource: 'assets/other/lang/en_us.json' }, { format: 'lang' }, { sourceLocale: 'fr_fr' }]) {
        assert.notEqual(id, await memoryIdentity({ ...context, ...changed }, ['a', 0], 'Hello'));
    }
    assert.notEqual(id, await memoryIdentity(context, ['a', '0'], 'Hello'));
    assert.notEqual(id, await memoryIdentity(context, ['a', 0], 'Hello '));
    const store = storage();
    await (await openTranslationMemory({ a: 'Hello' }, { ...options, store })).accept(['a'], 'Hola');
    assert.equal((await openTranslationMemory({ a: 'Hello' }, { ...options, lang: 'es_es', store })).get(['a']), 'Hola');
});

test('invalid variables, implicit placeholder order, escapes, blank and unchanged fallbacks are not remembered', async () => {
    for (const [source, value] of [['Hello %s', 'Hola'], ['%s %d', '%d %s'], ['Hello\nworld', 'Hola mundo'], ['Hello\\world', 'Hola mundo'], ['Hello', ' '], ['', 'Inventado']]) assert.equal(validMemoryText(source, value), false);
    const store = storage();
    const memory = await openTranslationMemory({ a: 'Hello %s', b: 'Fallback', c: 'Hello' }, { ...options, store });
    await memory.acceptMany([[['a'], 'Hola'], [['b'], 'Fallback'], [['c'], '']]);
    assert.equal(store.rows.size, 0);
});

test('corrupted values and mismatched stored contracts are rejected on every read', async () => {
    const store = storage();
    await (await openTranslationMemory({ a: 'Hello %s' }, { ...options, store })).accept(['a'], 'Hola %s');
    const [id, record] = [...store.rows][0];
    for (const change of [{ value: 'Otra %s' }, { value: 'Sin variable' }, { version: 99 }, { source: 'Other' }, { resource: 'other' }, { format: 'lang' }, { keyPath: ['b'] }, { locale: 'pt_pt' }, { checksum: 'broken' }]) {
        store.rows.set(id, { ...record, ...change });
        assert.equal((await openTranslationMemory({ a: 'Hello %s' }, { ...options, store })).get(['a']), undefined);
    }
});

test('nested types survive and partial subtrees are requested intact', async () => {
    const source = { pages: ['Hello', 'New'], flag: true, count: 2, complete: { text: 'Hello', fixed: null } };
    const store = storage();
    const memory = await openTranslationMemory(source, { ...options, store });
    await memory.acceptMany([[['pages', 0], 'Hola'], [['complete', 'text'], 'Hola']]);
    const next = await openTranslationMemory(source, { ...options, store });
    const partition = partitionMemoryDocument(source, next.get);
    assert.deepEqual(partition.pending, { pages: ['Hello', 'New'] });
    assert.deepEqual(partition.restored, { flag: true, count: 2, complete: { text: 'Hola', fixed: null } });
    assert.equal(partition.reused, 1);
    assert.deepEqual(documentTextEntries({ a: ['Hello'] }), [[['a', 0], 'Hello']]);
});

test('format validator can veto otherwise valid saved text', async () => {
    const result = partitionMemoryDocument({ text_0: 'Hello' }, () => '**Hola**', () => { throw new Error('GuideME skeleton changed'); });
    assert.deepEqual(result.pending, { text_0: 'Hello' });
    assert.equal(result.reused, 0);
});

test('cache failures warn once and cannot turn provider results into failures', async () => {
    const warnings = [];
    const store = { read: async () => { throw new Error('Read failure'); }, write: async () => { throw new Error('Quota'); } };
    const memory = await openTranslationMemory({ a: 'Hello' }, { ...options, store, onError: error => warnings.push(error.message) });
    assert.equal(memory.get(['a']), undefined);
    await memory.accept(['a'], 'Hola');
    await memory.accept(['a'], 'Hola');
    assert.deepEqual(warnings, ['Read failure']);
});

test('explicit storage whitelist excludes credentials and configuration', async () => {
    const store = storage();
    await (await openTranslationMemory({ a: 'Hello' }, { ...options, store, apiKey: 'SIMULATED', url: 'secret', model: 'private' })).accept(['a'], 'Hola');
    const record = [...store.rows.values()][0];
    assert.deepEqual(Object.keys(record).sort(), ['checksum', 'format', 'id', 'keyPath', 'locale', 'resource', 'savedAt', 'source', 'sourceLocale', 'value', 'version'].sort());
    assert.equal(JSON.stringify(record).includes('SIMULATED'), false);
});

test('formats isolate FTB JSON5, native SNBT, inline quests and resource kinds', () => {
    assert.equal(ftbMemoryFormat({ 'lang/en_us/file.json5': {} }), 'ftb-json5-v1');
    assert.equal(ftbMemoryFormat({ 'lang/en_us/file.snbt': {} }), 'ftb-snbt-lang-v1');
    assert.equal(ftbMemoryFormat(null), 'ftb-inline-v1');
    assert.equal(memoryContext('Demo.class'), null);
    assert.equal(memoryContext(options.resource).sourceLocale, 'en_us');
    assert.equal(memoryContext('assets/demo/patchouli_books/guide/en_us/entries/a.json').format, 'patchouli-v1');
});

test('already recovered units do not create redundant write transactions', async () => {
    const store = storage();
    let writes = 0;
    const write = store.write;
    store.write = async records => { writes++; await write(records); };
    const memory = await openTranslationMemory({ a: 'Hello' }, { ...options, store });
    await memory.accept(['a'], 'Hola');
    await memory.accept(['a'], 'Hola');
    const next = await openTranslationMemory({ a: 'Hello' }, { ...options, store });
    await next.accept(['a'], 'Hola');
    assert.equal(writes, 1);
});

test('translation memory rejects Hy-MT2 instruction residue on both write and read', async () => {
    const contaminated = 'Un intento anterior falló en la validación. Hola %s';
    assert.equal(validMemoryText('Hello %s', contaminated), false);

    const store = storage();
    const memory = await openTranslationMemory({ a: 'Hello %s' }, { ...options, store });
    await memory.accept(['a'], contaminated);
    assert.equal(store.rows.size, 0);

    // Even if an older backup/store already holds a contaminated record with valid checksum, read rejects it.
    await memory.accept(['a'], 'Hola %s');
    const [id, record] = [...store.rows][0];
    const digestHex = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([id, contaminated])))), b => b.toString(16).padStart(2, '0')).join('');
    store.rows.set(id, { ...record, value: contaminated, checksum: digestHex });
    const reopened = await openTranslationMemory({ a: 'Hello %s' }, { ...options, store });
    assert.equal(reopened.get(['a']), undefined);
});
