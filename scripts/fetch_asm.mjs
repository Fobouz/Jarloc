// Reproduce the pinned browser runtime dependencies. Never update hashes here.
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
const root = new URL('../public/asm/', import.meta.url);
const manifest = JSON.parse(await fs.readFile(new URL('../src/core/cheerpj/asmArtifacts.json', import.meta.url), 'utf8'));
for (const artifact of manifest.artifacts) {
    const response = await fetch(artifact.source);
    if (!response.ok) throw new Error(`ASM download: ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const hash = createHash('sha256').update(bytes).digest('hex');
    const published = await fetch(artifact.checksumSource);
    if (!published.ok || hash !== artifact.sha256 || bytes.length !== artifact.size || (await published.text()).trim() !== hash) throw new Error(`ASM checksum mismatch: ${artifact.file}`);
    await fs.writeFile(new URL(artifact.file, root), bytes);
}
const response = await fetch(manifest.licenseSource);
if (!response.ok) throw new Error('ASM license unavailable');
const html = await response.text();
const block = html.match(/<pre[^>]*>([\s\S]*?)<\/pre>/i)?.[1];
if (!block) throw new Error('ASM license missing');
const license = block.replace(/<[^>]*>/g, '').replaceAll('&quot;', '"').replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&amp;', '&');
if (!license.includes('Redistribution and use') || !license.includes('THIS SOFTWARE IS PROVIDED')) throw new Error('ASM license incomplete');
await fs.writeFile(new URL('LICENSE.txt', root), license.trimEnd() + '\n');
console.log(`Verified ${manifest.artifacts.length} ASM ${manifest.version} artifacts and included its license.`);
