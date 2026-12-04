import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkReleaseText } from '../scripts/release-safety.mjs';
import { verifyBetaBuild } from '../scripts/check-beta-build.mjs';
import { CLIENT, FABRIC_CLIENTS, NEOFORGE_CLIENT } from '../src/core/prism/install.js';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const clientNames = [
    CLIENT.name,
    FABRIC_CLIENTS['1.20.1'].name,
    FABRIC_CLIENTS['1.21.1'].name,
    NEOFORGE_CLIENT.name
];

async function createBetaFixture(t) {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'jarloc-beta-fixture-'));
    t.after(() => rm(dir, { recursive: true, force: true }));

    await mkdir(path.join(dir, 'assets'), { recursive: true });
    await mkdir(path.join(dir, 'jarloc'), { recursive: true });

    for (const name of ['LICENSE', 'LICENSING.md', 'THIRD_PARTY_NOTICES.txt']) {
        await writeFile(path.join(dir, name), await readFile(path.join(repoRoot, name)));
    }
    await writeFile(path.join(dir, 'logo.png'), await readFile(path.join(repoRoot, 'public/logo.png')));
    await writeFile(path.join(dir, 'jarloc/README.md'), 'JarLoc client bundles\n');
    await writeFile(path.join(dir, 'jarloc/LICENSE.txt'), await readFile(path.join(repoRoot, 'public/jarloc/LICENSE.txt')));

    for (const name of clientNames) {
        await writeFile(path.join(dir, 'jarloc', name), await readFile(path.join(repoRoot, 'public/jarloc', name)));
    }

    await writeFile(path.join(dir, 'assets/app.js'), 'console.log("jarloc beta");\n');
    await writeFile(path.join(dir, 'assets/app.css'), 'body { color: #111; }\n');
    await writeFile(
        path.join(dir, 'index.html'),
        '<!doctype html><html lang="es"><head><link rel="icon" href="/logo.png"><link rel="stylesheet" href="/assets/app.css"><script type="module" src="/assets/app.js"></script></head><body></body></html>\n'
    );

    return dir;
}

test('public source gate rejects traversal, private directories and personal paths', () => {
    for (const name of ['../file.js', '/file.js', 'src/../file.js', 'src/.env', '.git/config', '.codex/config.toml', 'node_modules/a.js', 'saves/a.json']) {
        assert.throws(() => checkReleaseText(name, Buffer.from('ordinary text')));
    }
    assert.throws(() => checkReleaseText('src/a.js', Buffer.from('C:' + '/Users/alice/private')));
    assert.throws(() => checkReleaseText('src/a.js', Buffer.from('/home/alice/private')));
});

test('public source gate rejects plausible credentials without echoing their values', () => {
    for (const secret of ['sk-' + 'a'.repeat(32), 'sk-or-' + 'v1-' + 'a'.repeat(40), 'gsk' + '_' + 'a'.repeat(40), 'github_pat' + '_' + 'a'.repeat(40)]) {
        assert.throws(() => checkReleaseText('src/a.js', Buffer.from(secret)), error => !error.message.includes(secret));
    }
});

test('public source gate accepts ordinary configuration and user supplied API fields', () => {
    assert.doesNotThrow(() => checkReleaseText('src/connection.js', Buffer.from('const apiKey = input.value;')));
    assert.doesNotThrow(() => checkReleaseText('.gitignore', Buffer.from('.env\nnode_modules/\n')));
});

test('vercel.json targets public beta build output', async () => {
    const config = JSON.parse(await readFile(path.join(repoRoot, 'vercel.json'), 'utf8'));
    assert.equal(config.framework, 'vite');
    assert.equal(config.buildCommand, 'npm run build:beta');
    assert.equal(config.outputDirectory, 'dist-beta');
    assert.ok(Array.isArray(config.rewrites) && config.rewrites.length > 0);
});

test('verifyBetaBuild passes on a complete beta artifact fixture', async t => {
    const dir = await createBetaFixture(t);
    const manifest = await verifyBetaBuild(dir, { writeManifest: false });
    assert.equal(manifest.schema, 'jarloc-beta-build-v1');
    assert.ok(manifest.files.some(file => file.path === 'assets/app.js' && file.bytes > 0));
    assert.ok(manifest.files.some(file => file.path === 'assets/app.css' && file.bytes > 0));
});

test('verifyBetaBuild rejects missing JS or CSS assets', async t => {
    const dir = await createBetaFixture(t);
    await rm(path.join(dir, 'assets/app.js'));
    await assert.rejects(() => verifyBetaBuild(dir, { writeManifest: false }));

    const dirNoCss = await createBetaFixture(t);
    await rm(path.join(dirNoCss, 'assets/app.css'));
    await assert.rejects(() => verifyBetaBuild(dirNoCss, { writeManifest: false }));
});

test('verifyBetaBuild rejects index.html referencing missing or external assets', async t => {
    const dir = await createBetaFixture(t);
    await writeFile(
        path.join(dir, 'index.html'),
        '<!doctype html><html lang="es"><head><link rel="stylesheet" href="/assets/app.css"><script type="module" src="/assets/app.js"></script><script type="module" src="/assets/missing.js"></script></head><body></body></html>\n'
    );
    await assert.rejects(() => verifyBetaBuild(dir, { writeManifest: false }));

    await writeFile(
        path.join(dir, 'index.html'),
        '<!doctype html><html lang="es"><head><link rel="stylesheet" href="/assets/app.css"><script type="module" src="/assets/app.js"></script><script src="https://example.com/evil.js"></script></head><body></body></html>\n'
    );
    await assert.rejects(() => verifyBetaBuild(dir, { writeManifest: false }));
});

test('verifyBetaBuild rejects sk- secrets in text files without leaking them', async t => {
    const dir = await createBetaFixture(t);
    const secret = 'sk-' + 'b'.repeat(32);
    await writeFile(path.join(dir, 'assets/app.js'), `const key = "${secret}";\n`);
    await assert.rejects(
        () => verifyBetaBuild(dir, { writeManifest: false }),
        error => !error.message.includes(secret)
    );
});
