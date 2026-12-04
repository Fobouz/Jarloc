import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { translateHyMT2Resource, createHyMT2ResourcePack } from '../src/core/translators/hymt2Resources.js';
const translator = { translate: async source => ({ text: `ES ${source}`, route: 'mock', incidents: [] }) };
test('JSON/LANG/Patchouli reconstruct and reload with keys and technical fields intact', async () => {
    const fixtures = [
        ['assets/demo/lang/en_us.json', JSON.stringify({ 'item.demo.test': 'Test', nested: { text: 'Long\nWarning %s', count: 3 }, flag: false })],
        ['assets/demo/lang/en_us.lang', '# legacy\nitem.demo.test=Test\nwarning=Do not remove %s'],
        ['assets/demo/patchouli_books/guide/en_us/entries/test.json', JSON.stringify({ name: 'Guide', icon: 'demo:test', category: 'demo:root', pages: [{ type: 'patchouli:text', text: '$(item)Test$()\n\nWarning %1$s', anchor: 'start', recipe: 'demo:recipe' }] })],
    ];
    const resources = [];
    for (const [path, text] of fixtures) resources.push(await translateHyMT2Resource(path, text, translator));
    const patch = JSON.parse(resources[2].content);
    assert.equal(patch.icon, 'demo:test'); assert.equal(patch.pages[0].recipe, 'demo:recipe');
    assert.equal(patch.pages[0].type, 'patchouli:text'); assert.equal(JSON.parse(resources[0].content).nested.count, 3);
    const zip = await JSZip.loadAsync(await createHyMT2ResourcePack(resources));
    assert.ok(zip.file('assets/demo/lang/es_es.json')); assert.ok(zip.file('assets/demo/lang/es_es.lang'));
    assert.ok(zip.file('assets/demo/patchouli_books/guide/es_es/entries/test.json'));
});
test('fallback original is exported with explicit incident; cancellation never produces a partial resource', async () => {
    const source = '{"a":"Original","b":"Other"}';
    const failed = { translate: async text => ({ text, route: 'fallback', incidents: [{ code: 'truncated' }] }) };
    const output = await translateHyMT2Resource('assets/demo/lang/en_us.json', source, failed);
    assert.deepEqual(JSON.parse(output.content), JSON.parse(source)); assert.equal(output.records[0].incidents[0].code, 'truncated');
    const controller = new AbortController();
    await assert.rejects(translateHyMT2Resource('assets/demo/lang/en_us.json', source, { translate: async text => { controller.abort(); return { text }; } }, { signal: controller.signal }), { name: 'AbortError' });
    await assert.rejects(createHyMT2ResourcePack([output], { signal: controller.signal }), { name: 'AbortError' });
});
test('legacy extraction refuses ambiguous keys and unsupported lines', async () => {
    for (const source of ['a=one\na=two', '__proto__=value', 'a=one\nunparsed line']) {
        await assert.rejects(translateHyMT2Resource('assets/demo/lang/en_us.lang', source, translator));
    }
});
test('JSON extraction rejects duplicate keys but accepts repeated keys in separate objects and quoted text', async () => {
    await assert.rejects(translateHyMT2Resource('assets/demo/lang/en_us.json', '{"a":"one","a":"two"}', translator), /Duplicate JSON key/);
    const input = JSON.stringify({ a: { name: 'Say "a": now' }, b: { name: 'Other' } });
    await translateHyMT2Resource('assets/demo/lang/en_us.json', input, translator);
});
