/**
 * Parses a .lang file content into a JSON object.
 * Format: key=value
 * Ignores lines starting with # or //
 * 
 * @param {string} content - The raw content of the .lang file
 * @returns {object} - Key-value pairs
 */
export const parseLang = (content) => {
    const lines = content.split(/\r?\n/);
    const result = {};

    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) {
            continue;
        }

        const separatorIndex = trimmed.indexOf('=');
        if (separatorIndex !== -1) {
            const key = trimmed.substring(0, separatorIndex).trim();
            const value = trimmed.substring(separatorIndex + 1).trim();
            result[key] = value;
        }
    }

    return result;
};

/**
 * Converts a JSON object back to .lang file format.
 * 
 * @param {object} json - The key-value pairs
 * @returns {string} - The .lang file content
 */
export const stringifyLang = (json) => {
    return Object.entries(json)
        .map(([key, value]) => `${key}=${value}`)
        .join('\n');
};
