// Read FTB's SNBT without serializing it: callers replace only selected string
// ranges, leaving technical data and formatting byte-for-byte intact.
export function readSNBTStrings(source) {
    let offset = 0;
    const fields = [];
    const fail = message => { throw new Error(`SNBT: ${message} en posición ${offset}`); };
    function space() {
        while (offset < source.length) {
            if (/\s/.test(source[offset])) offset++;
            else if (source[offset] === '#' || source.startsWith('//', offset)) {
                while (offset < source.length && source[offset] !== '\n') offset++;
            } else if (source.startsWith('/*', offset)) {
                const end = source.indexOf('*/', offset + 2);
                if (end < 0) fail('comentario sin cerrar');
                offset = end + 2;
            } else break;
        }
    }
    function string() {
        const start = offset;
        const quote = source[offset++];
        let text = '';
        while (offset < source.length) {
            const char = source[offset++];
            if (char === quote) return { start, end: offset, text };
            if (char === '\n' || char === '\r') fail('salto de línea sin escapar');
            if (char !== '\\') { text += char; continue; }
            if (offset >= source.length) fail('escape incompleto');
            const escaped = source[offset++];
            const escapes = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '\\': '\\', '"': '"' };
            if (!Object.hasOwn(escapes, escaped)) fail('escape no soportado');
            text += escapes[escaped];
        }
        fail('cadena sin cerrar');
    }
    function bare(key = false) {
        const start = offset;
        while (offset < source.length && !/[\s{},[\]"']/.test(source[offset]) && (!key || source[offset] !== ':')) offset++;
        if (offset === start) fail('valor o clave ausente');
        return source.slice(start, offset);
    }
    function value(depth, field, arrayElement = false, path = []) {
        if (depth > 256) fail('anidación excesiva');
        space();
        const char = source[offset];
        if (char === '"' || char === "'") {
            const token = string();
            if (field) fields.push({ ...token, field, arrayElement, path: [...path] });
        } else if (char === '{') compound(depth + 1, path);
        else if (char === '[') {
            offset++;
            space();
            // Typed numeric arrays are technical data, never text.
            const typed = /^[BIL];/i.test(source.slice(offset, offset + 2));
            if (typed) offset += 2;
            while (true) {
                space();
                if (source[offset] === ']') { offset++; break; }
                value(depth + 1, typed || arrayElement ? undefined : field, true, path);
                const end = offset;
                space();
                if (source[offset] === ',') offset++;
                else if (source[offset] !== ']' && offset === end) fail('separador ausente');
            }
        } else bare();
    }
    function compound(depth, path = []) {
        offset++;
        const keys = new Set();
        while (true) {
            space();
            if (source[offset] === '}') { offset++; return; }
            const key = source[offset] === '"' || source[offset] === "'" ? string().text : bare(true);
            if (keys.has(key)) fail('clave duplicada');
            keys.add(key);
            space();
            if (source[offset++] !== ':') fail('falta dos puntos');
            value(depth, key, false, [...path, key]);
            const end = offset;
            space();
            if (source[offset] === ',') offset++;
            else if (source[offset] !== '}' && offset === end) fail('separador ausente');
        }
    }
    space();
    if (source[offset] !== '{') fail('se esperaba un objeto');
    compound(0, []);
    space();
    if (offset !== source.length) fail('contenido adicional');
    return fields;
}
