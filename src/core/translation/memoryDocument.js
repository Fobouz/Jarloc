// API requests retain complete subtrees. Partial nested arrays/objects are sent
// intact rather than inventing a sparse representation the provider may alter.
export function partitionMemoryDocument(source, getSaved, validate = () => {}) {
    let reused = 0;
    const recover = (value, path) => {
        if (typeof value === 'string') {
            const saved = getSaved(path);
            if (saved === undefined) throw new Error('Texto pendiente');
            validate(path, saved);
            reused++;
            return saved;
        }
        if (Array.isArray(value)) return value.map((child, index) => recover(child, [...path, index]));
        if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, recover(child, [...path, key])]));
        return value;
    };
    if (!source || typeof source !== 'object' || Array.isArray(source)) return { pending: source, restored: {}, reused: 0 };
    const pending = [], restored = [];
    for (const [key, value] of Object.entries(source)) {
        const previous = reused;
        try { restored.push([key, recover(value, [key])]); }
        catch { reused = previous; pending.push([key, value]); }
    }
    return { pending: Object.fromEntries(pending), restored: Object.fromEntries(restored), reused };
}

export function documentTextEntries(value, path = []) {
    if (typeof value === 'string') return [[path, value]];
    if (!value || typeof value !== 'object') return [];
    return Object.entries(value).flatMap(([key, child]) => documentTextEntries(child, [...path, Array.isArray(value) ? Number(key) : key]));
}
