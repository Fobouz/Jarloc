/**
 * configProcessor.js
 * Logic for extracting translatable strings from configuration files (TOML)
 * and applying translations back to them.
 */

// Heuristics to identify if a string is "translatable text" vs "technical ID/value"
const isTranslatable = (key, value) => {
    if (typeof value !== 'string') return false;

    // 1. Ignore empty strings
    if (!value.trim()) return false;

    // 2. Ignore resource IDs (e.g., minecraft:stone, modid:item)
    if (/^[a-z0-9_.-]+:[a-z0-9_.-]+$/.test(value)) return false;

    // 3. Ignore single words that look like internal keys (no spaces, camelCase or snake_case)
    // UNLESS the key suggests it's a name/title/message
    const hasSpaces = value.includes(' ');
    if (!hasSpaces) {
        const keyLower = key.toLowerCase();
        const allowedKeys = ['name', 'title', 'message', 'description', 'tooltip', 'header', 'footer'];
        const isAllowedKey = allowedKeys.some(k => keyLower.includes(k));
        if (!isAllowedKey) return false;
    }

    // 4. Ignore values that look like file paths or URLs
    if (value.includes('/') || value.includes('\\') || value.startsWith('http')) return false;

    // 5. Ignore values that are just numbers or booleans as strings
    if (/^(true|false|[\d.]+)$/i.test(value)) return false;

    return true;
};

/**
 * Recursively traverses the object and extracts translatable strings.
 * Returns a flat object: { "path.to.key": "Value" }
 */
export const extractTranslatableStrings = (obj, prefix = '') => {
    let result = {};

    for (const key in obj) {
        const value = obj[key];
        const currentPath = prefix ? `${prefix}.${key}` : key;

        if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
            // Recurse into objects
            const nested = extractTranslatableStrings(value, currentPath);
            Object.assign(result, nested);
        } else if (Array.isArray(value)) {
            // Handle arrays of strings
            value.forEach((item, index) => {
                if (isTranslatable(key, item)) {
                    result[`${currentPath}[${index}]`] = item;
                }
            });
        } else {
            // Handle primitives
            if (isTranslatable(key, value)) {
                result[currentPath] = value;
            }
        }
    }

    return result;
};

/**
 * Applies translations back to the original object structure.
 * 
 * @param {object} originalObj - The original parsed TOML object
 * @param {object} translations - Flat object { "path.to.key": "Translated Value" }
 * @returns {object} - A deep copy of originalObj with translations applied
 */
export const applyTranslationsToConfig = (originalObj, translations) => {
    // Deep copy to avoid mutating original
    const newObj = JSON.parse(JSON.stringify(originalObj));

    for (const path in translations) {
        const translatedValue = translations[path];
        setDeepValue(newObj, path, translatedValue);
    }

    return newObj;
};

// Helper to set value by dot notation path (handling array indices like [0])
const setDeepValue = (obj, path, value) => {
    const parts = path.split(/\.|\[|\]/).filter(p => p); // Split by . [ ] and remove empty
    let current = obj;

    for (let i = 0; i < parts.length - 1; i++) {
        const part = parts[i];
        if (current[part] === undefined) return; // Should not happen if structure matches
        current = current[part];
    }

    const lastPart = parts[parts.length - 1];
    if (current && current[lastPart] !== undefined) {
        current[lastPart] = value;
    }
};
