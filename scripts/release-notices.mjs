import assert from 'node:assert/strict';
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const read = relative => readFile(path.join(root, relative));
const lockBytes = await read('package-lock.json');
const lock = JSON.parse(lockBytes);
const inventory = [];
const notices = [
    'JarLoc — avisos de terceros / third-party notices',
    'Inventario conservador de todas las dependencias npm de ejecución fijadas en package-lock.json.',
    'No implica que cada paquete se incluya en el bundle final. No incluye las herramientas npm de desarrollo.',
    'Cada componente conserva sus derechos y licencia; los textos siguientes se copian de la instalación fijada.',
];
for (const [directory, locked] of Object.entries(lock.packages).sort(([a], [b]) => a.localeCompare(b, 'en'))) {
    if (!directory || locked.dev || locked.devOptional) continue;
    assert.ok(directory.startsWith('node_modules/') && !directory.split('/').includes('..'), 'Unexpected lockfile path');
    const metadata = JSON.parse(await read(`${directory}/package.json`));
    assert.equal(metadata.version, locked.version, `Installed version differs: ${directory}`);
    const license = metadata.license ?? metadata.licenses?.map(item => item.type).join(' OR ');
    assert.ok(typeof license === 'string' && license.length, `Missing license declaration: ${directory}`);
    const documents = [];
    for (const entry of (await readdir(path.join(root, directory), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
        if (entry.isFile() && /^(licen[sc]e|copying|notice|copyright)(?:[.\-_]|$)/i.test(entry.name)) {
            documents.push({ origin: `${directory}/${entry.name}`, bytes: await read(`${directory}/${entry.name}`) });
        }
    }
    if (!documents.length && metadata.name === 'isarray') {
        const bytes = await read(`${directory}/README.md`);
        const text = bytes.toString('utf8');
        const offset = text.indexOf('## License');
        assert.ok(offset >= 0 && text.slice(offset).includes('Permission is hereby granted'), 'Missing isarray license');
        documents.push({ origin: `${directory}/README.md#License`, bytes: Buffer.from(text.slice(offset)) });
    }
    if (!documents.length && metadata.name === 'format') {
        documents.push({ origin: 'licenses/format-MIT.txt', bytes: await read('licenses/format-MIT.txt') });
    }
    assert.ok(documents.length, `No license text available: ${directory}`);
    const record = {
        name: metadata.name, version: metadata.version, license,
        packagePath: directory, resolved: locked.resolved, integrity: locked.integrity,
        repository: typeof metadata.repository === 'string' ? metadata.repository : metadata.repository?.url,
        notices: documents.map(document => ({ path: document.origin, sha256: hash(document.bytes) })),
    };
    inventory.push(record);
    notices.push(`\n${'='.repeat(72)}\n${record.name}@${record.version}\nLicense declaration: ${license}\nPackage: ${directory}\n`);
    for (const document of documents) notices.push(`--- ${document.origin} ---\n${document.bytes.toString('utf8')}\n`);
}
await mkdir(path.join(root, 'licenses'), { recursive: true });
const noticeText = notices.join('\n') + '\n';
await writeFile(path.join(root, 'licenses/npm-runtime.json'), JSON.stringify({
    schema: 'jarloc-runtime-notices-v1', lockfileSha256: hash(lockBytes), noticesSha256: hash(noticeText), packages: inventory,
}, null, 2) + '\n');
await writeFile(path.join(root, 'THIRD_PARTY_NOTICES.txt'), noticeText);
console.log(`Runtime license notices generated: ${inventory.length} packages, pinned lockfile and original notice hashes.`);
