/** Protect formatting codes and macros in one pass, with a unique token namespace. */
const PRINTF_IMPLICIT = /^%(?!\d+\$)[-+#0,(]*(?:\d+)?(?:\.\d+)?[sdifegxobch]$/i;
const VARIABLE = /§[0-9a-fk-or]|&#[0-9a-f]{6}|&[0-9a-fk-or]|%%|%(?:\d+\$)?[-+#0,(]*(?:\d+)?(?:\.\d+)?[sdifegxobch]|\{\d+\}|\{@pagebreak\}|\{image:[^}]*\}|<[^>]+>|\$\([^)]*\)|\[\[VAR_\d+\]\]|\[\[JARLOC_[0-9a-f]{32}_\d+\]\]/gi;
const TOKEN = /\[\[JARLOC_[0-9a-f]{32}_\d+\]\]/g;

const variablesIn = text => typeof text === 'string' ? text.match(VARIABLE) || [] : [];
const validateVariableLists = (expected, actual) => {
    if (JSON.stringify([...expected].sort()) !== JSON.stringify([...actual].sort())) throw new Error('Variables o macros alteradas.');
    const implicit = values => values.filter(value => PRINTF_IMPLICIT.test(value));
    if (JSON.stringify(implicit(expected)) !== JSON.stringify(implicit(actual))) throw new Error('Orden de variables sin índice alterado.');
};

export const validateVariables = (source, translated) => validateVariableLists(variablesIn(source), variablesIn(translated));

export const validateLineBreaks = (source, translated) => {
    if (typeof source === 'string' && typeof translated === 'string' &&
        (source.match(/\r?\n/g) || []).length !== (translated.match(/\r?\n/g) || []).length) {
        throw new Error('Saltos de línea alterados.');
    }
};

export const protectVariables = (text) => {
    if (typeof text !== 'string') return { protectedText: text, map: {} };
    let namespace;
    do {
        namespace = `[[JARLOC_${crypto.randomUUID().replaceAll('-', '')}_`;
    } while (text.includes(namespace));
    const map = {};
    let index = 0;
    const protectedText = text.replace(VARIABLE, match => {
        const token = `${namespace}${index++}]]`;
        map[token] = match;
        return token;
    });
    return { protectedText, map };
};

export const restoreVariables = (text, map) => {
    if (typeof text !== 'string') return text;
    for (const token of text.match(TOKEN) || []) {
        if (!Object.hasOwn(map, token)) throw new Error(`Marcador protegido inesperado: ${token}`);
    }
    let result = text;
    for (const [token, original] of Object.entries(map)) {
        if (result.split(token).length !== 2) throw new Error(`Marcador protegido ausente o duplicado: ${token}`);
        result = result.replace(token, () => original);
    }
    validateVariableLists(Object.values(map), variablesIn(result));
    return result;
};
