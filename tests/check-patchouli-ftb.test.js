import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import JSZip from 'jszip';
import {
    analyzeTarget,
    checkPatchouliText,
    checkPatchouliEntry,
    checkFtbString,
    checkFtbDocument,
} from '../scripts/check-patchouli-ftb.mjs';

test('Patchouli valid macros, reset $(), bold $(l), links, tooltips and colors produce zero findings', () => {
    const text = 'Pulsa $(l:example:intro)el enlace$(/l), pasa $(t:Ayuda extra)aquí$(/t), usa $(l)negrita$() y $(#ffaa00)dorado$() §aOK$(br)Siguiente línea$(br2)Final.';
    const findings = checkPatchouliText(text, {
        file: 'assets/example/patchouli_books/guide/es_es/entries/start.json',
        keyPath: 'pages[0].text',
        sourceText: 'Click $(l:example:intro)the link$(/l), hover $(t:Extra help)here$(/t), use $(l)bold$() and $(#ffaa00)gold$() §aOK$(br)Next line$(br2)End.',
    });
    assert.deepEqual(findings, []);
});

test('Patchouli detects unclosed, malformed, empty-arg, invalid hex color and unmatched macros', () => {
    const cases = [
        ['Texto $(l:example:start', 'patchouli.unclosed_macro'],
        ['Texto $(br sin cierre $(l)hola', 'patchouli.unclosed_macro'],
        ['Texto $ (br) roto', 'patchouli.malformed_macro'],
        ['Texto $( /l ) roto', 'patchouli.malformed_macro'],
        ['Texto $(l:) vacío', 'patchouli.empty_macro_arg'],
        ['Texto $(#12ab) color roto', 'patchouli.invalid_color_macro'],
        ['Abre $(l:example:start)enlace sin cerrar', 'patchouli.unclosed_paired_macro'],
        ['Cierre huérfano $(/t)', 'patchouli.unmatched_closing_macro'],
    ];
    for (const [sample, expectedCode] of cases) {
        const codes = checkPatchouliText(sample, { file: 'entry.json', keyPath: 'pages[0].text' }).map(f => f.code);
        assert.ok(codes.includes(expectedCode), `Expected ${expectedCode} in ${JSON.stringify(codes)} for: ${sample}`);
    }
});

test('Patchouli detects broken section formatting codes, leaked placeholders and source macro mismatches', () => {
    const brokenFmt = checkPatchouliText('Color §z inválido y final §', { file: 'a.json', keyPath: 'pages[0].text' });
    assert.ok(brokenFmt.some(f => f.code === 'patchouli.broken_format_code'));

    const leaked = checkPatchouliText('Hola [[JARLOC_0123456789abcdef0123456789abcdef_0]] mundo', { file: 'a.json', keyPath: 'pages[0].text' });
    assert.ok(leaked.some(f => f.code === 'patchouli.leaked_placeholder'));

    const mismatch = checkPatchouliText('Abre $(l:otro:destino)guía$(/l).', {
        file: 'a.json',
        keyPath: 'pages[0].text',
        sourceText: 'Open $(l:example:start)guide$(/l).',
    });
    assert.ok(mismatch.some(f => f.code === 'patchouli.macro_mismatch_vs_source' && f.severity === 'error'));
});

test('Patchouli detects page overflow heuristics for text pages, mixed pages, headers and invalid JSON', () => {
    const longParagraph = 'Esta es una descripción sumamente extensa pensada para superar holgadamente la capacidad de trece líneas visibles de una página estándar de Patchouli, añadiendo detalles adicionales sobre mecánicas, catalizadores, energía arcana y advertencias importantes para el jugador avanzado en el modpack.'.repeat(2);
    const entry = {
        name: 'Título de entrada exageradamente largo para caber bien en el índice',
        pages: [
            { type: 'patchouli:text', title: 'Introducción', text: longParagraph },
            { type: 'patchouli:crafting', recipe: 'example:wand', text: 'Esta receta requiere colocar tres lingotes encantados, dos cristales resonantes y un núcleo estelar en la mesa arcana para completar el báculo.' },
            { type: 'patchouli:text', text: 'Corto.' },
        ],
    };

    const findings = checkPatchouliEntry(JSON.stringify(entry), 'assets/demo/patchouli_books/guide/es_es/entries/test.json');
    const codes = findings.map(f => `${f.path}:${f.code}`);
    assert.ok(codes.includes('name:patchouli.long_header'));
    assert.ok(codes.includes('pages[0].text:patchouli.possible_overflow'));
    assert.ok(codes.includes('pages[1].text:patchouli.possible_overflow'));
    assert.ok(!findings.some(f => f.path === 'pages[2].text'));

    // Relative overflow against shorter English source on a text page
    const relEntry = {
        pages: [{
            type: 'patchouli:text',
            text: 'Usa este dispositivo para transformar energía térmica en flujo arcano estable dentro de la cámara principal del reactor durante ciclos prolongados de trabajo continuo y seguro.'.repeat(2),
        }],
    };
    const engEntry = {
        pages: [{
            type: 'patchouli:text',
            text: 'Use this device to convert thermal energy into stable arcane flux inside the main reactor chamber during continuous work.',
        }],
    };
    const relFindings = checkPatchouliEntry(JSON.stringify(relEntry), 'entry.json', JSON.stringify(engEntry));
    assert.ok(relFindings.some(f => f.code === 'patchouli.possible_overflow' && f.metrics.charRatio > 1.35));

    const invalid = checkPatchouliEntry('{ "name": "broken"', 'broken.json');
    assert.equal(invalid[0].code, 'patchouli.invalid_json');
    assert.equal(invalid[0].severity, 'error');
});

test('Patchouli analyzes shorthand string pages and reports patchouli.missing_source_field when localized pages are missing', () => {
    const enEntry = {
        name: 'Mining',
        pages: [
            'Find the $(l:example:copper)copper vein$(/l).',
            { type: 'patchouli:text', text: 'Return home' },
        ],
    };
    const esValid = {
        name: 'Minería',
        pages: [
            'Encuentra la $(l:example:copper)veta de cobre$(/l).',
            { type: 'patchouli:text', text: 'Vuelve a casa' },
        ],
    };
    assert.deepEqual(
        checkPatchouliEntry(
            JSON.stringify(esValid),
            'assets/demo/patchouli_books/guide/es_es/entries/mining.json',
            JSON.stringify(enEntry),
        ),
        [],
    );

    const esBrokenShorthand = {
        name: 'Minería',
        pages: [
            'Encuentra la $(l:example:copper)veta sin cerrar.',
            { type: 'patchouli:text', text: 'Vuelve a casa' },
        ],
    };
    const shorthandFindings = checkPatchouliEntry(
        JSON.stringify(esBrokenShorthand),
        'assets/demo/patchouli_books/guide/es_es/entries/mining.json',
        JSON.stringify(enEntry),
    );
    assert.ok(shorthandFindings.some(f => f.path === 'pages[0]' && f.code === 'patchouli.unclosed_paired_macro' && f.severity === 'error'));

    const esEmptyPages = {
        name: 'Minería',
        pages: [],
    };
    const missingFindings = checkPatchouliEntry(
        JSON.stringify(esEmptyPages),
        'assets/demo/patchouli_books/guide/es_es/entries/mining.json',
        JSON.stringify(enEntry),
    );
    assert.ok(missingFindings.some(f => f.domain === 'patchouli' && f.severity === 'error' && f.code === 'patchouli.missing_source_field' && f.path === 'pages[0]'));
    assert.ok(missingFindings.some(f => f.domain === 'patchouli' && f.severity === 'error' && f.code === 'patchouli.missing_source_field' && f.path === 'pages[1].text'));
});

test('FTB Quests valid SNBT lang, JSON5 lang and directives produce zero findings', () => {
    const snbtLang = `{
\tquest.A1.title: "&6Primer paso"
\tquest.A1.quest_subtitle: "&#FFAA00Prepara tu mesa"
\tquest.A1.quest_desc: [
\t\t"Construye un horno básico."
\t\t"{@pagebreak}"
\t\t"{image:demo:textures/gui/furnace.png width:100 height:100 align:center}"
\t]
}
`;
    assert.deepEqual(checkFtbDocument(snbtLang, 'config/ftbquests/quests/lang/es_es.snbt', snbtLang), []);

    const json5Lang = `{
  // Comentario válido
  "quest.A1.title": "Primer paso",
  "quest.A1.quest_desc": [
    "Línea uno",
    "{@pagebreak}",
    "{image:demo:textures/gui/icon.png width:64 height:64 fit:true}"
  ]
}
`;
    assert.deepEqual(checkFtbDocument(json5Lang, 'config/ftbquests/quests/lang/es_es.json5', json5Lang), []);
});

test('FTB Quests detects invalid SNBT/JSON5 syntax, broken directives, format codes and long titles/subtitles', () => {
    const badSnbt = '{ quest.A1.title: "Sin cerrar }';
    assert.equal(checkFtbDocument(badSnbt, 'config/ftbquests/quests/lang/es_es.snbt')[0].code, 'ftb.invalid_snbt');

    const badJson5 = '{ "quest.A1.title": "A", "quest.A1.title": "Duplicada" }';
    assert.equal(checkFtbDocument(badJson5, 'config/ftbquests/quests/lang/es_es.json5')[0].code, 'ftb.invalid_json5');

    const brokenPagebreak = checkFtbString('{@salto}', { file: 'es_es.snbt', keyPath: 'quest.A1.quest_desc[0]' });
    assert.ok(brokenPagebreak.some(f => f.code === 'ftb.broken_pagebreak' && f.severity === 'error'));

    const sharedLinePagebreak = checkFtbString('Texto {@pagebreak}', { file: 'es_es.snbt', keyPath: 'quest.A1.quest_desc[0]' });
    assert.ok(sharedLinePagebreak.some(f => f.code === 'ftb.broken_pagebreak' && f.severity === 'warning'));

    const brokenImg = checkFtbString('{image:demo:textures/a.png ancho:100}', { file: 'es_es.snbt', keyPath: 'quest.A1.quest_desc[0]' });
    assert.ok(brokenImg.some(f => f.code === 'ftb.broken_image_directive' && f.severity === 'error'));

    const mismatchDir = checkFtbString('Sin imagen ni salto', {
        file: 'es_es.snbt',
        keyPath: 'quest.A1.quest_desc[0]',
        sourceText: '{image:demo:textures/a.png width:100 height:100 align:center}',
    });
    assert.ok(mismatchDir.some(f => f.code === 'ftb.directive_mismatch_vs_source'));

    const badFormat = checkFtbString('Color &#1234 y §q y [[VAR_1]]', { file: 'es_es.snbt', keyPath: 'quest.A1.title' });
    assert.ok(badFormat.some(f => f.code === 'ftb.broken_format_code'));
    assert.ok(badFormat.some(f => f.code === 'ftb.leaked_placeholder'));

    const longTitle = checkFtbString('Un título sumamente largo que excede por mucho el ancho del nodo de misión', {
        file: 'es_es.snbt',
        keyPath: 'quest.A1.title',
        sourceText: 'Short title',
    });
    assert.ok(longTitle.some(f => f.code === 'ftb.long_title' && f.severity === 'warning'));

    const longSub = checkFtbString('Un subtítulo innecesariamente extenso pensado para probar la detección de desbordamiento visual en misiones', {
        file: 'es_es.snbt',
        keyPath: 'quest.A1.quest_subtitle',
        sourceText: 'Brief subtitle',
    });
    assert.ok(longSub.some(f => f.code === 'ftb.long_subtitle' && f.severity === 'warning'));
});

test('analyzeTarget scans directories and ZIP archives with automatic en_us matching and CLI execution', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'jarloc-verifier-'));
    try {
        const packDir = path.join(tmpDir, 'pack');
        const enPatchouli = path.join(packDir, 'assets/demo/patchouli_books/guide/en_us/entries/intro.json');
        const esPatchouli = path.join(packDir, 'assets/demo/patchouli_books/guide/es_es/entries/intro.json');
        const enFtb = path.join(packDir, 'config/ftbquests/quests/lang/en_us.snbt');
        const esFtb = path.join(packDir, 'config/ftbquests/quests/lang/es_es.snbt');

        await fs.mkdir(path.dirname(enPatchouli), { recursive: true });
        await fs.mkdir(path.dirname(esPatchouli), { recursive: true });
        await fs.mkdir(path.dirname(enFtb), { recursive: true });

        const enBook = { name: 'Intro', pages: [{ type: 'patchouli:text', text: 'Open $(l:demo:intro)guide$(/l).' }] };
        const esBook = { name: 'Intro', pages: [{ type: 'patchouli:text', text: 'Abre $(l:demo:intro)guía sin cierre' }] };
        await fs.writeFile(enPatchouli, JSON.stringify(enBook));
        await fs.writeFile(esPatchouli, JSON.stringify(esBook));

        await fs.writeFile(enFtb, '{\n\tquest.1.title: "Start"\n\tquest.1.quest_desc: ["{@pagebreak}"]\n}\n');
        await fs.writeFile(esFtb, '{\n\tquest.1.title: "Inicio"\n\tquest.1.quest_desc: ["{@salto}"]\n}\n');

        const dirReport = await analyzeTarget(packDir);
        assert.equal(dirReport.summary.filesScanned, 2);
        assert.equal(dirReport.summary.referenceMatchedFiles, 2);
        assert.equal(dirReport.summary.byDomain.patchouli > 0, true);
        assert.equal(dirReport.summary.byDomain.ftb > 0, true);
        assert.equal(dirReport.visualReviewQueue.length, 2);

        // Also test ZIP archive + explicit --reference
        const zip = new JSZip();
        zip.file('assets/demo/patchouli_books/guide/es_es/entries/intro.json', JSON.stringify(esBook));
        zip.file('config/ftbquests/quests/lang/es_es.snbt', '{\n\tquest.1.title: "Inicio"\n\tquest.1.quest_desc: ["{@pagebreak}"]\n}\n');
        const zipPath = path.join(tmpDir, 'translated.zip');
        await fs.writeFile(zipPath, await zip.generateAsync({ type: 'nodebuffer' }));

        const zipReport = await analyzeTarget(zipPath, { reference: packDir, locale: 'es_es' });
        assert.equal(zipReport.summary.filesScanned, 2);
        assert.equal(zipReport.summary.referenceMatchedFiles, 2);
        assert.ok(zipReport.findings.some(f => f.code === 'patchouli.unclosed_paired_macro'));

        // CLI execution test
        const outJsonPath = path.join(tmpDir, 'report.json');
        const stdout = execFileSync(process.execPath, [
            path.resolve('scripts/check-patchouli-ftb.mjs'),
            zipPath,
            '--reference',
            packDir,
            '--out',
            outJsonPath,
        ], { encoding: 'utf8' });
        const cliReport = JSON.parse(stdout);
        assert.equal(cliReport.schemaVersion, '1.0');
        assert.equal(cliReport.summary.filesScanned, 2);
        const written = JSON.parse(await fs.readFile(outJsonPath, 'utf8'));
        assert.deepEqual(written, cliReport);

        // --fail-on-error exits with code 1 when errors exist
        assert.throws(() => {
            execFileSync(process.execPath, [
                path.resolve('scripts/check-patchouli-ftb.mjs'),
                zipPath,
                '--fail-on-error',
            ], { encoding: 'utf8', stdio: 'pipe' });
        }, err => err.status === 1);
    } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
    }
});
