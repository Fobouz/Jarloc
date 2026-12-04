import test from 'node:test';
import assert from 'node:assert/strict';
import { isFTBSourceLanguage, translatedFTBLanguagePath, buildFTBLanguageFiles } from '../src/core/exporters/ftbLanguage.js';
import { parseLangSNBT } from '../src/core/parsers/snbtUtils.js';

test('FTB language paths preserve flat 1.21 files and older language directories', () => {
    for (const [source, target] of [
        ['overrides/config/ftbquests/quests/lang/en_us.snbt', 'config/ftbquests/quests/lang/es_es.snbt'],
        ['pack/config/ftbquests/quests/lang/en_us/chapter.snbt', 'config/ftbquests/quests/lang/es_es/chapter.snbt'],
        ['ftbquests/lang/en_us/sub/chapter.snbt_merged', 'config/ftbquests/quests/lang/es_es/sub/chapter.snbt'],
    ]) {
        assert.ok(isFTBSourceLanguage(source));
        assert.equal(translatedFTBLanguagePath(source, 'es_es'), target);
    }
    for (const source of ['assets/demo/lang/en_us.json', 'ftbquests/quests/lang/es_es.snbt', 'ftbquests/quests/lang/en_us/../evil.snbt']) assert.throws(() => translatedFTBLanguagePath(source, 'es_es'));
});

test('FTB language export preserves arrays, empty lines and escaped strings, and blocks partial output', () => {
    const path = 'overrides/config/ftbquests/quests/lang/en_us.snbt';
    const values = { 'quest.a.title': 'Un título', 'quest.a.quest_desc': ['Texto "entre comillas" ]', '', 'Otra línea\nFinal'] };
    const output = buildFTBLanguageFiles(values, { [path]: Object.keys(values) }, 'es_es');
    assert.deepEqual(parseLangSNBT(output['config/ftbquests/quests/lang/es_es.snbt']), values);
    assert.throws(() => buildFTBLanguageFiles({}, { [path]: ['quest.a.title'] }, 'es_es'), /Falta/);
    assert.throws(() => buildFTBLanguageFiles(values, { [path]: Object.keys(values), 'config/ftbquests/quests/lang/en_us.snbt': Object.keys(values) }, 'es_es'), /misma ruta/);
});
