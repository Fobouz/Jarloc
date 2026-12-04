// Some published Fabric manifests contain literal line breaks in descriptions.
// Gson accepts these; JSON.parse requires their escaped spelling. Inspect only:
// never rewrite the mod JAR or alter the decoded metadata.
export function parseFabricMetadata(source) {
    let quoted = false, escaped = false, normalized = '';
    for (const char of source) {
        if (escaped) { normalized += char; escaped = false; continue; }
        if (quoted && char === '\\') { normalized += char; escaped = true; continue; }
        if (char === '"') quoted = !quoted;
        normalized += quoted && char.charCodeAt(0) < 32 ? JSON.stringify(char).slice(1, -1) : char;
    }
    const metadata = JSON.parse(normalized);
    if (!metadata || typeof metadata.id !== 'string' || typeof metadata.version !== 'string') throw new Error('Metadatos Fabric no válidos.');
    return metadata;
}
