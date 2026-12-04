import { readSNBTStrings } from './snbtStrings.js';

export const TECHNICAL_SNBT_ANCESTORS = new Set([
    'item',
    'tag',
    'components',
    'nbt',
    'icon',
    'forgecaps',
    'block_entity_tag',
    'entity_tag',
    'fluid',
    'advancement',
    'criterion',
    'command',
    'dimension',
    'biome',
    'structure',
]);

// src/core/parsers/snbtUtils.js

/**
 * Genera una clave única (hash) corta basada en el texto.
 * Ejemplo: "Hola Mundo" -> "a1b2c3"
 */
export const generateHash = (str) => {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        const char = str.charCodeAt(i);
        hash = (hash << 5) - hash + char;
        hash = hash & hash; // Convertir a 32bit integer
    }
    // Convertimos a hex y tomamos los últimos 8 caracteres para que sea corto
    return Math.abs(hash).toString(16).substring(0, 8);
};

/**
 * Analiza un archivo SNBT y devuelve estadísticas SIN modificar el contenido.
 * Útil para debug.
 */
export const analyzeSNBTStats = (fileContent) => {
    const stats = {
        hasTitles: false,
        hasSubtitles: false,
        hasDescriptions: false,
        hasText: false,
        hasLore: false,
        totalQuests: 0,
        totalStringsFound: 0,
        fieldsDetected: [],
    };

    // Contar quests (bloques con id: "xxx")
    const questIds = fileContent.match(/\bid\s*:\s*"[A-F0-9]+"/g);
    stats.totalQuests = questIds ? questIds.length : 0;

    // Detectar campos de texto
    if (/(title)\s*:\s*"([^"]{2,})"/.test(fileContent)) {
        stats.hasTitles = true;
        stats.fieldsDetected.push('title');
    }
    if (/(subtitle)\s*:\s*"([^"]{2,})"/.test(fileContent)) {
        stats.hasSubtitles = true;
        stats.fieldsDetected.push('subtitle');
    }
    if (/description\s*:\s*\[/.test(fileContent)) {
        stats.hasDescriptions = true;
        stats.fieldsDetected.push('description');
    }
    if (/\btext\s*:\s*"([^"]{2,})"/.test(fileContent)) {
        stats.hasText = true;
        stats.fieldsDetected.push('text');
    }
    if (/\blore\s*:\s*\[/.test(fileContent)) {
        stats.hasLore = true;
        stats.fieldsDetected.push('lore');
    }

    return stats;
};

/**
 * Procesa el contenido de un archivo SNBT (texto plano).
 * 1. Busca títulos, subtítulos, descripciones, textos y lore.
 * 2. Extrae el texto en inglés.
 * 3. Lo reemplaza por una clave {quest.id}.
 * 4. Devuelve el archivo modificado, mapa de traducciones y estadísticas.
 */
export const processSNBT = (fileContent, chapterName) => {
    const translations = {};
    const replacements = [];
    for (const token of readSNBTStrings(fileContent)) {
        const ancestors = (token.path || []).slice(0, -1);
        if (ancestors.some(segment => TECHNICAL_SNBT_ANCESTORS.has(segment.toLowerCase()))) continue;
        const { text, field, start, end, arrayElement } = token;
        const simple = ['title', 'subtitle', 'text'].includes(field);
        if (!simple && !['description', 'lore'].includes(field)) continue;
        if (simple === arrayElement) continue;
        if (!text.trim() || (text.startsWith('{') && text.endsWith('}'))) continue;
        if (/^[A-F0-9]{8,}$/.test(text)) continue;
        if (text.includes(':') && !text.includes(' ')) continue;
        if (simple && (text.includes('/') || text.includes('\\'))) continue;
        const langKey = 'quest.' + chapterName + '.' + (simple ? field : 'desc') + '.' + generateHash(text);
        if (Object.hasOwn(translations, langKey) && translations[langKey] !== text) {
            throw new Error('SNBT: colisión de textos en ' + langKey);
        }
        Object.defineProperty(translations, langKey, { value: text, enumerable: true, configurable: true });
        replacements.push({ start, end, value: JSON.stringify('{' + langKey + '}') });
    }
    let modifiedContent = fileContent;
    for (const { start, end, value } of replacements.reverse()) {
        modifiedContent = modifiedContent.slice(0, start) + value + modifiedContent.slice(end);
    }
    return { snbt: modifiedContent, keys: translations };
};

/**
 * Parsea un archivo SNBT de localización de FTB Quests (formato lang).
 * Formato esperado:
 *   quest.ID.title: "Texto"
 *   quest.ID.quest_desc: ["Línea 1", "Línea 2"]
 *   task.ID.title: "Texto"
 *   chapter.ID.title: "Texto"
 * 
 * Devuelve un mapa de { clave: texto } para traducción.
 */
export const parseLangSNBT = (fileContent) => {
    const translations = {};

    const entry = /\s*([\w.]+)\s*:\s*("(?:[^"\\]|\\.)*"|\[(?:"(?:[^"\\]|\\.)*"|[^"\]])*\])\s*,?/y;
    let text = fileContent.trim();
    if (text.startsWith('{') && text.endsWith('}')) text = text.slice(1, -1);
    let offset = 0;
    while (offset < text.length) {
        if (!text.slice(offset).trim()) break;
        entry.lastIndex = offset;
        const match = entry.exec(text);
        if (!match) throw new Error('SNBT lang: sintaxis no soportada en posicion ' + offset);
        let value;
        if (match[2].startsWith('[')) {
            const inner = match[2].slice(1, -1);
            const strings = inner.match(/"(?:[^"\\]|\\.)*"/g) || [];
            if (inner.replace(/"(?:[^"\\]|\\.)*"/g, '').replace(/[\s,]/g, '')) throw new Error('SNBT: array no textual');
            value = strings.map(str => JSON.parse(str));
        } else value = JSON.parse(match[2]);
        if (Object.hasOwn(translations, match[1])) throw new Error('SNBT: clave duplicada ' + match[1]);
        Object.defineProperty(translations, match[1], {value, enumerable:true});
        offset = entry.lastIndex;
    }

    return translations;
};

/**
 * Genera un archivo SNBT de lang traducido a partir de un mapa de traducciones.
 * Reconstituye el formato original del FTB Quests lang SNBT.
 */
export const buildLangSNBT = (translations) => {
    const lines = ['{'];

    const sanitize = str => { if (typeof str !== 'string') throw new Error('SNBT: valor no textual'); return JSON.stringify(str).slice(1, -1); };

    const keys = Object.keys(translations).sort();
    for (const key of keys) {
        const value = translations[key];
        if (Array.isArray(value)) {
            // Array de strings → quest_desc/subtitle format
            if (value.length === 1) {
                lines.push(`\t${key}: ["${sanitize(value[0])}"]`);
            } else {
                lines.push(`\t${key}: [`);
                for (const v of value) {
                    lines.push(`\t\t"${sanitize(v)}"`);
                }
                lines.push(`\t]`);
            }
        } else {
            // String simple → title format
            lines.push(`\t${key}: "${sanitize(value)}"`);
        }
    }

    lines.push('}');
    return lines.join('\r\n') + '\r\n';
};
