import knownMetadata from './knownLanguageMetadata.json' with { type: 'json' };

const COMMENT_KEY_RE = /^(?:_+|#+)comment\d*_*$/i;
const MOD_LANG_JSON_PATH_RE = /(?:^|:)assets\/[^/]+\/lang\/[^/]+\.json$/i;

export function partitionLanguageDocument(source, resourcePath) {
    if (!source || typeof source !== 'object' || Array.isArray(source)) return { texts: source, metadata: {} };
    const proto = Object.getPrototypeOf(source);
    if (proto !== Object.prototype && proto !== null) return { texts: source, metadata: {} };
    const rule = knownMetadata.sources.find(rule => resourcePath === rule.path || resourcePath?.endsWith(':' + rule.path));
    const isModLangPath = MOD_LANG_JSON_PATH_RE.test(resourcePath || '');
    if (!rule && !isModLangPath) return { texts: source, metadata: {} };
    const metadataKeys = new Set(rule?.metadataKeys || []);
    const isMetadataEntry = ([key, value]) =>
        metadataKeys.has(key) || (isModLangPath && COMMENT_KEY_RE.test(key) && typeof value === 'string');
    const entries = Object.entries(source);
    return {
        texts: Object.fromEntries(entries.filter(entry => !isMetadataEntry(entry))),
        metadata: Object.fromEntries(entries.filter(entry => isMetadataEntry(entry)))
    };
}

// Inspect flat Minecraft language JSON without silently losing duplicate definitions.
export function inspectLanguageJSON(content, { skipNonStringValues = false } = {}) {
    const raw = typeof content === 'string' && content.startsWith('\uFEFF') ? content.slice(1) : content;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('El idioma debe ser un objeto JSON plano.');
    const string = /"(?:\\[\s\S]|[^"\\])*"/y;
    let offset = 0;
    const whitespace = () => { while (/\s/.test(raw[offset] || 'x')) offset++; };
    const readString = () => {
        string.lastIndex = offset;
        const match = string.exec(raw);
        if (!match) throw new Error('El idioma debe contener únicamente claves y valores de texto.');
        offset = string.lastIndex;
        return JSON.parse(match[0]);
    };
    const skipJsonValue = () => {
        const start = offset;
        if (raw[offset] === '{' || raw[offset] === '[') {
            let depth = 0;
            while (offset < raw.length) {
                if (raw[offset] === '"') {
                    string.lastIndex = offset;
                    const match = string.exec(raw);
                    if (!match) break;
                    offset = string.lastIndex;
                    continue;
                }
                if (raw[offset] === '{' || raw[offset] === '[') depth++;
                else if (raw[offset] === '}' || raw[offset] === ']') depth--;
                offset++;
                if (depth === 0) break;
            }
        } else {
            while (offset < raw.length && !/[\s,}]/.test(raw[offset])) offset++;
        }
        return JSON.parse(raw.slice(start, offset));
    };
    whitespace(); offset++; whitespace(); // JSON.parse already checked syntax.
    const entries = [];
    const skippedNonStringKeys = [];
    const definitions = new Map();
    while (raw[offset] !== '}') {
        const key = readString(); whitespace(); offset++; whitespace();
        let defValue;
        if (skipNonStringValues && raw[offset] !== '"') {
            defValue = skipJsonValue();
            skippedNonStringKeys.push(key);
        } else {
            defValue = readString();
            entries.push([key, defValue]);
        }
        if (!definitions.has(key)) definitions.set(key, []);
        definitions.get(key).push(defValue);
        whitespace();
        if (raw[offset] === '}') break;
        offset++; whitespace();
    }
    const duplicates = [...definitions].filter(([, values]) => values.length > 1).map(([key, values]) => ({ key, values }));
    return { entries, duplicates, uniqueKeys: definitions.size, skippedNonStringKeys };
}

export const KNOWN_LANGUAGE_REPAIRS = Object.freeze([
    Object.freeze({
        path: 'assets/irons_spellbooks/lang/en_us.json',
        sha256: 'ae91587d999c8af60cebf1b2a01e782c4bb86a641c2ef78501711da6161ce3b5',
        key: 'death.attack.blood_magic',
        values: Object.freeze(['%1$s blood magic 1', "%1$s was killed by %2$s's blood magic"]),
        selected: 1,
        reason: 'Iron’s Spellbooks 1.20.1-3.16.2: conservar la segunda definición completa y registrar la definición de prueba descartada.'
    })
]);

export async function parseModLanguageJSON(content, path, onRepair = () => {}, { skipNonStringValues = MOD_LANG_JSON_PATH_RE.test(path || '') } = {}) {
    const inspected = inspectLanguageJSON(content, { skipNonStringValues });
    const raw = typeof content === 'string' && content.startsWith('\uFEFF') ? content.slice(1) : content;
    const resolutions = new Map();
    const repairs = [];
    if (inspected.duplicates.length) {
        const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
        const hash = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
        for (const duplicate of inspected.duplicates) {
            const metadata = knownMetadata.sources.find(rule => rule.path === path && rule.sha256 === hash && rule.metadataKeys.includes(duplicate.key));
            const isModComment = MOD_LANG_JSON_PATH_RE.test(path || '') && COMMENT_KEY_RE.test(duplicate.key);
            const hasNonString = duplicate.values.some(value => typeof value !== 'string');
            const repair = hasNonString && !metadata && !isModComment ? null : metadata ? {
                path, sha256: hash, key: duplicate.key, values: duplicate.values,
                selected: duplicate.values.length - 1, kind: 'metadata',
                reason: 'Comentarios de organización verificados por hash: conservar la última definición y todas las anteriores en el diagnóstico; no traducir estos campos.'
            } : (!hasNonString && KNOWN_LANGUAGE_REPAIRS.find(rule => rule.path === path && rule.sha256 === hash && rule.key === duplicate.key && JSON.stringify(rule.values) === JSON.stringify(duplicate.values))) || (isModComment ? {
                path, sha256: hash, key: duplicate.key, values: duplicate.values,
                selected: duplicate.values.length - 1, kind: 'metadata',
                reason: 'Comentarios de organización en archivo de idioma de mod: conservar la última definición y registrar las anteriores en el diagnóstico; no traducir estos campos.'
            } : null);
            if (!repair) throw new Error(`Claves duplicadas sin resolución verificada en ${path}: ${duplicate.key}`);
            const chosen = repair.values[repair.selected];
            resolutions.set(duplicate.key, typeof chosen === 'string' ? chosen : undefined);
            repairs.push({ ...repair, discarded: repair.values.filter((_, i) => i !== repair.selected) });
        }
    }
    const resolvedEntries = inspected.entries
        .map(([key, value]) => [key, resolutions.has(key) ? resolutions.get(key) : value])
        .filter(([, value]) => typeof value === 'string');
    if (inspected.skippedNonStringKeys.length > 0 && resolvedEntries.length === 0) {
        throw new Error('El idioma debe contener únicamente claves y valores de texto.');
    }
    if (inspected.skippedNonStringKeys.length > 0) {
        const sample = inspected.skippedNonStringKeys.slice(0, 5).join(', ');
        const suffix = inspected.skippedNonStringKeys.length > 5 ? ', ...' : '';
        repairs.push({
            path,
            kind: 'non-string-values',
            keys: inspected.skippedNonStringKeys,
            reason: `Se omitieron ${inspected.skippedNonStringKeys.length} entradas no textuales (${sample}${suffix}); se conservan desde el mod original.`
        });
    }
    const value = Object.fromEntries(resolvedEntries);
    for (const repair of repairs) onRepair(repair);
    return value;
}
