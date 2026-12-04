import JSZip from 'jszip';
import { parseToml } from '../parsers/tomlParser.js';
import { localeFor } from '../locales.js';
import { RESOURCE_FORMATS } from '../exporters/prismResourcePack.js';
import { parseFabricMetadata } from '../parsers/fabricMetadata.js';
import { isTranslatedGuideMEPath, extractGuideMEStrings } from '../processors/guideME.js';

export const CLIENT = {
    name: 'Jarloc-forge-1.0.0.jar',
    url: '/jarloc/Jarloc-forge-1.0.0.jar',
    sha256: '688c3e15ebdc1b8f2148754dca1ef50fabcc17ad9c1d3d7bd03dfb7cb29cdc38'
};
export const QUEST_VERSIONS = ['2001.4.18', '2001.4.22'];
export const NEOFORGE_CLIENT = {
    name: 'Jarloc-neoforge-1.21.1-1.0.0.jar',
    url: '/jarloc/Jarloc-neoforge-1.21.1-1.0.0.jar',
    sha256: '59adaeb49d4c691e078b87007cf9c4d525ff6cb4d681d55c861701ef8992d455',
    loaders: ['21.1.200'], quests: ['2101.1.36']
};
export const FABRIC_CLIENT = {
    name: 'Jarloc-fabric-1.20.1-1.0.0.jar',
    url: '/jarloc/Jarloc-fabric-1.20.1-1.0.0.jar',
    sha256: 'b62fd578c84a599222655f42ddeeaffb08ffec6627974b62f67f73524ef8763f'
};
export const FABRIC_QUEST_VERSIONS = ['2001.1.7'];
export const FABRIC_CLIENTS = {
    '1.20.1': { ...FABRIC_CLIENT, minimumLoader: '0.14.24', quests: FABRIC_QUEST_VERSIONS },
    '1.21.1': {
        name: 'Jarloc-fabric-1.21.1-1.0.0.jar',
        url: '/jarloc/Jarloc-fabric-1.21.1-1.0.0.jar',
        sha256: '8451b465117c5d6843db1e3b88db24b054903669281b2e44390a2b8eabae248a',
        minimumLoader: '0.16.10', quests: ['2101.1.36']
    }
};
function loaderAtLeast(version, minimum) {
    if (!/^\d+\.\d+\.\d+$/.test(version || '') || !minimum) return false;
    const parts = version.split('.').map(Number), required = minimum.split('.').map(Number);
    for (let i = 0; i < parts.length; i++) if (parts[i] !== required[i]) return parts[i] > required[i];
    return true;
}
const mappingPath = 'config/jarloc/jarloc-mapping.json';
const bytes = text => new TextEncoder().encode(text);
const text = data => new TextDecoder().decode(data);
export async function sha256(data) {
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function directory(root, path, create = false) {
    let current = root;
    for (const part of path.split('/').filter(Boolean)) {
        if (['.', '..'].includes(part) || part.includes('\\')) throw new Error('Ruta de instalación no válida.');
        current = await current.getDirectoryHandle(part, { create });
    }
    return current;
}
async function read(root, path) {
    const parts = path.split('/');
    const name = parts.pop();
    try {
        const parent = await directory(root, parts.join('/'));
        return new Uint8Array(await (await (await parent.getFileHandle(name)).getFile()).arrayBuffer());
    } catch (error) { if (error.name === 'NotFoundError') return null; throw error; }
}
async function write(root, path, data) {
    const parts = path.split('/');
    const name = parts.pop();
    const parent = await directory(root, parts.join('/'), true);
    const handle = await parent.getFileHandle(name, { create: true });
    const stream = await handle.createWritable();
    try { await stream.write(data); await stream.close(); }
    catch (error) { await stream.abort().catch(() => {}); throw error; }
    if (await sha256(await read(root, path)) !== await sha256(data)) throw new Error(`No se pudo verificar ${path}.`);
}
async function remove(root, path) {
    const parts = path.split('/');
    const name = parts.pop();
    const parent = await directory(root, parts.join('/'));
    try { await parent.removeEntry(name); }
    catch (error) { if (error.name !== 'NotFoundError') throw error; }
}

export function validatePrismMapping(mapping) {
    if (mapping?.meta?.target_lang !== 'es_es' || !mapping.mappings || Array.isArray(mapping.mappings)) throw new Error('Preparar para Prism requiere una traducción al Español (España).');
    for (const values of [mapping.mappings, mapping.quest_mappings || {}]) {
        if (!values || typeof values !== 'object' || Array.isArray(values) || Object.values(values).some(value => typeof value !== 'string')) throw new Error('Las traducciones contienen valores no válidos.');
    }
    if (!Object.keys(mapping.mappings).length) throw new Error('Primero traducí un archivo.');
    return bytes(JSON.stringify(mapping, null, 2));
}

export async function inspectPrismInstance(root, { quests = false, resources = false, lang = 'es_es' } = {}) {
    const packBytes = await read(root, 'mmc-pack.json');
    if (!packBytes) throw new Error('Elegí la carpeta de la instancia de Prism, la que contiene mmc-pack.json.');
    const pack = JSON.parse(text(packBytes));
    const components = pack.components || [];
    const minecraft = components.find(component => component.uid === 'net.minecraft')?.version;
    const forge = components.find(component => component.uid === 'net.minecraftforge')?.version;
    const fabric = components.find(component => component.uid === 'net.fabricmc.fabric-loader')?.version;
    const neoforge = components.find(component => component.uid === 'net.neoforged')?.version;
    const fabricBuild = FABRIC_CLIENTS[minecraft];
    const fabricSupported = fabricBuild && loaderAtLeast(fabric, fabricBuild.minimumLoader);
    const neoforgeSupported = minecraft === '1.21.1' && NEOFORGE_CLIENT.loaders.includes(neoforge);
    const singleLoader = [forge, fabric, neoforge].filter(Boolean).length === 1;
    const supported = neoforge ? neoforgeSupported : fabric ? fabricSupported : minecraft === '1.20.1' && /^47\./.test(forge || '');
    if (resources ? !Object.hasOwn(RESOURCE_FORMATS, minecraft) : components.some(component => /quilt/i.test(component.uid)) || !singleLoader || !supported) throw new Error(resources ? 'Los paquetes de recursos admiten Minecraft 1.20.1 y 1.21.1.' : 'Las misiones requieren una combinación comprobada: Forge 47 en Minecraft 1.20.1, Fabric en Minecraft 1.20.1 o 1.21.1, o NeoForge 21.1.200 en Minecraft 1.21.1.');
    const clientBuild = neoforge ? NEOFORGE_CLIENT : fabric ? fabricBuild : CLIENT;
    let game;
    try { game = await directory(root, 'minecraft'); }
    catch (error) {
        if (error.name !== 'NotFoundError') throw error;
        try { game = await directory(root, '.minecraft'); }
        catch (failure) { if (failure.name !== 'NotFoundError') throw failure; throw new Error('La instancia no tiene carpeta minecraft o .minecraft. Inicializala una vez desde Prism.'); }
    }
    if (resources) {
        const locale = localeFor(lang);
        const resourceName = `jarloc-${locale}.zip`;
        const previousResource = await read(game, `resourcepacks/${resourceName}`);
        const fingerprint = await sha256(bytes(JSON.stringify([game.name, text(packBytes), resourceName, previousResource ? await sha256(previousResource) : null])));
        return { root, game, name: root.name, minecraft, forge, resources: true, locale, resourceName, previousResource, fingerprint };
    }
    let mods;
    try { mods = await directory(game, 'mods'); }
    catch (error) { if (error.name !== 'NotFoundError') throw error; throw new Error('No se encontró la carpeta mods de esta instancia. Inicializala e instalá FTB Quests desde Prism.'); }
    const installed = [];
    let client = null;
    for await (const [name, handle] of mods.entries()) {
        if (handle.kind !== 'file' || !name.toLowerCase().endsWith('.jar')) continue;
        const data = new Uint8Array(await (await handle.getFile()).arrayBuffer());
        let metadata;
        let wrongClientLoader = false;
        try {
            const jar = await JSZip.loadAsync(data);
            const manifest = jar.file('META-INF/mods.toml');
            const fabricManifest = jar.file('fabric.mod.json');
            const neoManifest = jar.file('META-INF/neoforge.mods.toml');
            const forgeMetadata = manifest ? parseToml(await manifest.async('string')) : {};
            const neoMetadata = neoManifest ? parseToml(await neoManifest.async('string')) : {};
            const fabricMetadata = fabricManifest ? parseFabricMetadata(await fabricManifest.async('string')) : null;
            const jarLoc = mods => mods?.some(mod => ['jarlocclient', 'jarloc-client'].includes(mod.modId));
            wrongClientLoader = (!forge && jarLoc(forgeMetadata.mods)) || (!neoforge && jarLoc(neoMetadata.mods)) || (!fabric && ['jarloc-client', 'jarlocclient'].includes(fabricMetadata?.id));
            metadata = neoforge ? neoMetadata : fabric ? { mods: fabricMetadata ? [{ modId: fabricMetadata.id, version: fabricMetadata.version }] : [] } : forgeMetadata;
        } catch { throw new Error(`No se pudo comprobar el mod ${name}. No se instaló nada.`); }
        if (wrongClientLoader) throw new Error('Hay un cliente JarLoc de otro cargador. Guardá una copia y retiralo antes de instalar.');
        for (const mod of metadata.mods || []) {
            installed.push({ name, id: mod.modId, version: mod.version });
            if (['jarlocclient', 'jarloc-client'].includes(mod.modId)) {
                if (client) throw new Error('Hay más de un mod JarLoc en esta instancia. Dejá uno solo antes de continuar.');
                client = { name, data };
            }
        }
    }
    if (quests) {
        const ftb = installed.find(mod => mod.id === 'ftbquests');
        const versions = neoforge ? NEOFORGE_CLIENT.quests : fabric ? fabricBuild.quests : QUEST_VERSIONS;
        if (!versions.includes(ftb?.version)) throw new Error(`Las misiones se comprobaron con FTB Quests ${versions.join(' o ')} para este cargador. Esta instancia necesita una de esas versiones para la instalación guiada.`);
        if (['ftblibrary', 'ftbteams', 'architectury'].some(id => !installed.some(mod => mod.id === id))) throw new Error('Faltan dependencias de FTB Quests: FTB Library, FTB Teams o Architectury.');
    }
    const clientName = client?.name || clientBuild.name;
    if (!client && await read(game, `mods/${clientName}`)) throw new Error('El nombre del archivo JarLoc ya está ocupado por otro mod.');
    const previousMapping = await read(game, mappingPath);
    const fingerprint = await sha256(bytes(JSON.stringify([game.name, text(packBytes), installed.sort((a, b) => a.name.localeCompare(b.name)), client ? await sha256(client.data) : null, previousMapping ? await sha256(previousMapping) : null])));
    return { root, game, name: root.name, minecraft, forge, fabric, neoforge, quests, clientBuild, clientName, previousClient: client?.data || null, previousMapping, fingerprint };
}

export async function installPrismTranslation(plan, mapping, clientData, { gameClosed = false } = {}) {
    if (!gameClosed) throw new Error('Cerrá Minecraft antes de instalar los archivos.');
    const mappingData = validatePrismMapping(mapping);
    const current = await inspectPrismInstance(plan.root, { quests: Boolean(mapping.quest_mappings && Object.keys(mapping.quest_mappings).length) });
    if (await sha256(clientData) !== current.clientBuild.sha256) throw new Error('El mod JarLoc no coincide con la versión comprobada para este cargador.');
    if (current.fingerprint !== plan.fingerprint) throw new Error('La instancia cambió desde la comprobación. Volvé a elegir su carpeta.');
    const targets = [
        { path: `mods/${current.clientName}`, before: current.previousClient, after: clientData },
        { path: mappingPath, before: current.previousMapping, after: mappingData }
    ];
    return commitTargets(current, targets);
}

async function commitTargets(current, targets) {
    const backupPath = `jarloc-backups/${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomUUID()}`;
    // Verify all backups before modifying any installed file. Never visit saves/.
    for (const target of targets) if (target.before !== null) await write(current.game, `${backupPath}/${target.path}`, target.before);
    await write(current.game, `${backupPath}/manifest.json`, bytes(JSON.stringify({ version: 1, files: targets.map(target => ({ path: target.path, existed: target.before !== null })) }, null, 2)));
    const touched = [];
    try {
        for (const target of targets) { touched.push(target); await write(current.game, target.path, target.after); }
    } catch (error) {
        const failures = [];
        for (const target of touched.reverse()) {
            try { if (target.before === null) await remove(current.game, target.path); else await write(current.game, target.path, target.before); }
            catch { failures.push(target.path); }
        }
        throw new Error(failures.length ? `Falló la instalación y la restauración de ${failures.join(', ')}. Recuperá los originales desde ${backupPath}.` : `No se completó la instalación; se restauraron los archivos anteriores. Copia: ${backupPath}.`, { cause: error });
    }
    return { instance: current.name, backupPath, files: targets.map(target => target.path) };
}

export async function installPrismResourcePack(plan, data, { gameClosed = false } = {}) {
    if (!gameClosed) throw new Error('Cerrá Minecraft antes de instalar los archivos.');
    if (!plan.resources) throw new Error('Primero comprobá la instancia para un paquete de recursos.');
    const zip = await JSZip.loadAsync(data, { checkCRC32: true });
    const metadata = zip.file('pack.mcmeta');
    if (!metadata || JSON.parse(await metadata.async('string')).pack?.pack_format !== RESOURCE_FORMATS[plan.minecraft]) throw new Error('El paquete no corresponde a la versión de Minecraft de la instancia.');
    let count = 0;
    for (const [path, entry] of Object.entries(zip.files)) {
        if (entry.unsafeOriginalName && entry.unsafeOriginalName !== path) throw new Error('El paquete contiene una ruta no válida.');
        if (entry.dir || path === 'pack.mcmeta') continue;
        if (isTranslatedGuideMEPath(path, plan.locale)) {
            const page = await entry.async('string');
            if (!page.trim()) throw new Error('El paquete contiene una página GuideME vacía.');
            extractGuideMEStrings(page);
            count++;
            continue;
        }
        const allowed = new RegExp(`^assets/[a-z0-9_.-]+/(lang/${plan.locale}\\.json|patchouli_books/[a-z0-9_.-]+/${plan.locale}/(entries|categories)/[a-z0-9_./-]+\\.json)$`);
        if (!allowed.test(path) || path.split('/').some(part => ['.', '..'].includes(part))) throw new Error('El paquete contiene archivos ajenos a las traducciones.');
        const document = JSON.parse(await entry.async('string'));
        if (!document || typeof document !== 'object' || Array.isArray(document) || (path.includes('/lang/') && Object.values(document).some(value => value === null || typeof value === 'object'))) throw new Error('El paquete contiene un documento de traducción no válido.');
        count++;
    }
    if (!count) throw new Error('El paquete no contiene traducciones.');
    const current = await inspectPrismInstance(plan.root, { resources: true, lang: plan.locale });
    if (current.fingerprint !== plan.fingerprint) throw new Error('La instancia cambió desde la comprobación. Volvé a elegir su carpeta.');
    return commitTargets(current, [{ path: `resourcepacks/${current.resourceName}`, before: current.previousResource, after: data }]);
}
