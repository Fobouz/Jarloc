/**
 * patchouliProcessor.js
 * Handles extraction and reconstruction of Patchouli book data.
 */

import { protectVariables, restoreVariables, validateVariables } from '../../utils/tokenizer.js';

// Kept for callers outside the translation hook; both paths share one contract.
export const protectPatchouliMacros = protectVariables;
export const restorePatchouliMacros = restoreVariables;

/**
 * Extracts translatable strings from a Patchouli entry/category JSON.
 * Returns a flat object: { "path.to.key": "Value" }
 */
export const extractPatchouliStrings = (jsonObj, prefix = '') => {
    let result = {};

    // Fields we care about in Patchouli
    const TARGET_FIELDS = ['name', 'description', 'title', 'text', 'header'];

    const traverse = (obj, currentPath) => {
        if (Array.isArray(obj)) {
            const isPagesArray = currentPath === 'pages' || currentPath.endsWith('.pages');
            obj.forEach((item, index) => {
                const itemPath = `${currentPath}[${index}]`;
                if (isPagesArray && typeof item === 'string') {
                    result[itemPath] = item;
                } else {
                    traverse(item, itemPath);
                }
            });
        } else if (typeof obj === 'object' && obj !== null) {
            for (const key in obj) {
                const newPath = currentPath ? `${currentPath}.${key}` : key;
                if (TARGET_FIELDS.includes(key) && typeof obj[key] === 'string') {
                    result[newPath] = obj[key];
                } else {
                    traverse(obj[key], newPath);
                }
            }
        }
    };

    traverse(jsonObj, prefix);
    return result;
};

/**
 * Applies translations back to the Patchouli JSON.
 */
export const applyPatchouliTranslations = (originalJson, translations) => {
    const newObj = JSON.parse(JSON.stringify(originalJson));

    const setDeep = (obj, path, value) => {
        const parts = path.split(/\.|\[|\]/).filter(p => p);
        let current = obj;
        for (let i = 0; i < parts.length - 1; i++) {
            current = current[parts[i]];
        }
        current[parts[parts.length - 1]] = value;
    };

    const allowed = extractPatchouliStrings(originalJson);
    if (!translations || typeof translations !== 'object' || Array.isArray(translations)) {
        throw new Error('Las traducciones Patchouli deben ser un objeto.');
    }
    for (const [path, value] of Object.entries(translations)) {
        const parts = path.split(/\.|\[|\]/).filter(Boolean);
        if (!Object.hasOwn(allowed, path) || parts.some(p => ['__proto__', 'prototype', 'constructor'].includes(p))) {
            throw new Error(`Campo Patchouli no traducible: ${path}`);
        }
        if (typeof value !== 'string') {
            throw new Error(`La traducción de ${path} debe ser texto.`);
        }
        try { validateVariables(allowed[path], value); }
        catch { throw new Error(`La traducción de ${path} modificó macros, variables o códigos de formato.`); }
        setDeep(newObj, path, value);
    }

    return newObj;
};
