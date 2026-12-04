import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Buffer } from 'node:buffer';
import JSZip from 'jszip';
import { directoryHandle } from './helpers/directoryHandle.js';
import { CLIENT, FABRIC_CLIENT, FABRIC_CLIENTS, NEOFORGE_CLIENT, inspectPrismInstance, installPrismTranslation, sha256, validatePrismMapping } from '../src/core/prism/install.js';
import { generateMappingJson } from '../src/core/exporters/mappingExporter.js';

const client = new Uint8Array(await fs.readFile('public/jarloc/' + CLIENT.name));
const mapping = { meta: { target_lang: 'es_es' }, mappings: { quest: 'Hola %s' }, quest_mappings: { 'Hello %s': 'Hola %s' } };
const lab = path.join(tmpdir(), 'jarloc-prism-install-tests');
async function fixture(t, { minecraft = '1.20.1', loader = 'net.minecraftforge', loaderVersion, quests = '2001.4.22', faults = {} } = {}) {
    await fs.mkdir(lab, { recursive: true });
    const folder = await fs.mkdtemp(path.join(lab, 'instance-'));
    t.after(async () => { assert.equal(path.dirname(path.resolve(folder)), path.resolve(lab)); await fs.rm(folder, { recursive: true, force: true }); });
    const game = path.join(folder, 'minecraft');
    await fs.mkdir(path.join(game, 'mods'), { recursive: true });
    await fs.mkdir(path.join(game, 'config', 'jarloc'), { recursive: true });
    await fs.mkdir(path.join(game, 'saves', 'Original'), { recursive: true });
    await fs.writeFile(path.join(game, 'saves', 'Original', 'level.dat'), 'SAVE MUST STAY IDENTICAL');
    await fs.writeFile(path.join(folder, 'mmc-pack.json'), JSON.stringify({ components: [{ uid: 'net.minecraft', version: minecraft }, { uid: loader, version: loaderVersion || (loader === 'net.fabricmc.fabric-loader' ? '0.14.24' : '47.4.10') }] }));
    for (const [id, version] of [['ftbquests', quests], ['ftblibrary', '2001.2.13'], ['ftbteams', '2001.3.2'], ['architectury', '9.2.14']]) if (version) {
        const zip = loader === 'net.fabricmc.fabric-loader'
            ? new JSZip().file('fabric.mod.json', JSON.stringify({ schemaVersion: 1, id, version }))
            : new JSZip().file(loader === 'net.neoforged' ? 'META-INF/neoforge.mods.toml' : 'META-INF/mods.toml', `[[mods]]\nmodId="${id}"\nversion="${version}"`);
        await fs.writeFile(path.join(game, 'mods', id + '.jar'), await zip.generateAsync({ type: 'uint8array' }));
    }
    const root = directoryHandle(folder, faults);
    return { root, folder, game, inspect: () => inspectPrismInstance(root, { quests: true }) };
}

test('Prism selects the native-verified Fabric client and rejects a Forge client or duplicate IDs', async t => {
    const f = await fixture(t, { loader: 'net.fabricmc.fabric-loader', quests: '2001.1.7' });
    const fabricBytes = new Uint8Array(await fs.readFile('public/jarloc/' + FABRIC_CLIENT.name));
    assert.equal(await sha256(fabricBytes), FABRIC_CLIENT.sha256);
    const plan = await f.inspect();
    assert.equal(plan.clientBuild.url, FABRIC_CLIENT.url);
    await assert.rejects(installPrismTranslation(plan, mapping, client, { gameClosed: true }), /cargador/);
    await installPrismTranslation(plan, mapping, fabricBytes, { gameClosed: true });
    assert.equal(await fs.readFile(path.join(f.game, 'saves/Original/level.dat'), 'utf8'), 'SAVE MUST STAY IDENTICAL');
    await fs.writeFile(path.join(f.game, 'mods/renamed.jar'), fabricBytes);
    await assert.rejects(f.inspect(), /más de un/);
    const wrong = await fixture(t, { loader: 'net.fabricmc.fabric-loader', quests: '2001.1.7' });
    await fs.writeFile(path.join(wrong.game, 'mods/foreign-client.jar'), client);
    await assert.rejects(wrong.inspect(), /otro cargador/);
});

test('Prism rejects unverified Fabric quest versions, old loaders and mixed loaders', async t => {
    for (const opts of [{ quests: '2001.4.22' }, { quests: '2001.1.6' }, { loaderVersion: '0.14.23' }, { minecraft: '1.21.1' }]) {
        const f = await fixture(t, { loader: 'net.fabricmc.fabric-loader', quests: '2001.1.7', ...opts });
        await assert.rejects(f.inspect());
    }
    const mixed = await fixture(t, { loader: 'net.fabricmc.fabric-loader', quests: '2001.1.7' });
    const file = path.join(mixed.folder, 'mmc-pack.json');
    const pack = JSON.parse(await fs.readFile(file));
    pack.components.push({ uid: 'net.minecraftforge', version: '47.4.10' });
    await fs.writeFile(file, JSON.stringify(pack));
    await assert.rejects(mixed.inspect());
});

test('Prism Fabric 1.21.1 chooses its own client and rejects a 1.20.1 binary', async t => {
    const f = await fixture(t, { minecraft: '1.21.1', loader: 'net.fabricmc.fabric-loader', loaderVersion: '0.16.10', quests: '2101.1.36' });
    const plan = await f.inspect();
    const build = FABRIC_CLIENTS['1.21.1'];
    const data = new Uint8Array(await fs.readFile('public/jarloc/' + build.name));
    assert.equal(plan.clientBuild.name, build.name);
    assert.equal(await sha256(data), build.sha256);
    await assert.rejects(installPrismTranslation(plan, mapping, new Uint8Array(await fs.readFile('public/jarloc/' + FABRIC_CLIENT.name)), { gameClosed: true }), /cargador/);
    await installPrismTranslation(plan, mapping, data, { gameClosed: true });
    const old = await fixture(t, { minecraft: '1.21.1', loader: 'net.fabricmc.fabric-loader', loaderVersion: '0.16.9', quests: '2101.1.36' });
    await assert.rejects(old.inspect());
});

test('Prism NeoForge chooses its own binary, backs up replacements and rejects cross-loader clients', async t => {
    const options = { minecraft: '1.21.1', loader: 'net.neoforged', loaderVersion: '21.1.200', quests: '2101.1.36' };
    const f = await fixture(t, options);
    const data = new Uint8Array(await fs.readFile('public/jarloc/' + NEOFORGE_CLIENT.name));
    assert.equal(await sha256(data), NEOFORGE_CLIENT.sha256);
    const plan = await f.inspect();
    assert.equal(plan.neoforge, '21.1.200');
    assert.equal(plan.clientBuild.name, NEOFORGE_CLIENT.name);
    await assert.rejects(installPrismTranslation(plan, mapping, client, { gameClosed: true }), /cargador/);
    await installPrismTranslation(plan, mapping, data, { gameClosed: true });
    const replacement = await installPrismTranslation(await f.inspect(), mapping, data, { gameClosed: true });
    assert.deepEqual(await fs.readFile(path.join(f.game, replacement.backupPath, 'mods', NEOFORGE_CLIENT.name)), Buffer.from(data));
    assert.equal(await fs.readFile(path.join(f.game, 'saves/Original/level.dat'), 'utf8'), 'SAVE MUST STAY IDENTICAL');
    await fs.writeFile(path.join(f.game, 'mods/duplicate.jar'), data);
    await assert.rejects(f.inspect(), /más de un/);
    const foreign = await fixture(t);
    await fs.writeFile(path.join(foreign.game, 'mods/renamed.jar'), data);
    await assert.rejects(foreign.inspect(), /otro cargador/);
    const wrong = await fixture(t, options);
    await fs.writeFile(path.join(wrong.game, 'mods/renamed.jar'), client);
    await assert.rejects(wrong.inspect(), /otro cargador/);
});

test('Prism NeoForge rejects unverified Minecraft, loader, quests and mixed loaders', async t => {
    const options = { minecraft: '1.21.1', loader: 'net.neoforged', loaderVersion: '21.1.200', quests: '2101.1.36' };
    for (const delta of [{ minecraft: '1.20.1' }, { loaderVersion: '21.1.199' }, { loaderVersion: '21.1.259' }, { quests: '2101.1.35' }]) {
        await assert.rejects((await fixture(t, { ...options, ...delta })).inspect());
    }
    const mixed = await fixture(t, options);
    const file = path.join(mixed.folder, 'mmc-pack.json');
    const pack = JSON.parse(await fs.readFile(file));
    pack.components.push({ uid: 'net.minecraftforge', version: '47.4.10' });
    await fs.writeFile(file, JSON.stringify(pack));
    await assert.rejects(mixed.inspect());
});

test('Prism installs the verified client, backs up previous bytes and never changes saves', async t => {
    assert.equal(await sha256(client), CLIENT.sha256);
    const f = await fixture(t);
    await fs.writeFile(path.join(f.game, 'mods', 'renamed-client.jar'), client);
    const previous = '{"old":"mapping"}';
    await fs.writeFile(path.join(f.game, 'config/jarloc/jarloc-mapping.json'), previous);
    const plan = await f.inspect();
    const result = await installPrismTranslation(plan, mapping, client, { gameClosed: true });
    assert.equal(plan.clientName, 'renamed-client.jar');
    assert.equal(await fs.readFile(path.join(f.game, result.backupPath, 'config/jarloc/jarloc-mapping.json'), 'utf8'), previous);
    assert.deepEqual(await fs.readFile(path.join(f.game, result.backupPath, 'mods/renamed-client.jar')), await fs.readFile(path.join(f.game, 'mods/renamed-client.jar')));
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.game, 'config/jarloc/jarloc-mapping.json'), 'utf8')), mapping);
    assert.equal(await fs.readFile(path.join(f.game, 'saves/Original/level.dat'), 'utf8'), 'SAVE MUST STAY IDENTICAL');
    assert.ok(!(await fs.readdir(path.join(f.game, 'mods'))).includes(CLIENT.name));
});

test('Prism rejects incompatible loaders, missing quests and untested quest versions before writing', async t => {
    for (const options of [{ minecraft: '1.21.1' }, { loader: 'net.neoforged' }, { quests: null }, { quests: '2001.4.21' }]) {
        const f = await fixture(t, options);
        await assert.rejects(f.inspect());
        await assert.rejects(fs.access(path.join(f.game, 'jarloc-backups')));
    }
});

test('Prism detects duplicate JarLoc mod IDs even with unrelated filenames', async t => {
    const f = await fixture(t);
    for (const name of ['first.jar', 'other.jar']) await fs.writeFile(path.join(f.game, 'mods', name), client);
    await assert.rejects(f.inspect(), /más de un mod JarLoc/);
});

test('Prism accepts the FTB Quests version verified with Island Adventure', async t => {
    const f = await fixture(t, { quests: '2001.4.18' });
    const plan = await f.inspect();
    const result = await installPrismTranslation(plan, mapping, client, { gameClosed: true });
    assert.ok(result.files.includes('config/jarloc/jarloc-mapping.json'));
});

test('Prism refuses stale plans, invalid mappings, a modified client or an open game', async t => {
    const f = await fixture(t);
    const plan = await f.inspect();
    await assert.rejects(installPrismTranslation(plan, mapping, client), /Cerrá Minecraft/);
    await assert.rejects(installPrismTranslation(plan, mapping, new Uint8Array([1]), { gameClosed: true }), /versión comprobada/);
    await assert.rejects(installPrismTranslation(plan, { ...mapping, mappings: { bad: {} } }, client, { gameClosed: true }), /no válidos/);
    await fs.writeFile(path.join(f.game, 'config/jarloc/jarloc-mapping.json'), 'changed meanwhile');
    await assert.rejects(installPrismTranslation(plan, mapping, client, { gameClosed: true }), /instancia cambió/);
    await assert.rejects(fs.access(path.join(f.game, 'jarloc-backups')));
});

test('Prism rolls back both existing files when writing the mapping fails', async t => {
    let failed = false;
    const f = await fixture(t, { faults: { write: async target => {
        if (!target.includes('jarloc-backups') && target.endsWith('jarloc-mapping.json') && !failed) { failed = true; throw new Error('Disk unavailable'); }
    } } });
    const previous = '{"previous":true}';
    await fs.writeFile(path.join(f.game, 'mods', CLIENT.name), client);
    await fs.writeFile(path.join(f.game, 'config/jarloc/jarloc-mapping.json'), previous);
    const result = installPrismTranslation(await f.inspect(), mapping, client, { gameClosed: true });
    await assert.rejects(result, /se restauraron los archivos anteriores/);
    assert.equal(await fs.readFile(path.join(f.game, 'config/jarloc/jarloc-mapping.json'), 'utf8'), previous);
    assert.equal(await sha256(await fs.readFile(path.join(f.game, 'mods', CLIENT.name))), CLIENT.sha256);
});

test('Prism removes newly created files on failure and never installs without a verified backup', async t => {
    let failed = false;
    const f = await fixture(t, { faults: { write: async target => {
        if (!target.includes('jarloc-backups') && target.endsWith('jarloc-mapping.json') && !failed) { failed = true; throw new Error('Write failed'); }
    } } });
    await assert.rejects(installPrismTranslation(await f.inspect(), mapping, client, { gameClosed: true }), /se restauraron/);
    await assert.rejects(fs.access(path.join(f.game, 'mods', CLIENT.name)));
    await assert.rejects(fs.access(path.join(f.game, 'config/jarloc/jarloc-mapping.json')));
    const backupFailure = await fixture(t, { faults: { write: async target => { if (target.includes('jarloc-backups')) throw new Error('Backup failed'); } } });
    await assert.rejects(installPrismTranslation(await backupFailure.inspect(), mapping, client, { gameClosed: true }), /Backup failed/);
    await assert.rejects(fs.access(path.join(backupFailure.game, 'mods', CLIENT.name)));
});

test('generateMappingJson normalizes short language codes and satisfies validatePrismMapping for es', () => {
    const esMapping = generateMappingJson({ q: { a: 'Hola' } }, 'es');
    assert.equal(esMapping.meta.target_lang, 'es_es');
    assert.doesNotThrow(() => validatePrismMapping(esMapping));

    const frMapping = generateMappingJson({ q: { a: 'Bonjour' } }, 'fr');
    assert.equal(frMapping.meta.target_lang, 'fr_fr');
});
