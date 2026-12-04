import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createArchiveCache } from '../src/core/storage/archiveCache.js';
import { saveMassProgress } from '../src/core/storage/massAutosave.js';
import { createTranslationClock } from '../src/core/translation/timing.js';
import { ASM_ARTIFACTS, loadVerifiedASM } from '../src/core/cheerpj/asmLoader.js';

test('archive readers share one parse and release the previous selection; stale rejection cannot evict a newer archive', async () => {
    let calls = 0, rejectOld;
    const first = {}, second = {};
    const cache = createArchiveCache(async file => { calls++; if (file === first) return new Promise((_, reject) => { rejectOld = reject; }); return { file }; });
    const old = cache.get(first); assert.equal(cache.get(first), old);
    await Promise.resolve();
    const current = cache.get(second); assert.equal((await current).file, second);
    rejectOld(new Error('Old read failed')); await assert.rejects(old);
    assert.equal(cache.get(second), current); assert.equal(calls, 2);
    cache.clear(); assert.notEqual(cache.get(second), current); await cache.get(second); assert.equal(calls, 3);
});

test('mass snapshot includes latest values and keeps the existing storage contract without touching IndexedDB', () => {
    const writes = new Map(); const storage = { setItem: (key, value) => writes.set(key, value) };
    const accumulated = { first: '{"title":"Hola"}' };
    accumulated.second = '{"title":"Nuevo"}';
    saveMassProgress(storage, accumulated, 123);
    assert.deepEqual(JSON.parse(writes.get('jarloc_autosave')), accumulated);
    assert.equal(writes.get('jarloc_autosave_time'), '123');
    assert.equal(writes.size, 2);
    assert.throws(() => saveMassProgress({ setItem() { throw new Error('Quota'); } }, accumulated), /Quota/);
});

test('clock measures active individual/mass time, freezes during pause/cancel and resets old speed for a new job', () => {
    let time = 0; const clock = createTranslationClock(() => time);
    clock.start(4); time = 1000; clock.complete();
    assert.equal(clock.snapshot().speed, 60); assert.equal(clock.snapshot().etaSeconds, 3);
    clock.pause(); time = 100000; assert.equal(clock.snapshot().elapsedMs, 1000); assert.equal(clock.snapshot().etaSeconds, null);
    clock.resume(); time += 1000; clock.complete(); clock.finish('cancelled');
    time += 5000; clock.resume(); assert.equal(clock.snapshot().elapsedMs, 2000); assert.equal(clock.snapshot().status, 'cancelled');
    clock.start(1); assert.equal(clock.snapshot().speed, 0); assert.equal(clock.snapshot().completed, 0);
    time += 500; clock.complete(); clock.finish(); assert.equal(clock.snapshot().elapsedMs, 500); assert.equal(clock.snapshot().completed, 1);
    clock.reset(); assert.equal(clock.snapshot().status, 'idle');
});

test('ASM files match pinned and published manifests; real loader rejects corruption and missing artifacts', async () => {
    const manifest = JSON.parse(await fs.readFile(new URL('../public/asm/manifest.json', import.meta.url), 'utf8'));
    assert.deepEqual(manifest.artifacts, ASM_ARTIFACTS);
    const fetcher = async url => new Response(await fs.readFile(new URL('../public' + url, import.meta.url)));
    assert.equal((await loadVerifiedASM(fetcher)).length, 4);
    await assert.rejects(loadVerifiedASM(async () => new Response(new Uint8Array([1, 2]))), /Integridad ASM/);
    await assert.rejects(loadVerifiedASM(async () => new Response('', { status: 404 })), /Fallo descarga/);
    const license = await fs.readFile(new URL('../public/asm/LICENSE.txt', import.meta.url), 'utf8');
    assert.match(license, /Copyright/); assert.match(license, /THIS SOFTWARE IS PROVIDED/);
});
