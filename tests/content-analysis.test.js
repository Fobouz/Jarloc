import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { inspectModpackContent } from '../src/core/diagnostics/modpack.js';

const file = (name, source, relative = '') => ({ name, webkitRelativePath: relative, text: async () => source, arrayBuffer: async () => new TextEncoder().encode(source) });
const jar = async (name, entries, relative = '') => {
    const zip = new JSZip();
    for (const [path, source] of Object.entries(entries)) zip.file(path, source);
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    return { name, webkitRelativePath: relative, arrayBuffer: async () => bytes };
};
const manifest = id => JSON.stringify({ id, version: '1.0.0' });
const questPath = 'pack/config/ftbquests/quests/chapters/start.snbt';

test('detects retained Patchouli and unsupported GuideME independently, with disabled mod references', async () => {
    const active = await jar('demo.jar', {
        'fabric.mod.json': manifest('guideme'),
        'assets/demo/lang/en_us.json': '{"hello":"Hello"}',
        'assets/demo/patchouli_books/book/en_us/entries/start.json': '{"name":"Start"}'
    }, 'pack/mods/demo.jar');
    const inactive = await jar('absent.jar.disabled', { 'fabric.mod.json': manifest('absent') }, 'pack/mods/absent.jar.disabled');
    const result = await inspectModpackContent([active, inactive, file('start.snbt', '{quests:[{id:"1234",tasks:[{item:{id:"absent:thing"}},{item:{id:"minecraft:stone"}},{item:{id:"ftbquests:missing_item"}}]}]}', questPath)]);
    assert.ok(result.content.some(row => row.system === 'patchouli' && row.status === 'supported'));
    assert.ok(result.content.some(row => row.system === 'guideme' && row.status === 'unsupported'));
    assert.equal(result.disabledMods.length, 1);
    assert.equal(result.references.length, 2);
    assert.equal(result.references.find(row => row.item === 'absent:thing').status, 'disabled-mod');
    assert.equal(result.references.find(row => row.item === 'ftbquests:missing_item').status, 'missing-placeholder');
    assert.ok(result.issues.some(row => row.path === 'ftbquests'));
});

test('unknown namespace is unverified, not a claim of a missing item; active namespace does not prove its registry', async () => {
    const mod = await jar('demo.jar', { 'META-INF/neoforge.mods.toml': '[[mods]]\nmodId="demo"\nversion="1"' });
    const result = await inspectModpackContent([mod, file('start.snbt', '{quests:[{title:"not_a_mod:words",tasks:[{item:"external:thing"},{item:"demo:renamed"}]}]}', questPath)]);
    assert.deepEqual(result.references.map(row => [row.item, row.status]), [['external:thing', 'unverified']]);
});

test('MRPACK index is counted without network requests or invented downloaded content', async () => {
    const input = await jar('pack.mrpack', {
        'modrinth.index.json': JSON.stringify({ files: [{ path: 'mods/foo.jar', downloads: ['https://invalid.example/foo.jar'] }] }),
        'overrides/config/ftbquests/quests/chapters/start.snbt': '{title:"Start"}'
    });
    const result = await inspectModpackContent([input]);
    assert.equal(result.indexedDownloads, 1);
    assert.equal(result.mods.length, 0);
    assert.equal(result.content.filter(row => row.system === 'ftb').length, 1);
});

test('reports malformed quests and scripts while keeping JSON5 chapter data outside translation', async () => {
    const result = await inspectModpackContent([
        file('start.snbt', '{title:"Broken\\q"}', questPath),
        file('chapter.json5', '{}', questPath.replace('.snbt', '.json5')),
        file('texts.js', 'ClientEvents.lang(() => {})', 'pack/kubejs/client_scripts/texts.js')
    ]);
    assert.equal(result.summary.supported, 0);
    assert.equal(result.summary.unsupported, 1);
    assert.equal(result.summary.technical, 1);
    assert.ok(result.issues.some(row => row.path === questPath));
});

test('reads nested JAR metadata and honors Fabric provided IDs', async () => {
    const inner = await jar('inner.jar', { 'fabric.mod.json': JSON.stringify({ id: 'inner', version: '1', provides: ['alias'] }) });
    const pack = await jar('pack.zip', { 'mods/outer.jar': await (await jar('outer.jar', { 'META-INF/jars/inner.jar': await inner.arrayBuffer() })).arrayBuffer() });
    const result = await inspectModpackContent([pack, file('start.snbt', '{tasks:[{item:"alias:thing"}]}', questPath)]);
    assert.ok(result.mods.some(row => row.id === 'inner'));
    assert.equal(result.references.length, 0);
});

test('skips saves and JarLoc backups, and reports unreadable archives', async () => {
    const result = await inspectModpackContent([
        file('broken.jar', 'invalid', 'pack/mods/broken.jar'),
        file('old.snbt', '{tasks:[{item:"obsolete:thing"}]}', `pack/saves/old/config/ftbquests/quests/chapters/old.snbt`),
        file('old.snbt', '{title:"Old"}', `pack/.jarloc-backups/config/ftbquests/quests/chapters/old.snbt`),
        file('old.snbt', '{title:"Old"}', `pack/jarloc-backups/config/ftbquests/quests/chapters/old.snbt`)
    ]);
    assert.equal(result.content.length, 0);
    assert.equal(result.references.length, 0);
    assert.equal(result.issues.length, 1);
});

test('allows a superseded inspection to stop without producing a stale result', async () => {
    await assert.rejects(inspectModpackContent([file('x.json', '{}')], { isCurrent: () => false }), /reemplazado/);
});

test('groups repeated missing placeholders without losing the number of references', async () => {
    const result = await inspectModpackContent([file('start.snbt', '{quests:[{icon:{id:"ftbquests:missing_item"},tasks:[{item:{id:"ftbquests:missing_item"}}]}]}', questPath)]);
    assert.equal(result.references.length, 1);
    assert.equal(result.references[0].occurrences, 2);
});

test('does not list invalid language maps or broken Patchouli JSON as supported', async () => {
    const mod = await jar('broken.jar', {
        'assets/demo/lang/en_us.json': '{"key":"First","key":"Second"}',
        'assets/demo/patchouli_books/book/en_us/entries/start.json': '{broken'
    });
    const result = await inspectModpackContent([mod]);
    assert.equal(result.summary.supported, 0);
    assert.equal(result.issues.length, 2);
});
