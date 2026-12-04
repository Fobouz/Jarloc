import JSZip from 'jszip';
import { localeFor } from '../locales.js';
import { parseLang } from '../parsers/langParser.js';
import { parseModLanguageJSON, partitionLanguageDocument } from '../parsers/modLanguageJSON.js';
import { validateTranslationShape } from '../translation/integrity.js';
import { validateVariables } from '../../utils/tokenizer.js';
import { applyPatchouliTranslations } from '../processors/patchouliProcessor.js';
import { guideMEPath, translatedGuideMEPath, applyGuideMETranslations } from '../processors/guideME.js';

export const RESOURCE_FORMATS = { '1.20.1': 15, '1.21.1': 34 };
export async function validatePrismBook(original, root) {
    const definition = original.file(`${root}/book.json`) || original.file(`${root.replace(/^assets\//, 'data/')}/book.json`);
    if (!definition) throw new Error(`Falta book.json para comprobar el libro ${root}.`);
    const settings = JSON.parse(await definition.async('string'));
    if (settings.use_resource_pack !== true || settings.i18n === true) throw new Error('Este libro requiere traducir sus claves de idioma o una instalación específica; no se instaló como recurso.');
}
export async function createPrismResourcePack(sourceFile, translations, lang, minecraft) {
    const locale = localeFor(lang);
    if (!Object.hasOwn(RESOURCE_FORMATS, minecraft)) throw new Error('Esta preparación admite Minecraft 1.20.1 y 1.21.1.');
    const original = await JSZip.loadAsync(sourceFile);
    const output = new JSZip();
    let files = 0;
    for (const [path, content] of Object.entries(translations)) {
        if (!content) continue;
        const language = path.match(/^assets\/([a-z0-9_.-]+)\/lang\/[a-z0-9_]+\.(json|lang)$/);
        const book = path.match(/^(assets\/[a-z0-9_.-]+\/patchouli_books\/[a-z0-9_.-]+)\/[a-z]{2,3}_[a-z0-9]+\/(entries|categories)\/([a-z0-9_./-]+\.json)$/);
        const guide = guideMEPath(path);
        if ((!language && !book && !guide) || path.split('/').some(part => ['.', '..'].includes(part))) throw new Error(`No se puede instalar como paquete de recursos: ${path}. Usá su descarga correspondiente.`);
        const entry = original.file(path);
        if (!entry) throw new Error(`Falta la fuente original de ${path}.`);
        const translated = typeof content === 'string' ? JSON.parse(content) : content;
        let destination, result;
        if (guide) {
            result = applyGuideMETranslations(await entry.async('string'), translated);
            destination = translatedGuideMEPath(path, locale);
        } else if (language) {
            const source = language[2] === 'lang' ? parseLang(await entry.async('string')) : await parseModLanguageJSON(await entry.async('string'), path);
            validateTranslationShape(source, translated);
            const { metadata } = partitionLanguageDocument(source, path);
            for (const [key, value] of Object.entries(source)) {
                if (Object.hasOwn(metadata, key)) { if (JSON.stringify(value) !== JSON.stringify(translated[key])) throw new Error(`Metadato de idioma alterado: ${key}`); }
                else validateVariables(value, translated[key]);
            }
            destination = `assets/${language[1]}/lang/${locale}.json`;
            result = translated;
        } else {
            await validatePrismBook(original, book[1]);
            result = applyPatchouliTranslations(JSON.parse(await entry.async('string')), translated);
            destination = `${book[1]}/${locale}/${book[2]}/${book[3]}`;
        }
        if (output.file(destination)) throw new Error(`Dos resultados intentan reemplazar el mismo recurso: ${destination}`);
        output.file(destination, guide ? result : JSON.stringify(result, null, 2));
        files++;
    }
    if (!files) throw new Error('Primero traducí un archivo de idioma o un libro.');
    output.file('pack.mcmeta', JSON.stringify({ pack: { pack_format: RESOURCE_FORMATS[minecraft], description: `JarLoc · ${locale} · Minecraft ${minecraft}` } }, null, 2));
    return output.generateAsync({ type: 'uint8array' });
}
