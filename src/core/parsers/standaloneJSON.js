import { localeFor } from '../locales.js';
import { parseHyMT2JSON } from '../translators/hymt2Resources.js';

export function parseStandaloneJSON(content) {
    let parsed;
    try {
        parsed = parseHyMT2JSON(content);
    } catch (error) {
        if (/Duplicate JSON key/i.test(error.message)) {
            throw new Error('El JSON contiene claves duplicadas; no se puede conservar toda la información.');
        }
        throw new Error('El contenido no es un JSON válido.', { cause: error });
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('El JSON debe ser un objeto plano con valores de texto.');
    }

    for (const value of Object.values(parsed)) {
        if (typeof value !== 'string') {
            throw new Error('El JSON debe contener únicamente valores de texto.');
        }
    }

    return parsed;
}

export function standaloneOutputName(name, targetLang) {
    if (typeof targetLang !== 'string' || !/^[a-z]{2}(?:_[a-z]{2})?$/i.test(targetLang)) {
        throw new Error('El idioma de destino debe tener formato xx o xx_YY.');
    }

    const locale = localeFor(targetLang);
    if (typeof name !== 'string') throw new Error('El nombre de archivo debe ser texto.');

    const basename = name.split(/[\\/]/).at(-1);
    if (!basename || !/\.json$/i.test(basename)) {
        throw new Error('El nombre de archivo debe terminar en .json.');
    }

    if (/^[a-z]{2}_[a-z]{2}\.json$/i.test(basename)) return `${locale}.json`;
    return `${basename.slice(0, -5)}_${locale}.json`;
}
