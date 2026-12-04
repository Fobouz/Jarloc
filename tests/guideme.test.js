import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { guideMEPath, translatedGuideMEPath, extractGuideMEStrings, applyGuideMETranslations } from '../src/core/processors/guideME.js';
import { createPrismResourcePack } from '../src/core/exporters/prismResourcePack.js';
import { translateHyMT2Resource } from '../src/core/translators/hymt2Resources.js';
import { inspectModpackContent } from '../src/core/diagnostics/modpack.js';
import { combineResourcePacks } from '../src/core/processors/modpackLanguages.js';

const path = 'assets/demo/guides/demo/book/generators/start.md';
const source = `---\r\nnavigation:\r\n  title: Generator\r\n  parent: index.md\r\nitem_ids: [demo:generator]\r\n---\r\n\r\n# Original anchor\r\n\r\nHello **world**. Read [more](../index.md#original-anchor).\r\n\r\n| Capacity | Output |\r\n| --- | --- |\r\n| <ItemLink id="demo:generator" /> | 100 FE |\r\n\r\n<RecipesFor id="demo:generator" />\r\n\r\n\`demo:generator\`\r\n\r\n\`\`\`js\r\nsecret("Do not translate");\r\n\`\`\`\r\n`;
const translate = text => text.replaceAll('Hello', 'Hola').replaceAll('world', 'mundo').replaceAll('Read', 'Lee').replaceAll('more', 'más').replaceAll('Capacity', 'Capacidad').replaceAll('Output', 'Salida');
const translations = Object.fromEntries(Object.entries(extractGuideMEStrings(source)).map(([key, value]) => [key, translate(value)]));

test('GuideME translates text ranges while preserving CRLF, headings, YAML, recipes, code and link targets', () => {
    const result = applyGuideMETranslations(source, translations);
    assert.equal(applyGuideMETranslations(source, extractGuideMEStrings(source)), source);
    assert.ok(result.includes('Hola **mundo**. Lee [más](../index.md#original-anchor).'));
    for (const technical of ['# Original anchor', 'title: Generator', 'parent: index.md', 'item_ids: [demo:generator]', '<RecipesFor id="demo:generator" />', '`demo:generator`', 'secret("Do not translate");']) assert.ok(result.includes(technical));
    assert.equal(result.match(/\r\n/g).length, source.match(/\r\n/g).length);
});

test('GuideME rejects missing units, added markup, new lines, empty text and altered variables', () => {
    const minimal = 'Hello %s\n';
    for (const value of ['Hola', '*Hola %s*', '<ItemLink id="bad:item" />', 'Hola %s\nnew line', '']) {
        assert.throws(() => applyGuideMETranslations(minimal, { text_0: value }));
    }
    assert.throws(() => applyGuideMETranslations(minimal, {}));
    assert.throws(() => applyGuideMETranslations(minimal, { text_0: 'Hola %s', extra: 'Invented' }));
});

test('GuideME does not extract MDX comments, expressions, HTML or image attributes', () => {
    const text = '{/* *Hidden prose* */}\n\n{call("Hidden", {name: "Hidden"})}\n\n![Hidden](image.png)\n\n<Row>\nHidden text\n</Row>\n\nVisible text\n';
    assert.deepEqual(Object.values(extractGuideMEStrings(text)), ['Visible text']);
});

test('GuideME resource paths add a locale folder and reject translations, traversal and other formats', () => {
    assert.equal(translatedGuideMEPath(path, 'es_es'), 'assets/demo/guides/demo/book/_es_es/generators/start.md');
    for (const bad of [path.replace('/generators/', '/_es_es/'), path.replace('/generators/', '/../'), path.replace('.md', '.mdx'), 'assets/demo/other/book/page.md']) {
        assert.equal(guideMEPath(bad), null);
        assert.throws(() => translatedGuideMEPath(bad, 'es_es'));
    }
});

test('production Prism exporter writes Markdown and never changes original pages or technical resources', async () => {
    const input = await new JSZip().file(path, source).file('assets/demo/guides/demo/book/image.png', 'IMAGE').generateAsync({ type: 'uint8array' });
    const result = await JSZip.loadAsync(await createPrismResourcePack(input, { [path]: translations }, 'es_es', '1.21.1'));
    const output = await result.file(translatedGuideMEPath(path, 'es_es')).async('string');
    assert.equal(output, applyGuideMETranslations(source, translations));
    assert.equal(result.file(path), null);
    assert.equal(result.file('assets/demo/guides/demo/book/image.png'), null);
    assert.equal(await (await JSZip.loadAsync(input)).file(path).async('string'), source);
});

test('direct Hy-MT2 resource route validates and reconstructs GuideME Markdown', async () => {
    const result = await translateHyMT2Resource(path, source, { translate: async text => ({ text: translate(text), changed: true }) });
    assert.equal(result.path, translatedGuideMEPath(path, 'es_es'));
    assert.equal(result.content, applyGuideMETranslations(source, translations));
});

test('content diagnosis identifies partial GuideME support and excludes included locales', async () => {
    const bytes = await new JSZip().file(path, source).file(path.replace('/generators/', '/_ru_ru/generators/'), source).generateAsync({ type: 'uint8array' });
    const report = await inspectModpackContent([{ name: 'guide.jar', arrayBuffer: async () => bytes }]);
    assert.equal(report.content.length, 1);
    assert.equal(report.content[0].status, 'supported');
    assert.equal(report.content[0].system, 'guideme');
});

test('combining resource packs accepts localized GuideME and refuses conflicting pages', async () => {
    const input = await new JSZip().file(path, source).generateAsync({ type: 'uint8array' });
    const first = await createPrismResourcePack(input, { [path]: translations }, 'es_es', '1.21.1');
    const combined = await combineResourcePacks([first, first], [], '1.21.1');
    assert.equal(await combined.file(translatedGuideMEPath(path, 'es_es')).async('string'), applyGuideMETranslations(source, translations));
    const changed = await JSZip.loadAsync(first);
    changed.file(translatedGuideMEPath(path, 'es_es'), 'A different page');
    await assert.rejects(combineResourcePacks([first, await changed.generateAsync({ type: 'uint8array' })]), /Conflicto/);
});
