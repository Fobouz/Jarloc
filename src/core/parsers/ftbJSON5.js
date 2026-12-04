import JSON5 from 'json5';
import { validateTranslationShape } from '../translation/integrity.js';
import { validateVariables } from '../../utils/tokenizer.js';

// FTB 26.1 stores a flat translation table in each language JSON5 file.
// Parse first for syntax, then retain string ranges so comments and keys are
// never serialized, and decoded duplicate keys cannot be silently overwritten.
export function inspectFTBJSON5(source) {
    const parsed = JSON5.parse(source);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('FTB JSON5: se esperaba una tabla de idioma.');
    for (const [key, value] of Object.entries(parsed)) {
        if (typeof value !== 'string' && !(Array.isArray(value) && value.every(item => typeof item === 'string'))) throw new Error(`FTB JSON5: valor no textual en ${key}. No se traducen datos técnicos.`);
    }
    let offset = 0;
    const tokens = [], seen = new Set();
    function space() {
        while (offset < source.length) {
            if (/\s/.test(source[offset])) offset++;
            else if (source.startsWith('//', offset)) { while (offset < source.length && !/[\n\r\u2028\u2029]/.test(source[offset])) offset++; }
            else if (source.startsWith('/*', offset)) {
                const end = source.indexOf('*/', offset + 2);
                if (end < 0) throw new Error('FTB JSON5: comentario sin cerrar.');
                offset = end + 2;
            } else break;
        }
    }
    function string() {
        if (source[offset] !== '"' && source[offset] !== "'") throw new Error('FTB JSON5: valor no textual en la tabla de idioma.');
        const start = offset, quote = source[offset++];
        while (offset < source.length) {
            if (source[offset] === '\\') offset += 2;
            else if (source[offset++] === quote) return { start, end: offset };
        }
        throw new Error('FTB JSON5: cadena sin cerrar.');
    }
    space();
    offset++; // JSON5.parse already verified the opening object.
    while (true) {
        space();
        if (source[offset] === '}') break;
        const keyStart = offset;
        if (source[offset] === '"' || source[offset] === "'") string();
        else while (offset < source.length && !/[\s:]/.test(source[offset]) && !source.startsWith('/*', offset) && !source.startsWith('//', offset)) offset++;
        const spelling = source.slice(keyStart, offset);
        const key = Object.keys(JSON5.parse(`{${spelling}:null}`))[0];
        if (seen.has(key)) throw new Error(`FTB JSON5: clave duplicada ${key}.`);
        seen.add(key);
        space(); offset++; space(); // colon
        if (source[offset] === '[') {
            offset++;
            let index = 0;
            while (true) {
                space();
                if (source[offset] === ']') { offset++; break; }
                tokens.push({ ...string(), key, index: index++ });
                space();
                if (source[offset] === ',') offset++;
            }
        } else tokens.push({ ...string(), key });
        space();
        if (source[offset] === ',') offset++;
    }
    return { values: parsed, tokens };
}

export const parseFTBJSON5 = source => inspectFTBJSON5(source).values;

export function applyFTBJSON5Translations(source, translations) {
    const { values, tokens } = inspectFTBJSON5(source);
    validateTranslationShape(values, translations);
    let output = source;
    for (const token of [...tokens].reverse()) {
        const original = token.index === undefined ? values[token.key] : values[token.key][token.index];
        const translated = token.index === undefined ? translations[token.key] : translations[token.key][token.index];
        if ((!original.trim() && translated !== original) || (original.trim() && !translated.trim())) throw new Error('FTB JSON5: se alteró una línea vacía o se perdió su texto.');
        validateVariables(original, translated);
        if (translated === original) continue;
        const encoded = JSON.stringify(translated).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
        output = output.slice(0, token.start) + encoded + output.slice(token.end);
    }
    const reloaded = parseFTBJSON5(output);
    if (Object.entries(translations).some(([key, value]) => JSON.stringify(reloaded[key]) !== JSON.stringify(value))) throw new Error('FTB JSON5: la reconstrucción no coincide con la traducción.');
    return output;
}
