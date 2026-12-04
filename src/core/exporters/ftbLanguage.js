import { localeFor } from '../locales.js';
import { buildLangSNBT } from '../parsers/snbtUtils.js';
import { applyFTBJSON5Translations } from '../parsers/ftbJSON5.js';

export function isFTBSourceLanguage(path) {
    return /(?:^|\/)ftbquests\/(?:quests\/)?lang\/en_us(?:\.snbt|\/[^\n]+\.(?:snbt(?:_merged)?|json5))$/i.test(path.replace(/\\/g, '/'));
}

export function translatedFTBLanguagePath(path, lang) {
    const normalized = path.replace(/\\/g, '/');
    if (!isFTBSourceLanguage(normalized) || normalized.split('/').some(part => ['.', '..'].includes(part))) throw new Error('Ruta de idioma FTB no válida.');
    const relative = normalized.replace(/^.*?(?:^|\/)ftbquests\/(?:quests\/)?lang\/en_us/i, '');
    return `config/ftbquests/quests/lang/${localeFor(lang)}${relative.replace(/\.snbt_merged$/i, '.snbt').replace(/\.json5$/i, '.json5')}`;
}

export function buildFTBLanguageFiles(translations, fileMap, lang) {
    const output = {};
    const targets = new Set();
    const expectedKeys = new Set(Object.values(fileMap).flatMap(descriptor => Array.isArray(descriptor) ? descriptor : descriptor.keys));
    if (Object.keys(translations).some(key => !expectedKeys.has(key))) throw new Error('Hay traducciones FTB sin archivo fuente.');
    for (const [path, descriptor] of Object.entries(fileMap)) {
        const keys = Array.isArray(descriptor) ? descriptor : descriptor.keys;
        const values = {};
        for (const key of keys) {
            if (!Object.hasOwn(translations, key)) throw new Error('Falta una traducción FTB: ' + key);
            Object.defineProperty(values, key, { value: translations[key], enumerable: true });
        }
        const target = translatedFTBLanguagePath(path, lang);
        if (targets.has(target.toLowerCase())) throw new Error('Dos archivos FTB usan la misma ruta de destino.');
        targets.add(target.toLowerCase());
        output[target] = path.toLowerCase().endsWith('.json5')
            ? applyFTBJSON5Translations(descriptor.source, values)
            : buildLangSNBT(values);
    }
    return output;
}
