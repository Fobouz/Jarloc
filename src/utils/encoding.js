/**
 * Decodifica un Uint8Array a string, intentando detectar si es UTF-8 o Windows-1252.
 * @param {Uint8Array} buffer 
 * @returns {string}
 */
export const decodeText = (buffer) => {
    // 1. Try to decode as UTF-8
    try {
        const decoder = new TextDecoder('utf-8', { fatal: true });
        return decoder.decode(buffer);
    } catch {
        // 2. If it fails (fatal: true throws on invalid sequences), fallback to Windows-1252
        console.warn("UTF-8 decoding failed, falling back to Windows-1252");
        const decoder = new TextDecoder('windows-1252');
        return decoder.decode(buffer);
    }
};
