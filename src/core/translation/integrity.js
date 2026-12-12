import { protectVariables, restoreVariables, validateLineBreaks } from '../../utils/tokenizer.js';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export const createOperationGate = () => {
    let generation = 0;
    return { start: () => {
        const mine = ++generation;
        return () => mine === generation;
    } };
};

export const validateTranslationShape = (source, translated, path = '$') => {
    if (typeof source === 'string') {
        if (typeof translated !== 'string') throw new Error(`Tipo de traducción inválido en ${path}`);
        if (source.trim().length > 0 && translated.trim().length === 0) throw new Error(`Traducción vacía en ${path}`);
        return;
    }
    if (Array.isArray(source)) {
        if (!Array.isArray(translated) || translated.length !== source.length) throw new Error(`Lista incompleta o inválida en ${path}`);
        source.forEach((item, index) => validateTranslationShape(item, translated[index], `${path}[${index}]`));
        return;
    }
    if (isObject(source)) {
        if (!isObject(translated)) throw new Error(`Objeto inválido en ${path}`);
        const expected = Object.keys(source);
        const actual = Object.keys(translated);
        if (expected.length !== actual.length || expected.some(key => !Object.hasOwn(translated, key))) throw new Error(`Claves faltantes o adicionales en ${path}`);
        for (const key of expected) validateTranslationShape(source[key], translated[key], `${path}.${key}`);
        return;
    }
    if (source !== translated) throw new Error(`Valor no traducible alterado en ${path}`);
};

export const prepareTranslation = source => {
    const maps = new Map();
    const visit = (value, path) => {
        if (typeof value === 'string') {
            const { protectedText, map } = protectVariables(value);
            maps.set(JSON.stringify(path), map);
            return protectedText;
        }
        if (Array.isArray(value)) return value.map((item, index) => visit(item, [...path, index]));
        if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, visit(item, [...path, key])]));
        return value;
    };
    return { protectedSource: visit(source, []), maps };
};

export const finalizeTranslation = (source, translated, maps) => {
    validateTranslationShape(source, translated);
    const visit = (src, value, path) => {
        if (typeof value === 'string') {
            validateLineBreaks(src, value);
            return restoreVariables(value, maps.get(JSON.stringify(path)) || {});
        }
        if (Array.isArray(value)) return value.map((item, index) => visit(src[index], item, [...path, index]));
        if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, visit(src[key], item, [...path, key])]));
        return value;
    };
    return visit(source, translated, []);
};

export const translateChunks = async ({ chunks, splitType, translate, status, wait = () => Promise.resolve(), onChunk = () => {} }) => {
    const parts = [];
    for (let index = 0; index < chunks.length; index++) {
        while (status() === 'paused') await wait();
        if (status() === 'stopped') throw new Error('Traducción detenida por el usuario.');
        onChunk(index, chunks.length);
        const translated = await translate(chunks[index]);
        if (status() === 'stopped') throw new Error('Traducción detenida por el usuario.');
        validateTranslationShape(chunks[index], translated);
        parts.push(translated);
    }
    if (status() === 'stopped') throw new Error('Traducción detenida por el usuario.');
    return splitType === 'list' ? parts.flat() : splitType === 'dict' ? Object.fromEntries(parts.flatMap(Object.entries)) : parts[0];
};
