import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import JSZip from 'jszip';
import { createPrismResourcePack } from '../src/core/exporters/prismResourcePack.js';
import { inspectPrismInstance, installPrismResourcePack } from '../src/core/prism/install.js';
import { directoryHandle } from './helpers/directoryHandle.js';

const languagePath = 'assets/demo/lang/en_us.json';
const bookPath = 'assets/demo/patchouli_books/guide/en_us/entries/start.json';
const book = { name: 'Hello', icon: 'minecraft:book', pages: [{ type: 'patchouli:text', text: 'Hello $(br) %s', recipe: 'demo:fixed' }] };
const original = () => new JSZip().file(languagePath, '{"hello":"Hello %s"}').file(bookPath, JSON.stringify(book)).file('assets/demo/patchouli_books/guide/book.json', '{"use_resource_pack":true}');
const source = () => original().generateAsync({ type: 'uint8array' });
const translations = { [languagePath]: '{"hello":"Hola %s"}', [bookPath]: { name: 'Hola', 'pages[0].text': 'Hola $(br) %s' } };

test('resource preparation preserves book fields, localizes paths and constructs reloadable JSON for both versions', async () => {
    for (const [version, format] of [['1.20.1', 15], ['1.21.1', 34]]) {
        const zip = await JSZip.loadAsync(await createPrismResourcePack(await source(), translations, 'es', version));
        assert.equal(JSON.parse(await zip.file('pack.mcmeta').async('string')).pack.pack_format, format);
        assert.deepEqual(JSON.parse(await zip.file('assets/demo/lang/es_es.json').async('string')), { hello: 'Hola %s' });
        const output = JSON.parse(await zip.file(bookPath.replace('en_us', 'es_es')).async('string'));
        assert.deepEqual(output, { ...book, name: 'Hola', pages: [{ ...book.pages[0], text: 'Hola $(br) %s' }] });
        assert.equal(zip.file('assets/demo/patchouli_books/guide/book.json'), null);
    }
});

test('resource preparation rejects lost placeholders, missing source, technical files and books using language keys', async () => {
    await assert.rejects(createPrismResourcePack(await source(), { [languagePath]: { hello: 'Sin variable' } }, 'es', '1.20.1'));
    await assert.rejects(createPrismResourcePack(await source(), { 'assets/missing/lang/en_us.json': { hello: 'Hola' } }, 'es', '1.20.1'), /Falta la fuente/);
    await assert.rejects(createPrismResourcePack(await source(), { 'config/demo.json': { value: 'Hola' } }, 'es', '1.20.1'), /No se puede instalar/);
    const i18n = original().file('assets/demo/patchouli_books/guide/book.json', '{"use_resource_pack":true,"i18n":true}');
    await assert.rejects(createPrismResourcePack(await i18n.generateAsync({ type: 'uint8array' }), { [bookPath]: translations[bookPath] }, 'es', '1.20.1'), /claves de idioma/);
});

test('resource preparation reads modern book declarations from data while exporting only translated assets', async () => {
    const modern = original().remove('assets/demo/patchouli_books/guide/book.json').file('data/demo/patchouli_books/guide/book.json', '{"use_resource_pack":true}');
    const result = await JSZip.loadAsync(await createPrismResourcePack(await modern.generateAsync({ type: 'uint8array' }), { [bookPath]: translations[bookPath] }, 'es', '1.20.1'));
    assert.ok(result.file(bookPath.replace('en_us', 'es_es')));
    assert.equal(result.file('data/demo/patchouli_books/guide/book.json'), null);
});

const lab = path.join(tmpdir(), 'jarloc-prism-resource-tests');
async function fixture(t, faults = {}) {
    await fs.mkdir(lab, { recursive: true });
    const folder = await fs.mkdtemp(path.join(lab, 'instance-'));
    t.after(async () => { assert.equal(path.dirname(path.resolve(folder)), path.resolve(lab)); await fs.rm(folder, { recursive: true, force: true }); });
    const game = path.join(folder, '.minecraft');
    await fs.mkdir(game);
    await fs.writeFile(path.join(folder, 'mmc-pack.json'), JSON.stringify({ components: [{ uid: 'net.minecraft', version: '1.21.1' }, { uid: 'net.fabricmc.fabric-loader', version: '0.16.0' }] }));
    await fs.writeFile(path.join(game, 'options.txt'), 'lang:en_us\nresourcePacks:["vanilla"]\n');
    return { folder, game, root: directoryHandle(folder, faults) };
}

test('resource installation works without Forge or a mods directory, backs up bytes and preserves settings', async t => {
    const f = await fixture(t);
    await fs.mkdir(path.join(f.game, 'resourcepacks'));
    await fs.writeFile(path.join(f.game, 'resourcepacks/jarloc-es_es.zip'), 'previous pack bytes');
    const plan = await inspectPrismInstance(f.root, { resources: true, lang: 'es' });
    const data = await createPrismResourcePack(await source(), translations, 'es', '1.21.1');
    const installed = await installPrismResourcePack(plan, data, { gameClosed: true });
    assert.equal(await fs.readFile(path.join(f.game, installed.backupPath, 'resourcepacks/jarloc-es_es.zip'), 'utf8'), 'previous pack bytes');
    assert.deepEqual(new Uint8Array(await fs.readFile(path.join(f.game, 'resourcepacks/jarloc-es_es.zip'))), data);
    assert.equal(await fs.readFile(path.join(f.game, 'options.txt'), 'utf8'), 'lang:en_us\nresourcePacks:["vanilla"]\n');
    await assert.rejects(fs.access(path.join(f.game, 'mods')));
});

test('resource installation accepts GuideME for the selected locale and rejects another locale', async t => {
    const f = await fixture(t);
    const page = 'assets/demo/guides/demo/book/index.md';
    const input = await new JSZip().file(page, '# Guide\n\nHello\n').generateAsync({ type: 'uint8array' });
    const data = await createPrismResourcePack(input, { [page]: { text_0: 'Hola' } }, 'es_es', '1.21.1');
    await installPrismResourcePack(await inspectPrismInstance(f.root, { resources: true }), data, { gameClosed: true });
    const installed = await JSZip.loadAsync(await fs.readFile(path.join(f.game, 'resourcepacks/jarloc-es_es.zip')));
    assert.equal(await installed.file('assets/demo/guides/demo/book/_es_es/index.md').async('string'), '# Guide\n\nHola\n');
    const wrong = await createPrismResourcePack(input, { [page]: { text_0: 'Hallo' } }, 'de_de', '1.21.1');
    await assert.rejects(installPrismResourcePack(await inspectPrismInstance(f.root, { resources: true }), wrong, { gameClosed: true }), /ajenos/);
});

test('resource installation rejects wrong format, foreign files and stale plans before writing', async t => {
    const f = await fixture(t);
    const plan = await inspectPrismInstance(f.root, { resources: true });
    const wrong = await createPrismResourcePack(await source(), translations, 'es', '1.20.1');
    await assert.rejects(installPrismResourcePack(plan, wrong, { gameClosed: true }), /versión de Minecraft/);
    const good = await createPrismResourcePack(await source(), translations, 'es', '1.21.1');
    const foreign = await JSZip.loadAsync(good); foreign.file('config/ftbquests/quests/data.snbt', 'bad');
    await assert.rejects(installPrismResourcePack(plan, await foreign.generateAsync({ type: 'uint8array' }), { gameClosed: true }), /ajenos/);
    const nested = await JSZip.loadAsync(good); nested.file('assets/demo/lang/es_es.json', '{"bad":{"not":"text"}}');
    await assert.rejects(installPrismResourcePack(plan, await nested.generateAsync({ type: 'uint8array' }), { gameClosed: true }), /documento de traducción no válido/);
    await fs.mkdir(path.join(f.game, 'resourcepacks'));
    await fs.writeFile(path.join(f.game, 'resourcepacks/jarloc-es_es.zip'), 'changed');
    await assert.rejects(installPrismResourcePack(plan, good, { gameClosed: true }), /instancia cambió/);
    await assert.rejects(fs.access(path.join(f.game, 'jarloc-backups')));
});

test('resource installation restores the prior pack after a write failure', async t => {
    let failed = false;
    const f = await fixture(t, { write: async file => { if (file.endsWith('jarloc-es_es.zip') && !file.includes('jarloc-backups') && !failed) { failed = true; throw new Error('Disk full'); } } });
    await fs.mkdir(path.join(f.game, 'resourcepacks')); await fs.writeFile(path.join(f.game, 'resourcepacks/jarloc-es_es.zip'), 'prior');
    const plan = await inspectPrismInstance(f.root, { resources: true });
    await assert.rejects(installPrismResourcePack(plan, await createPrismResourcePack(await source(), translations, 'es', '1.21.1'), { gameClosed: true }), /se restauraron/);
    assert.equal(await fs.readFile(path.join(f.game, 'resourcepacks/jarloc-es_es.zip'), 'utf8'), 'prior');
});
