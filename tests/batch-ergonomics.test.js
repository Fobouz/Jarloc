import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import JSZip from 'jszip';
import { translateModLanguages, combineResourcePacks } from '../src/core/processors/modpackLanguages.js';

const readJson = async (zip, path) => JSON.parse(await zip.file(path).async('string'));

test('cache-only translateModLanguages strategy makes no AI calls, reuses checkpoint and included keys, keeps originals in pending, and outputs a valid resource pack', async () => {
    const sourceKeys = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`item.mod.k${index}`, `Source ${index}`]));
    const zip = new JSZip()
        .file('assets/demo/lang/en_us.json', JSON.stringify(sourceKeys))
        .file('assets/demo/lang/es_es.json', JSON.stringify({
            'item.mod.k0': 'Incluido 0',
            'item.mod.k1': 'Incluido 1'
        }))
        .file('assets/legacy/lang/en_us.lang', 'tile.rock.name=Stone %s\ntile.dirt.name=Dirt');

    const checkpoint = {
        'assets/demo/lang/en_us.json': {
            'item.mod.k2': 'Guardado 2',
            'item.mod.k3': 'Guardado 3'
        },
        'assets/legacy/lang/en_us.lang': {
            'tile.rock.name': 'Piedra %s'
        }
    };

    let providerCalls = 0;
    let beforeChunkCalls = 0;
    let checkpointWrites = 0;

    const result = await translateModLanguages(
        zip,
        'es',
        async () => {
            providerCalls++;
            throw new Error('Sin traducción en caché; original conservado');
        },
        checkpoint,
        async () => {
            beforeChunkCalls++;
        },
        async () => {
            checkpointWrites++;
        },
        {
            reuseExisting: true,
            unitCheckpoints: true,
            continueOnTranslationError: true
        }
    );

    // At most one probe per resource before `unavailable` short-circuits remaining chunks; zero AI work completed.
    assert.equal(providerCalls, 2);
    assert.equal(beforeChunkCalls, 2);
    assert.equal(checkpointWrites, 4);
    assert.equal(result.reused, 5);
    assert.equal(result.translated, 0);
    assert.equal(result.pending.length, 27);

    const pendingDemo = result.pending.filter(entry => entry.path === 'assets/demo/lang/en_us.json');
    assert.equal(pendingDemo.length, 26);
    assert.ok(pendingDemo.every(entry => entry.reason === 'Sin traducción en caché; original conservado'));

    const exportedDemo = await readJson(result.zip, 'assets/demo/lang/es_es.json');
    assert.equal(exportedDemo['item.mod.k0'], 'Incluido 0');
    assert.equal(exportedDemo['item.mod.k1'], 'Incluido 1');
    assert.equal(exportedDemo['item.mod.k2'], 'Guardado 2');
    assert.equal(exportedDemo['item.mod.k3'], 'Guardado 3');
    assert.equal(exportedDemo['item.mod.k4'], 'Source 4');
    assert.equal(exportedDemo['item.mod.k29'], 'Source 29');

    const exportedLegacy = await result.zip.file('assets/legacy/lang/es_es.lang').async('string');
    assert.equal(exportedLegacy, 'tile.rock.name=Piedra %s\ntile.dirt.name=Dirt');

    // Untranslated keys must not be persisted into the checkpoint as translations.
    assert.equal(Object.hasOwn(checkpoint['assets/demo/lang/en_us.json'], 'item.mod.k4'), false);

    // The generated archive combines cleanly into a valid Minecraft resource pack.
    const combined = await combineResourcePacks([await result.zip.generateAsync({ type: 'uint8array' })], [], '1.20.1');
    const reopened = await JSZip.loadAsync(await combined.generateAsync({ type: 'uint8array' }));
    assert.equal((await readJson(reopened, 'pack.mcmeta')).pack.pack_format, 15);
    assert.equal((await readJson(reopened, 'assets/demo/lang/es_es.json'))['item.mod.k2'], 'Guardado 2');
});

test('useBatchProcessing registers onFallback on JSON and FTB branches, marks multi-class warning without corrupt-file error, and exports handleReexportCached', async () => {
    const hookSource = await fs.readFile(new URL('../src/hooks/useBatchProcessing.js', import.meta.url), 'utf8');
    const componentSource = await fs.readFile(new URL('../src/components/BatchProgress.jsx', import.meta.url), 'utf8');

    const jsonStart = hookSource.indexOf('if (/\\.json$/i.test(newBatchFiles[i].name))');
    const ftbStart = hookSource.indexOf('if (isFTB) {');
    const modStart = hookSource.indexOf("log('[Batch] Traduciendo: ' + newBatchFiles[i].name");
    assert.ok(jsonStart !== -1 && ftbStart !== -1 && modStart !== -1);

    const jsonBranch = hookSource.slice(jsonStart, ftbStart);
    assert.match(jsonBranch, /onFallback:\s*recordFallback\(newBatchFiles\[i\]\.name\)/);
    assert.match(jsonBranch, /Traducido · \$\{pendingLanguages\} pendientes con original/);
    assert.match(jsonBranch, /newBatchFiles\[i\]\.status\s*=\s*pendingLanguages\s*\?\s*'warning'\s*:\s*'done'/);

    const ftbBranch = hookSource.slice(ftbStart, modStart);
    assert.match(ftbBranch, /selectedModelRef\??\.current\s*\|\|\s*selectedModel/);
    assert.match(ftbBranch, /onFallback:\s*recordFallback\('ftbquests\/lang\/en_us\.json'\)/);
    assert.match(ftbBranch, /Traducido · \$\{pendingLanguages\} pendientes con original/);
    assert.match(ftbBranch, /newBatchFiles\[i\]\.status\s*=\s*pendingLanguages\s*\?\s*'warning'\s*:\s*'done'/);

    const classBlockEnd = hookSource.indexOf('const miniZip = new JSZip();', modStart);
    const classBranch = hookSource.slice(modStart, classBlockEnd);
    assert.doesNotMatch(classBranch, /throw\s+new\s+Error\(/);
    assert.match(classBranch, /newBatchFiles\[i\]\.status\s*=\s*'warning'/);
    assert.match(classBranch, /newBatchFiles\[i\]\.summary\s*=\s*'Sin archivos de idioma ni guías \(Batch \.class múltiple no validado\)'/);
    assert.match(classBranch, /Batch \.class múltiple no validado\) - Omitido\./);

    assert.match(hookSource, /const handleReexportCached = async \(\) =>/);
    assert.match(hookSource, /return\s*\{[\s\S]*handleReexportCached[\s\S]*\};/);

    const downloadStart = hookSource.indexOf('const handleDownloadAll = async () =>');
    const exportStart = hookSource.indexOf('const handleExportProgress = async () =>');
    assert.ok(downloadStart !== -1 && exportStart !== -1);
    const downloadBranch = hookSource.slice(downloadStart, exportStart);
    assert.match(hookSource, /langConflictPolicy:\s*'last-wins'/);
    assert.match(downloadBranch, /document\.body\.appendChild\(a\)/);
    assert.match(downloadBranch, /setTimeout\(\(\) => URL\.revokeObjectURL\(url\), 1000\)/);

    assert.match(componentSource, /onReexportCached/);
    assert.match(componentSource, /onReexportCached\s*&&\s*!isRunning\s*&&\s*!isPaused\s*&&\s*totalCount\s*>\s*0/);
    assert.match(componentSource, /Exportar desde caché/);
});
