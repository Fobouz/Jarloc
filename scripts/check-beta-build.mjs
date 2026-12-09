import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import process from 'node:process';
import { CLIENT, FABRIC_CLIENTS, NEOFORGE_CLIENT } from '../src/core/prism/install.js';
import { RELEASE_CREDENTIAL_PATTERN, RELEASE_PERSONAL_PATH_PATTERN } from './release-safety.mjs';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const defaultRoot = path.join(projectRoot, 'dist-beta');
const clients = [CLIENT, FABRIC_CLIENTS['1.20.1'], FABRIC_CLIENTS['1.21.1'], NEOFORGE_CLIENT];
const allowedRoot = new Set(['index.html', 'logo.png', 'beta-manifest.json', 'LICENSE', 'LICENSING.md', 'THIRD_PARTY_NOTICES.txt']);
const allowedClient = new Set(['README.md', 'LICENSE.txt', ...clients.map(client => client.name)]);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function readHtmlAttribute(attrs, name) {
    const pattern = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
    const match = attrs.match(pattern);
    if (!match) return null;
    return match[1] ?? match[2] ?? match[3] ?? '';
}

function extractHtmlReferences(html) {
    const scriptSrcs = [];
    for (const match of html.matchAll(/<script\b([^>]*)>/gi)) {
        const src = readHtmlAttribute(match[1], 'src');
        if (src !== null) scriptSrcs.push(src);
    }

    const linkRefs = [];
    for (const match of html.matchAll(/<link\b([^>]*)>/gi)) {
        const href = readHtmlAttribute(match[1], 'href');
        if (href === null) continue;
        const rel = (readHtmlAttribute(match[1], 'rel') || '').toLowerCase();
        linkRefs.push({ href, rel });
    }

    return { scriptSrcs, linkRefs };
}

const isExternalReference = ref => /^(?:https?:)?\/\//i.test(ref) || /^data:/i.test(ref);
const normalizeLocalReference = ref => ref.split(/[?#]/, 1)[0].replace(/^\/+/, '');

function verifyHtmlAndAssets(html, files) {
    const fileMap = new Map(files.map(file => [file.path, file]));
    const { scriptSrcs, linkRefs } = extractHtmlReferences(html);

    for (const src of scriptSrcs) {
        assert.ok(!/^(?:https?:)?\/\//i.test(src), `External script not allowed in beta: ${src}`);
        if (!isExternalReference(src)) {
            const localPath = normalizeLocalReference(src);
            const asset = fileMap.get(localPath);
            assert.ok(asset && asset.bytes > 0, `Missing or empty script asset referenced in index.html: ${src}`);
        }
    }

    for (const { href } of linkRefs) {
        if (!isExternalReference(href)) {
            const localPath = normalizeLocalReference(href);
            const asset = fileMap.get(localPath);
            assert.ok(asset && asset.bytes > 0, `Missing or empty link asset referenced in index.html: ${href}`);
        }
    }

    assert.ok(
        scriptSrcs.some(src => !isExternalReference(src) && /^assets\/[^/]+\.js$/i.test(normalizeLocalReference(src))),
        'index.html must reference at least one local assets/*.js script'
    );
    assert.ok(
        linkRefs.some(({ href, rel }) => !isExternalReference(href) && rel.split(/\s+/).includes('stylesheet') && /^assets\/[^/]+\.css$/i.test(normalizeLocalReference(href))),
        'index.html must reference at least one local assets/*.css stylesheet'
    );
    assert.ok(
        files.some(file => /^assets\/[^/]+\.js$/i.test(file.path) && file.bytes > 0),
        'Beta artifact must contain at least one non-empty assets/*.js file'
    );
    assert.ok(
        files.some(file => /^assets\/[^/]+\.css$/i.test(file.path) && file.bytes > 0),
        'Beta artifact must contain at least one non-empty assets/*.css file'
    );
}

/**
 * Verifies a built dist-beta directory against license inventory, secret patterns,
 * pinned client JAR hashes, and index.html/asset integrity.
 */
export async function verifyBetaBuild(rootDir = defaultRoot, { writeManifest = true } = {}) {
    const files = [];
    const inventory = JSON.parse(await readFile(path.join(projectRoot, 'licenses/npm-runtime.json'), 'utf8'));
    const lockBytes = await readFile(path.join(projectRoot, 'package-lock.json'));
    assert.equal(inventory.lockfileSha256, hash(lockBytes), 'Runtime notices are stale: regenerate with npm run licenses:runtime');
    assert.equal(inventory.noticesSha256, hash(await readFile(path.join(projectRoot, 'THIRD_PARTY_NOTICES.txt'))), 'Runtime notice text differs from inventory');
    const runtimePaths = Object.entries(JSON.parse(lockBytes).packages).filter(([name, item]) => name && !item.dev && !item.devOptional).map(([name]) => name).sort();
    assert.deepEqual(inventory.packages.map(item => item.packagePath).sort(), runtimePaths, 'Runtime inventory does not cover the pinned packages');

    async function inspect(directory, prefix = '') {
        for (const entry of await readdir(directory, { withFileTypes: true })) {
            const relative = prefix + entry.name;
            if (entry.isDirectory()) {
                assert.ok(['assets', 'jarloc'].includes(relative), `Unexpected beta directory: ${relative}`);
                await inspect(path.join(directory, entry.name), relative + '/');
                continue;
            }
            assert.ok(entry.isFile(), `Unexpected entry: ${relative}`);
            assert.ok(allowedRoot.has(relative) || /^assets\/[^/]+\.(?:js|css|png|webp|jpg)$/.test(relative) || (prefix === 'jarloc/' && allowedClient.has(entry.name)), `Unexpected beta file: ${relative}`);
            if (relative === 'beta-manifest.json') continue;
            const bytes = await readFile(path.join(directory, entry.name));
            if (/\.(?:html|js|css|md|txt)$/.test(relative)) {
                const text = bytes.toString('utf8');
                assert.ok(!RELEASE_CREDENTIAL_PATTERN.test(text) && !RELEASE_PERSONAL_PATH_PATTERN.test(text), `Potential secret or personal path in ${relative}`);
            }
            files.push({ path: relative, sha256: hash(bytes), bytes: bytes.length });
        }
    }

    await inspect(rootDir);

    for (const name of ['LICENSE', 'LICENSING.md', 'THIRD_PARTY_NOTICES.txt', 'jarloc/LICENSE.txt']) {
        const artifact = files.find(file => file.path === name);
        assert.ok(artifact, `Missing license notice: ${name}`);
        const source = name.startsWith('jarloc/') ? `public/${name}` : name;
        assert.equal(artifact.sha256, hash(await readFile(path.join(projectRoot, source))), `License notice differs from source: ${name}`);
    }

    const html = await readFile(path.join(rootDir, 'index.html'), 'utf8');
    assert.ok(!html.includes('cj3loader') && !html.includes('cjrtnc.leaningtech.com'), 'Beta must not load CheerpJ');
    assert.match(html, /<html lang="es">/);
    verifyHtmlAndAssets(html, files);

    for (const client of clients) {
        const artifact = files.find(file => file.path === `jarloc/${client.name}`);
        assert.ok(artifact, `Missing client: ${client.name}`);
        assert.equal(artifact.sha256, client.sha256, `Client hash differs from installer: ${client.name}`);
    }

    const { version } = JSON.parse(await readFile(path.join(projectRoot, 'package.json'), 'utf8'));
    const manifest = {
        schema: 'jarloc-beta-build-v1',
        version,
        generated_at: new Date().toISOString(),
        files
    };
    if (writeManifest) {
        await writeFile(path.join(rootDir, 'beta-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    }
    return manifest;
}

const isEntrypoint = Boolean(process.argv[1]) && (
    process.platform === 'win32'
        ? path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()
        : path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
);

if (isEntrypoint) {
    const manifest = await verifyBetaBuild();
    console.log(`Beta artifact verified: ${manifest.files.length} files, four pinned clients, no ASM directory or CheerpJ script. Pattern scan passed; this is not a complete security audit.`);
}
