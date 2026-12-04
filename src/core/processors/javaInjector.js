/**
 * javaInjector.js
 * Handles parsing and modifying Java .class files to translate hardcoded strings.
 * Uses CheerpJ + ASM (via asmWrapper) to manipulate the bytecode.
 */

import { extractStringsWithASM, injectStringsWithASM } from '../cheerpj/asmWrapper';

// Blacklist of technical Java attributes and common variable names
// We still use this to filter the raw strings extracted by ASM
const IGNORED_STRINGS = new Set([
    'Code', 'LineNumberTable', 'LocalVariableTable', 'SourceFile', 'InnerClasses', 'EnclosingMethod',
    'Synthetic', 'Signature', 'Deprecated', 'RuntimeVisibleAnnotations', 'RuntimeInvisibleAnnotations',
    'RuntimeVisibleParameterAnnotations', 'RuntimeInvisibleParameterAnnotations', 'AnnotationDefault',
    'BootstrapMethods', 'MethodParameters', 'NestHost', 'NestMembers', 'StackMapTable', 'ConstantValue',
    'Exceptions', 'this', 'var', 'val', 'modid', 'bus', 'value', 'main', '<init>', '<clinit>'
]);

// Heuristics to identify "user-facing" strings
const isTranslatableString = (str) => {
    if (!str || typeof str !== 'string') return false;
    if (str.length < 3) return false; // Too short

    // Check blacklist
    if (IGNORED_STRINGS.has(str)) return false;

    // Technical symbols often found in signatures/descriptors
    if (str.includes(';') || str.includes('/') || str.includes('<') || str.includes('>') || str.includes('(') || str.includes(')') || str.includes('[')) return false;

    // Java internal types / Registry names
    if (str.startsWith('L') && str.length > 10 && !str.includes(' ')) return false; // Likely a class descriptor
    if (str.startsWith('minecraft:')) return false;

    // CONSTANT_NAMES (All caps with underscores) - likely enums or constants
    // We allow them if they have spaces (e.g. "SOME TITLE") but reject strict constants "SOME_CONSTANT"
    if (/^[A-Z0-9_]+$/.test(str) && !str.includes(' ')) return false;

    // CamelCase variables (starts with lowercase, no spaces, has uppercase) - likely internal variables
    // e.g. "clientModEvents", "init"
    // But allow simple lowercase words like "bison" or snake_case "bison_burger"
    if (!str.includes(' ') && /^[a-z]/.test(str)) {
        // If it has uppercase letters inside, it's likely camelCase variable -> Reject
        if (/[A-Z]/.test(str)) return false;

        // If it's purely lowercase or snake_case, we ACCEPT it (it might be an ID like 'bison_burger' which the user wants to translate)
        // This is a trade-off: we might catch some variables, but better than missing content.
    }

    // Must contain at least one letter
    if (!/[a-zA-Z]/.test(str)) return false;

    return true;
};

/**
 * Extracts translatable strings from a .class file buffer using ASM.
 * Returns an object { "Original String": "Original String" }
 * We use the content as the key to support global replacement.
 */
export const extractJavaStrings = async (buffer, fileName, log) => {
    try {
        // asmWrapper returns an array of unique strings found in LDC instructions
        const rawStrings = await extractStringsWithASM(buffer, fileName, log);
        const strings = {};

        rawStrings.forEach(str => {
            if (isTranslatableString(str)) {
                // Use the string content itself as the key
                // This means if "Hello" appears 10 times, it appears once here.
                // And translating it will replace all 10 instances.
                Object.defineProperty(strings, str, { value: str, enumerable: true, configurable: true, writable: true });
                if (log) log(`[Filter] Aceptado: "${str}"`, 'success');
            } else {
                if (log) log(`[Filter] Rechazado: "${str}"`, 'warning');
            }
        });

        return strings;
    } catch (e) {
        console.warn(`Failed to parse class file ${fileName}:`, e);
        if (log) log(`Error parseando ${fileName}: ${e.message}`, 'error');
        throw e;
    }
};

/**
 * Injects translations back into the .class file buffer using ASM.
 * Returns a new Buffer (Uint8Array) with the modified class.
 */
export const injectJavaTranslations = async (buffer, translations, fileName, log) => {
    try {
        // translations is { "Original String": "Translated String" }
        return await injectStringsWithASM(buffer, translations, fileName, log);
    } catch (e) {
        console.error(`Failed to inject into ${fileName}:`, e);
        if (log) log(`Error inyectando en ${fileName}: ${e.message}`, 'error');
        throw e;
    }
};
