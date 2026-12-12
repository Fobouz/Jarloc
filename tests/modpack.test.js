import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { languagePaths, translateModLanguages, combineResourcePacks, localeFor, selectBatchResourcePaths } from '../src/core/processors/modpackLanguages.js';
import { processModpack, processFolderModpack, normalizeLegacyQuestPath } from '../src/core/processors/modpackProcessor.js';

const jsonFile = (zip, path, value) => zip.file(path, JSON.stringify(value));
const read = async (zip, path) => JSON.parse(await zip.file(path).async('string'));
const fakeTranslate = async input => Object.fromEntries(Object.entries(input).map(([key, value]) => [key, `ES ${value}`]));
const archive = zip => zip.generateAsync({ type: 'uint8array' });

test('combined pack targets the selected Minecraft version and rejects unknown formats', async () => {
    assert.equal((await read(await combineResourcePacks([], [], '1.21.1'), 'pack.mcmeta')).pack.pack_format, 34);
    assert.equal((await read(await combineResourcePacks([]), 'pack.mcmeta')).pack.pack_format, 15);
    await assert.rejects(combineResourcePacks([], [], 'future'), /no soportada/);
});

test('all namespaces are translated and existing translations stay scoped to their file', async () => {
    const zip = new JSZip();
    jsonFile(zip, 'assets/one/lang/en_us.json', { same: 'One', new: 'Slot %1$s §a' });
    jsonFile(zip, 'assets/one/lang/es_es.json', { same: 'Uno' });
    jsonFile(zip, 'assets/two/lang/en_us.json', { same: 'Two' });
    jsonFile(zip, 'assets/two/lang/es_es.json', { other: 'Otro' });
    jsonFile(zip, 'assets/two/lang/fr_fr.json', { same: 'Deux' });
    let count = 0;
    const result = await translateModLanguages(zip, 'es', async request => { count++; return fakeTranslate(request); }, {}, async () => {}, async () => {}, { reuseExisting: true });
    assert.equal(result.files, 2);
    assert.equal(count, 2);
    assert.deepEqual(await read(result.zip, 'assets/one/lang/es_es.json'), { same: 'Uno', new: 'ES Slot %1$s §a' });
    assert.deepEqual(await read(result.zip, 'assets/two/lang/es_es.json'), { other: 'Otro', same: 'ES Two' });
    assert.equal(languagePaths(zip).length, 2);
});

test('retry reuses completed chunks without publishing partial files', async () => {
    const zip = jsonFile(new JSZip(), 'assets/one/lang/en_us.json', Object.fromEntries(Array.from({ length: 61 }, (_, n) => [`k${n}`, `Text ${n}`])));
    const checkpoint = {};
    let calls = 0;
    await assert.rejects(translateModLanguages(zip, 'es', async value => {
        if (++calls === 2) throw new Error('429');
        return fakeTranslate(value);
    }, checkpoint), /429/);
    assert.equal(Object.keys(checkpoint['assets/one/lang/en_us.json']).length, 25);
    let retriedKeys = 0;
    const result = await translateModLanguages(zip, 'es', async value => { retriedKeys += Object.keys(value).length; return fakeTranslate(value); }, checkpoint);
    assert.equal(retriedKeys, 36);
    assert.equal(Object.keys(await read(result.zip, 'assets/one/lang/es_es.json')).length, 61);
});

test('invalid AI keys, types and lost variables cannot enter the checkpoint', async () => {
    const zip = jsonFile(new JSZip(), 'assets/one/lang/en_us.json', { text: 'Slot %s' });
    for (const response of [{}, { text: 'Hola', extra: 'X' }, { text: 5 }, { text: 'Hola' }, { text: '[[VAR_0]] [[VAR_0]]' }, { text: '[[VAR_0]] %s' }]) {
        const checkpoint = {};
        await assert.rejects(translateModLanguages(zip, 'es', async () => response, checkpoint), /PAUSE_REQUESTED/);
        assert.equal(Object.keys(checkpoint['assets/one/lang/en_us.json']).length, 0);
    }
});

test('200 mods produce one readable Minecraft 1.20.1 resource pack with 400 language files', async () => {
    const results = [];
    for (let mod = 0; mod < 200; mod++) {
        const source = new JSZip();
        for (const part of ['main', 'extra']) jsonFile(source, `assets/mod${mod}_${part}/lang/en_us.json`, { item: `Item ${mod}`, tooltip: 'Power %s' });
        const result = await translateModLanguages(source, 'es', fakeTranslate);
        results.push(await archive(result.zip));
    }
    const combined = await combineResourcePacks(results);
    const reopened = await JSZip.loadAsync(await archive(combined));
    assert.equal(Object.values(reopened.files).filter(file => !file.dir && file.name.endsWith('.json')).length, 400);
    assert.equal((await read(reopened, 'pack.mcmeta')).pack.pack_format, 15);
    assert.equal((await read(reopened, 'assets/mod199_extra/lang/es_es.json')).tooltip, 'ES Power %s');
    assert.equal(Object.keys(reopened.files).some(path => path.endsWith('.zip')), false);
});

test('shared namespace keys merge; conflicts across mods fail explicitly', async () => {
    const a = jsonFile(new JSZip(), 'assets/shared/lang/es_es.json', { a: 'Uno' });
    const b = jsonFile(new JSZip(), 'assets/shared/lang/es_es.json', { b: 'Dos' });
    const base = jsonFile(new JSZip(), 'assets/shared/lang/es_es.json', { a: 'Viejo', base: 'Base' }).file('pack.png', 'image');
    const result = await combineResourcePacks([await archive(a), await archive(b)], [await archive(base)]);
    assert.deepEqual(await read(result, 'assets/shared/lang/es_es.json'), { a: 'Uno', base: 'Base', b: 'Dos' });
    assert.ok(result.file('pack.png'));
    jsonFile(b, 'assets/shared/lang/es_es.json', { a: 'Distinto' });
    await assert.rejects(combineResourcePacks([await archive(a), await archive(b)]), /Conflicto/);
});

test('legacy lang files keep their format and default English locale is en_us', async () => {
    const source = new JSZip().file('assets/old/lang/en_us.lang', 'item=Item\ntooltip=Power %s');
    const result = await translateModLanguages(source, 'zh', fakeTranslate);
    assert.equal(await result.zip.file('assets/old/lang/zh_cn.lang').async('string'), 'item=ES Item\ntooltip=ES Power %s');
    assert.equal(localeFor('en'), 'en_us');
    await assert.rejects(translateModLanguages(source, '../oops', fakeTranslate), /Idioma/);
});

test('a stop between chunks keeps completed work available to resume', async () => {
    const source = jsonFile(new JSZip(), 'assets/one/lang/en_us.json', Object.fromEntries(Array.from({ length: 30 }, (_, n) => [`k${n}`, 'Value'])));
    const checkpoint = {};
    let boundaries = 0;
    await assert.rejects(translateModLanguages(source, 'es', fakeTranslate, checkpoint, async () => { if (++boundaries === 2) throw new Error('BATCH_STOPPED'); }), /BATCH_STOPPED/);
    assert.equal(Object.keys(checkpoint['assets/one/lang/en_us.json']).length, 25);
});

test('included locales require opt-in while validated checkpoints resume by default', async () => {
    const zip = jsonFile(new JSZip(), 'assets/one/lang/en_us.json', { same: 'One %s' });
    jsonFile(zip, 'assets/one/lang/es_es.json', { same: 'Old %s' });
    const result = await translateModLanguages(zip, 'es_es', fakeTranslate);
    assert.equal((await read(result.zip, 'assets/one/lang/es_es.json')).same, 'ES One %s');
    await assert.rejects(translateModLanguages(zip, 'es', fakeTranslate, { 'assets/one/lang/en_us.json': { same: 'Lost variable' } }), /variables/);
});

test('language export preserves special own keys, empty strings and literal protected markers', async () => {
    const source = JSON.parse('{"__proto__":"Hello %s","empty":"","literal":"[[VAR_0]]"}');
    const zip = jsonFile(new JSZip(), 'assets/one/lang/en_us.json', source);
    const output = await translateModLanguages(zip, 'es', async value => value);
    assert.deepEqual(await read(output.zip, 'assets/one/lang/es_es.json'), source);
});

test('invalid included strings are diagnosed individually and recovered or translated without losing valid strings', async () => {
    const path = 'assets/test/lang/en_us.json';
    const zip = jsonFile(new JSZip(), path, { a: 'Slot %s', b: 'Power %d', c: 'Keep' });
    jsonFile(zip, 'assets/test/lang/es_es.json', { a: 'Ranura', b: 'Potencia', c: 'Conservar', extra: 'Extra' });
    const ignored = [];
    const requested = [];
    const result = await translateModLanguages(zip, 'es', async request => {
        requested.push(Object.keys(request));
        return { b: 'Potencia %d' };
    }, { [path]: { a: 'Ranura %s' } }, undefined, undefined, { reuseExisting: true, onIgnoredExisting: item => ignored.push(item) });
    assert.deepEqual(requested, [['b']]);
    assert.deepEqual(ignored.map(item => item.key), ['a', 'b']);
    assert.equal(result.ignoredExisting, 2);
    assert.deepEqual(await read(result.zip, 'assets/test/lang/es_es.json'), { a: 'Ranura %s', b: 'Potencia %d', c: 'Conservar', extra: 'Extra' });
    assert.equal((await read(zip, 'assets/test/lang/es_es.json')).a, 'Ranura');
});

test('empty AI translation for non-empty key fails with PAUSE_REQUESTED and stays out of checkpoint', async () => {
    const zip = jsonFile(new JSZip(), 'assets/one/lang/en_us.json', { menu: 'Play' });
    const checkpoint = {};
    await assert.rejects(translateModLanguages(zip, 'es', async () => ({ menu: '' }), checkpoint), /PAUSE_REQUESTED/);
    assert.equal(Object.keys(checkpoint['assets/one/lang/en_us.json']).length, 0);
});

test('reuseExisting rejects broken percent escapes and altered line breaks and requests retranslation', async () => {
    const zip = jsonFile(new JSZip(), 'assets/one/lang/en_us.json', { pct: 'Chance 50%%', multi: 'Line 1\nLine 2', ok: 'Keep' });
    jsonFile(zip, 'assets/one/lang/es_es.json', { pct: 'Probabilidad 50%', multi: 'Línea 1 Línea 2', ok: 'Conservar' });
    const ignored = [];
    const requested = [];
    const result = await translateModLanguages(zip, 'es', async request => {
        requested.push(Object.keys(request).sort());
        return { pct: 'Probabilidad 50%%', multi: 'Línea 1\nLínea 2' };
    }, {}, undefined, undefined, { reuseExisting: true, onIgnoredExisting: item => ignored.push(item) });
    assert.deepEqual(requested, [['multi', 'pct']]);
    assert.deepEqual(ignored.map(item => item.key).sort(), ['multi', 'pct']);
    assert.deepEqual(await read(result.zip, 'assets/one/lang/es_es.json'), { pct: 'Probabilidad 50%%', multi: 'Línea 1\nLínea 2', ok: 'Conservar' });
});

test('translateModLanguages discards only instruction-contaminated checkpoint entries and keeps valid ones intact', async () => {
    const path = 'assets/etf/lang/en_us.json';
    const zip = jsonFile(new JSZip(), path, { clean: 'Clean text', dirty: 'Tooltip %s' });
    const checkpoint = {
        [path]: {
            clean: 'Texto limpio',
            dirty: 'Solo devuelve el texto traducido. Descripción %s'
        }
    };
    const ignored = [];
    const offline = await translateModLanguages(zip, 'es', async () => { throw new Error('Sin proveedor'); }, checkpoint, undefined, undefined, {
        unitCheckpoints: true,
        continueOnTranslationError: true,
        onIgnoredSaved: item => ignored.push(item)
    });
    assert.deepEqual(ignored.map(item => item.key), ['dirty']);
    assert.equal(offline.reused, 1);
    assert.equal(offline.pending.length, 1);
    assert.equal(offline.pending[0].key, 'dirty');
    assert.deepEqual(await read(offline.zip, 'assets/etf/lang/es_es.json'), { clean: 'Texto limpio', dirty: 'Tooltip %s' });
});

test('translateModLanguages keeps salvaged API keys in pending out of checkpoints and retries them alone on resume', async () => {
    const path = 'assets/toxic/lang/en_us.json';
    const zip = jsonFile(new JSZip(), path, { good: 'Hello sword', bad: 'Line 1\nLine 2' });
    const checkpoint = {};
    const requested = [];

    const first = await translateModLanguages(zip, 'es', async (request, _path, _accept, chunkMeta) => {
        requested.push(Object.keys(request).sort());
        chunkMeta.reportFallback('bad', 'Formato o saltos de línea alterados por el proveedor; original conservado');
        return { good: 'Hola sword', bad: request.bad };
    }, checkpoint);

    assert.equal(first.translated, 1);
    assert.equal(first.pending.length, 1);
    assert.equal(first.pending[0].key, 'bad');
    assert.equal(checkpoint[path].good, 'Hola sword');
    assert.equal(Object.hasOwn(checkpoint[path], 'bad'), false);
    assert.deepEqual(await read(first.zip, 'assets/toxic/lang/es_es.json'), { good: 'Hola sword', bad: 'Line 1\nLine 2' });

    const resumed = await translateModLanguages(zip, 'es', async request => {
        requested.push(Object.keys(request).sort());
        return { bad: 'Línea 1\nLínea 2' };
    }, checkpoint);

    assert.deepEqual(requested, [['bad', 'good'], ['bad']]);
    assert.equal(resumed.reused, 1);
    assert.equal(resumed.translated, 1);
    assert.equal(resumed.pending.length, 0);
    assert.deepEqual(await read(resumed.zip, 'assets/toxic/lang/es_es.json'), { good: 'Hola sword', bad: 'Línea 1\nLínea 2' });
});

test('selectBatchResourcePaths picks one deterministic source per group and warns when non-en_us locales are omitted', () => {
    const { selected, warnings } = selectBatchResourcePaths([
        'assets/demo/lang/fr_fr.json',
        'assets/demo/lang/de_de.json',
        'assets/demo/patchouli_books/guide/fr_fr/entries/a.json',
        'assets/demo/patchouli_books/guide/de_de/entries/a.json',
        'assets/demo/patchouli_books/guide/book.json',
        'config/demo.toml'
    ]);
    assert.deepEqual(selected, [
        'assets/demo/lang/de_de.json',
        'assets/demo/patchouli_books/guide/de_de/entries/a.json',
        'config/demo.toml'
    ]);
    assert.equal(warnings.length, 2);
    assert.match(warnings[0], /de_de\.json/);
    assert.match(warnings[0], /fr_fr\.json/);
    assert.match(warnings[1], /de_de\/entries\/a\.json/);
    assert.match(warnings[1], /fr_fr\/entries\/a\.json/);
});

test('legacy FTB quest paths normalize to config/ftbquests/... and reject collisions or traversal', async () => {
    assert.equal(normalizeLegacyQuestPath('overrides/config/ftbquests/quests/chapters/start.snbt'), 'config/ftbquests/quests/chapters/start.snbt');
    assert.equal(normalizeLegacyQuestPath('Demo\\config\\ftbquests\\quests\\chapters\\start.snbt'), 'config/ftbquests/quests/chapters/start.snbt');
    assert.equal(normalizeLegacyQuestPath('ftbquests/quests/chapters/start.snbt'), 'config/ftbquests/quests/chapters/start.snbt');
    assert.equal(normalizeLegacyQuestPath('Demo/ftbquests/quests/chapters/start.snbt'), 'config/ftbquests/quests/chapters/start.snbt');
    for (const invalid of ['', '/config/ftbquests/quests/chapters/start.snbt', 'overrides/../config/ftbquests/quests/chapters/start.snbt', 'config//ftbquests/quests/chapters/start.snbt', './ftbquests/quests/chapters/start.snbt']) {
        assert.throws(() => normalizeLegacyQuestPath(invalid));
    }

    const snbt = '{ id: "1234567890ABCDEF", title: "Start Chapter", quests: [{ id: "ABCDEF0123456789", title: "First Quest", description: ["Hello"] }] }';
    const zip = new JSZip().file('overrides/config/ftbquests/quests/chapters/start.snbt', snbt);
    const modpackResult = await processModpack(await archive(zip));
    assert.equal(modpackResult.count, 1);
    assert.ok(modpackResult.overridesZip.file('config/ftbquests/quests/chapters/start.snbt'));
    assert.equal(modpackResult.overridesZip.file('overrides/config/ftbquests/quests/chapters/start.snbt'), null);

    const folderResult = await processFolderModpack([{
        name: 'start.snbt',
        relativePath: 'Demo/config/ftbquests/quests/chapters/start.snbt',
        file: { text: async () => snbt }
    }]);
    assert.equal(folderResult.count, 1);
    assert.ok(folderResult.overridesZip.file('config/ftbquests/quests/chapters/start.snbt'));
    assert.equal(folderResult.overridesZip.file('Demo/config/ftbquests/quests/chapters/start.snbt'), null);

    const collidingZip = new JSZip()
        .file('overrides/config/ftbquests/quests/chapters/start.snbt', snbt)
        .file('pack/config/ftbquests/quests/chapters/start.snbt', snbt);
    await assert.rejects(processModpack(await archive(collidingZip)), /Conflicto/);
    await assert.rejects(processFolderModpack([
        { name: 'start.snbt', relativePath: 'Demo/config/ftbquests/quests/chapters/start.snbt', file: { text: async () => snbt } },
        { name: 'start.snbt', relativePath: 'ftbquests/quests/chapters/start.snbt', file: { text: async () => snbt } }
    ]), /Conflicto/);
});

test('combineResourcePacks supports last-wins for Patchouli collisions while keeping strict conflicts for error mode and lang', async () => {
    const patchouliPath = 'assets/demo/patchouli_books/guide/es_es/entries/intro.json';
    const first = jsonFile(new JSZip(), patchouliPath, { name: 'First' });
    const second = jsonFile(new JSZip(), patchouliPath, { name: 'Second' });

    await assert.rejects(combineResourcePacks([await archive(first), await archive(second)]), /Conflicto/);

    const collisions = [];
    const combined = await combineResourcePacks(
        [await archive(first), await archive(second)],
        [],
        '1.20.1',
        {
            patchouliConflictPolicy: 'last-wins',
            onPatchouliConflict: info => collisions.push(info)
        }
    );
    assert.deepEqual(collisions, [{ path: patchouliPath }]);
    assert.deepEqual(await read(combined, patchouliPath), { name: 'Second' });

    const langA = jsonFile(new JSZip(), 'assets/demo/lang/es_es.json', { key: 'Uno', sharedOnlyA: 'A' });
    const langB = jsonFile(new JSZip(), 'assets/demo/lang/es_es.json', { key: 'Dos', sharedOnlyB: 'B' });
    await assert.rejects(
        combineResourcePacks([await archive(langA), await archive(langB)], [], '1.20.1', { patchouliConflictPolicy: 'last-wins' }),
        /Conflicto/
    );

    const langCollisions = [];
    const combinedLang = await combineResourcePacks(
        [await archive(langA), await archive(langB)],
        [],
        '1.21.1',
        {
            langConflictPolicy: 'last-wins',
            onLangConflict: info => langCollisions.push(info)
        }
    );
    assert.deepEqual(langCollisions, [{ path: 'assets/demo/lang/es_es.json', key: 'key', previous: 'Uno', next: 'Dos' }]);
    assert.deepEqual(await read(combinedLang, 'assets/demo/lang/es_es.json'), { key: 'Dos', sharedOnlyA: 'A', sharedOnlyB: 'B' });
    assert.equal((await read(combinedLang, 'pack.mcmeta')).pack.pack_format, 34);
});
