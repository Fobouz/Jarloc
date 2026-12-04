import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { extractPatchouliStrings } from '../src/core/processors/patchouliProcessor.js';
import { parseLangSNBT } from '../src/core/parsers/snbtUtils.js';
import { readSNBTStrings } from '../src/core/parsers/snbtStrings.js';
import { inspectFTBJSON5 } from '../src/core/parsers/ftbJSON5.js';

const IGNORED_DIRS = new Set(['.git', 'node_modules', '.venv', 'venv', 'dist', 'dist-beta', 'release-review']);

const PATCHOULI_FILE_RE = /^(.*\/)?patchouli_books\/([^/]+)\/([a-z]{2,3}_[a-z0-9]{2,})\/(.+\.json)$/i;
const FTB_LANG_SNBT_RE = /^(.*\/)?ftbquests\/(?:quests\/)?lang\/([a-z]{2,3}_[a-z0-9]{2,})(\.snbt(?:_merged)?|\/.+\.snbt(?:_merged)?)$/i;
const FTB_LANG_SNBT_ANY_RE = /^(.*\/)?ftbquests\/(?:quests\/)?lang\/(.+\.snbt(?:_merged)?)$/i;
const FTB_LANG_JSON5_RE = /^(.*\/)?ftbquests\/(?:quests\/)?lang\/([a-z]{2,3}_[a-z0-9]{2,})(\.json5|\/.+\.json5)$/i;
const FTB_LANG_JSON5_ANY_RE = /^(.*\/)?ftbquests\/(?:quests\/)?lang\/(.+\.json5)$/i;
const FTB_CHAPTER_SNBT_RE = /^(.*\/)?ftbquests\/(?:quests\/)?(?:(?:chapters|chapter_groups|reward_tables)\/.+|data)\.snbt$/i;

const LEAKED_PLACEHOLDER_RE = /\[\[(?:JARLOC_[0-9a-f]{32}_\d+|VAR_\d+)\]\]/gi;
const BROKEN_SECTION_FORMAT_RE = /§(?=$|[^0-9a-fk-orA-FK-OR])/g;
const BROKEN_HEX_COLOR_RE = /&#(?![0-9a-fA-F]{6})/g;

const MIXED_PATCHOULI_PAGE_TYPES = new Set([
    'crafting',
    'patchouli:crafting',
    'smelting',
    'patchouli:smelting',
    'spotlight',
    'patchouli:spotlight',
    'image',
    'patchouli:image',
    'entity',
    'patchouli:entity',
    'multiblock',
    'patchouli:multiblock',
    'relations',
    'patchouli:relations',
    'blasting',
    'patchouli:blasting',
    'smoking',
    'patchouli:smoking',
    'campfire',
    'patchouli:campfire',
    'stonecutting',
    'patchouli:stonecutting',
    'smithing',
    'patchouli:smithing',
    'quest',
    'patchouli:quest',
]);

function normalizeRelPath(relPath) {
    return relPath.replace(/\\/g, '/').replace(/^\/+/, '');
}

function toPosix(filePath) {
    return filePath.replace(/\\/g, '/');
}

function makeFinding({ domain, severity, code, file, keyPath, message, snippet, metrics }) {
    const finding = {
        domain,
        severity,
        code,
        file,
        path: keyPath,
        message,
    };
    if (snippet !== undefined) {
        finding.snippet = snippet.length > 160 ? `${snippet.slice(0, 157)}...` : snippet;
    }
    if (metrics !== undefined) {
        finding.metrics = metrics;
    }
    return finding;
}

function extractPatchouliMacros(text) {
    const macros = [];
    for (let i = 0; i < text.length - 1; i++) {
        if (text[i] === '$' && text[i + 1] === '(') {
            const close = text.indexOf(')', i + 2);
            if (close < 0) break;
            const nested = text.indexOf('$(', i + 2);
            if (nested >= 0 && nested < close) {
                i = nested - 1;
                continue;
            }
            macros.push(text.slice(i, close + 1));
            i = close;
        }
    }
    return macros;
}

function countOccurrences(items) {
    const counts = new Map();
    for (const item of items) {
        counts.set(item, (counts.get(item) || 0) + 1);
    }
    return counts;
}

function mapsEqual(a, b) {
    if (a.size !== b.size) return false;
    for (const [k, v] of a.entries()) {
        if (b.get(k) !== v) return false;
    }
    return true;
}

function normalizeMacroForComparison(macro) {
    // $(t:tooltip text) contains user-facing text that should be translated, unlike $(l:), $(c:), $(k:).
    if (/^\$\(t:/i.test(macro)) return '$(t:<tooltip>)';
    return macro;
}

function isFunctionalMacro(macro) {
    const inner = macro.slice(2, -1);
    return /^(?:l:|t:|c:|k:|\/[ltc]|br2?$|p$|li\d*$)/i.test(inner);
}

export function estimatePatchouliMetrics(text) {
    const normalized = text
        .replace(/\$\((?:br2|p)\)/gi, '\n\n')
        .replace(/\$\((?:br|li\d*)\)/gi, '\n')
        .replace(/\$\([^)]*\)/g, '')
        .replace(/§[0-9a-fk-or]/gi, '');
    const lines = normalized.split(/\r?\n/);
    let estimatedLines = 0;
    for (const line of lines) {
        const trimmed = line.trim();
        estimatedLines += trimmed.length === 0 ? 1 : Math.ceil(trimmed.length / 22);
    }
    const visibleChars = normalized.replace(/\s+/g, ' ').trim().length;
    if (visibleChars === 0) {
        estimatedLines = 0;
    }
    return { visibleChars, estimatedLines };
}

export function checkPatchouliText(text, context = {}) {
    const {
        file = 'unknown.json',
        keyPath = 'text',
        pageType = 'patchouli:text',
        hasTitle = false,
        sourceText = undefined,
    } = context;
    const findings = [];
    if (typeof text !== 'string') return findings;

    // 1. Leaked translation placeholders
    const leaked = text.match(LEAKED_PLACEHOLDER_RE);
    if (leaked) {
        findings.push(makeFinding({
            domain: 'patchouli',
            severity: 'error',
            code: 'patchouli.leaked_placeholder',
            file,
            keyPath,
            message: `Leaked internal translation placeholder: ${leaked[0]}`,
            snippet: text,
        }));
    }

    // 2. Broken section sign formatting codes
    if (BROKEN_SECTION_FORMAT_RE.test(text)) {
        BROKEN_SECTION_FORMAT_RE.lastIndex = 0;
        findings.push(makeFinding({
            domain: 'patchouli',
            severity: 'error',
            code: 'patchouli.broken_format_code',
            file,
            keyPath,
            message: 'Broken Minecraft formatting code using "§" without a valid format character.',
            snippet: text,
        }));
    }

    // 3. Corrupted macros with stray spaces
    const malformedRe = /\$\s+\([^)]*\)|\$\(\s+[^)]*\)|\$\(\/\s+[^)]*\)|\$\([a-zA-Z]+\s+:[^)]*\)/g;
    const malformed = text.match(malformedRe);
    if (malformed) {
        findings.push(makeFinding({
            domain: 'patchouli',
            severity: 'error',
            code: 'patchouli.malformed_macro',
            file,
            keyPath,
            message: `Malformed Patchouli macro with unexpected whitespace: ${malformed[0]}`,
            snippet: text,
        }));
    }

    // 4. Scan $(...) macros for balance, empty arguments, and color codes
    const stack = [];
    let boldOpen = false;
    for (let i = 0; i < text.length - 1; i++) {
        if (text[i] !== '$' || text[i + 1] !== '(') continue;
        const close = text.indexOf(')', i + 2);
        const nested = text.indexOf('$(', i + 2);
        if (close < 0 || (nested >= 0 && nested < close)) {
            findings.push(makeFinding({
                domain: 'patchouli',
                severity: 'error',
                code: 'patchouli.unclosed_macro',
                file,
                keyPath,
                message: 'Unclosed Patchouli macro "$(..." missing closing ")".',
                snippet: text.slice(i, i + 60),
            }));
            if (nested >= 0 && (close < 0 || nested < close)) {
                i = nested - 1;
                continue;
            }
            break;
        }

        const inner = text.slice(i + 2, close);
        i = close;

        if (inner === '') {
            // "$()" is the standard Patchouli reset macro; it resets style flags like bold.
            boldOpen = false;
            continue;
        }

        if (inner.startsWith('#')) {
            if (!/^#[0-9a-fA-F]{6}$/.test(inner)) {
                findings.push(makeFinding({
                    domain: 'patchouli',
                    severity: 'error',
                    code: 'patchouli.invalid_color_macro',
                    file,
                    keyPath,
                    message: `Invalid Patchouli hex color macro "$(${inner})" (expected 6 hex digits).`,
                    snippet: text,
                }));
            }
            continue;
        }

        if (inner.startsWith('/')) {
            const closingTag = inner.slice(1).toLowerCase();
            if (!closingTag) {
                findings.push(makeFinding({
                    domain: 'patchouli',
                    severity: 'error',
                    code: 'patchouli.malformed_macro',
                    file,
                    keyPath,
                    message: 'Empty closing Patchouli macro "$(/)".',
                    snippet: text,
                }));
                continue;
            }
            const idx = stack.lastIndexOf(closingTag);
            if (idx >= 0) {
                stack.splice(idx, 1);
            } else if (closingTag === 'l' && boldOpen) {
                boldOpen = false;
            } else {
                findings.push(makeFinding({
                    domain: 'patchouli',
                    severity: 'error',
                    code: 'patchouli.unmatched_closing_macro',
                    file,
                    keyPath,
                    message: `Closing Patchouli macro "$(/${closingTag})" has no matching opening macro.`,
                    snippet: text,
                }));
            }
            continue;
        }

        if (inner === 'l') {
            boldOpen = true;
            continue;
        }

        const colonIdx = inner.indexOf(':');
        if (colonIdx >= 0) {
            const tag = inner.slice(0, colonIdx).toLowerCase();
            const arg = inner.slice(colonIdx + 1);
            if (arg.trim() === '') {
                findings.push(makeFinding({
                    domain: 'patchouli',
                    severity: 'error',
                    code: 'patchouli.empty_macro_arg',
                    file,
                    keyPath,
                    message: `Patchouli macro "$(${inner})" has an empty argument.`,
                    snippet: text,
                }));
            }
            if (tag === 'l' || tag === 't' || tag === 'c') {
                stack.push(tag);
            }
        }
    }

    if (stack.length > 0) {
        findings.push(makeFinding({
            domain: 'patchouli',
            severity: 'error',
            code: 'patchouli.unclosed_paired_macro',
            file,
            keyPath,
            message: `Unclosed paired Patchouli macro(s): ${stack.map(t => `$(${t}:...)`).join(', ')}.`,
            snippet: text,
        }));
    }

    // 5. Macro comparison against source English text
    if (typeof sourceText === 'string') {
        const expectedRaw = extractPatchouliMacros(sourceText);
        const actualRaw = extractPatchouliMacros(text);
        const expected = countOccurrences(expectedRaw.map(normalizeMacroForComparison));
        const actual = countOccurrences(actualRaw.map(normalizeMacroForComparison));
        if (!mapsEqual(expected, actual)) {
            const expectedFunc = countOccurrences(expectedRaw.filter(isFunctionalMacro).map(normalizeMacroForComparison));
            const actualFunc = countOccurrences(actualRaw.filter(isFunctionalMacro).map(normalizeMacroForComparison));
            const severity = mapsEqual(expectedFunc, actualFunc) ? 'warning' : 'error';
            findings.push(makeFinding({
                domain: 'patchouli',
                severity,
                code: 'patchouli.macro_mismatch_vs_source',
                file,
                keyPath,
                message: 'Patchouli macros differ from the English reference.',
                snippet: text,
            }));
        }
    }

    // 6. Header length & page overflow heuristics
    const metrics = estimatePatchouliMetrics(text);
    const sourceMetrics = typeof sourceText === 'string' ? estimatePatchouliMetrics(sourceText) : null;
    const charRatio = sourceMetrics && sourceMetrics.visibleChars > 0
        ? Number((metrics.visibleChars / sourceMetrics.visibleChars).toFixed(2))
        : null;
    const lineDelta = sourceMetrics ? metrics.estimatedLines - sourceMetrics.estimatedLines : null;

    const leafField = keyPath.split('.').at(-1);
    if (leafField === 'title' || leafField === 'header' || leafField === 'name') {
        if (metrics.visibleChars > 34 || (sourceMetrics && sourceMetrics.visibleChars > 0 && metrics.visibleChars > 26 && charRatio >= 1.5)) {
            findings.push(makeFinding({
                domain: 'patchouli',
                severity: 'warning',
                code: 'patchouli.long_header',
                file,
                keyPath,
                message: `Patchouli ${leafField} may truncate or wrap awkwardly (${metrics.visibleChars} visible chars).`,
                snippet: text,
                metrics: {
                    ...metrics,
                    sourceVisibleChars: sourceMetrics?.visibleChars ?? null,
                    charRatio,
                },
            }));
        }
        return findings;
    }

    const normalizedType = typeof pageType === 'string' ? pageType.toLowerCase() : 'patchouli:text';
    const isMixedPage = MIXED_PATCHOULI_PAGE_TYPES.has(normalizedType);
    const maxLines = isMixedPage ? 5 : (hasTitle ? 11 : 13);
    const maxChars = isMixedPage ? 130 : (hasTitle ? 260 : 300);
    const minBodyForRatio = isMixedPage ? 55 : 90;

    const absoluteOverflow = metrics.estimatedLines > maxLines || metrics.visibleChars > maxChars;
    const relativeOverflow = Boolean(
        sourceMetrics
        && sourceMetrics.visibleChars >= minBodyForRatio
        && (charRatio >= 1.35 || lineDelta >= 2)
        && (metrics.estimatedLines >= maxLines - 1 || metrics.visibleChars >= maxChars * 0.85),
    );

    if (absoluteOverflow || relativeOverflow) {
        findings.push(makeFinding({
            domain: 'patchouli',
            severity: 'warning',
            code: 'patchouli.possible_overflow',
            file,
            keyPath,
            message: `Possible Patchouli page overflow (~${metrics.estimatedLines}/${maxLines} lines, ${metrics.visibleChars} visible chars).`,
            snippet: text,
            metrics: {
                ...metrics,
                pageType: normalizedType,
                maxLines,
                maxChars,
                sourceVisibleChars: sourceMetrics?.visibleChars ?? null,
                sourceEstimatedLines: sourceMetrics?.estimatedLines ?? null,
                charRatio,
                lineDelta,
            },
        }));
    }

    return findings;
}

export function checkPatchouliEntry(rawContent, file, sourceRawContent = undefined) {
    let parsed;
    try {
        parsed = JSON.parse(rawContent);
    } catch (err) {
        return [makeFinding({
            domain: 'patchouli',
            severity: 'error',
            code: 'patchouli.invalid_json',
            file,
            keyPath: '$',
            message: `Invalid Patchouli JSON: ${err.message}`,
        })];
    }

    let sourceStrings = {};
    if (typeof sourceRawContent === 'string') {
        try {
            sourceStrings = extractPatchouliStrings(JSON.parse(sourceRawContent));
        } catch {
            sourceStrings = {};
        }
    }

    const strings = extractPatchouliStrings(parsed);
    const pages = Array.isArray(parsed?.pages) ? parsed.pages : [];
    const findings = [];

    for (const [keyPath, value] of Object.entries(strings)) {
        let pageType = 'patchouli:text';
        let hasTitle = false;
        if (/^pages\[(\d+)\]$/.test(keyPath)) {
            pageType = 'patchouli:text';
            hasTitle = false;
        } else {
            const pageMatch = keyPath.match(/^pages\[(\d+)\]\./);
            if (pageMatch) {
                const pageObj = pages[Number(pageMatch[1])];
                if (pageObj && typeof pageObj === 'object') {
                    pageType = pageObj.type || 'patchouli:text';
                    hasTitle = typeof pageObj.title === 'string' && pageObj.title.trim().length > 0;
                }
            }
        }
        findings.push(...checkPatchouliText(value, {
            file,
            keyPath,
            pageType,
            hasTitle,
            sourceText: Object.hasOwn(sourceStrings, keyPath) ? sourceStrings[keyPath] : undefined,
        }));
    }

    for (const [keyPath, sourceValue] of Object.entries(sourceStrings)) {
        if (!Object.hasOwn(strings, keyPath)) {
            findings.push(makeFinding({
                domain: 'patchouli',
                severity: 'error',
                code: 'patchouli.missing_source_field',
                file,
                keyPath,
                message: `Missing Patchouli key/page "${keyPath}" present in en_us reference.`,
                snippet: sourceValue,
            }));
        }
    }

    return findings;
}

function estimateFtbVisibleChars(text) {
    return text
        .replace(/\{@pagebreak\}/gi, ' ')
        .replace(/\{image:[^}]*\}/gi, ' ')
        .replace(/&#[0-9a-fA-F]{6}/g, '')
        .replace(/[&§][0-9a-fk-or]/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
        .length;
}

function extractFtbDirectives(text) {
    return text.match(/\{@pagebreak\}|\{image:[^}]*\}/gi) || [];
}

function isFtbTitleKey(keyPath, fieldName) {
    if (fieldName === 'title') return true;
    const lower = keyPath.toLowerCase();
    return lower === 'title' || lower.endsWith('.title') || lower.endsWith('.chapter_title');
}

function isFtbSubtitleKey(keyPath, fieldName) {
    if (fieldName === 'subtitle') return true;
    const lower = keyPath.toLowerCase();
    return lower === 'subtitle' || lower.endsWith('.subtitle') || lower.endsWith('.quest_subtitle');
}

export function checkFtbString(text, context = {}) {
    const {
        file = 'unknown.snbt',
        keyPath = 'text',
        fieldName = undefined,
        sourceText = undefined,
    } = context;
    const findings = [];
    if (typeof text !== 'string') return findings;

    // 1. Leaked placeholders
    const leaked = text.match(LEAKED_PLACEHOLDER_RE);
    if (leaked) {
        findings.push(makeFinding({
            domain: 'ftb',
            severity: 'error',
            code: 'ftb.leaked_placeholder',
            file,
            keyPath,
            message: `Leaked internal translation placeholder: ${leaked[0]}`,
            snippet: text,
        }));
    }

    // 2. Broken formatting codes (§ invalid or malformed &# hex)
    const badSection = BROKEN_SECTION_FORMAT_RE.test(text);
    BROKEN_SECTION_FORMAT_RE.lastIndex = 0;
    const badHex = BROKEN_HEX_COLOR_RE.test(text);
    BROKEN_HEX_COLOR_RE.lastIndex = 0;
    if (badSection || badHex) {
        findings.push(makeFinding({
            domain: 'ftb',
            severity: 'error',
            code: 'ftb.broken_format_code',
            file,
            keyPath,
            message: badHex
                ? 'Malformed FTB hex color code "&#..." (expected 6 hex digits).'
                : 'Broken Minecraft formatting code using "§".',
            snippet: text,
        }));
    }

    // 3. Pagebreak directive checks
    const brokenPagebreakRe = /\{@\s*pagebreak(?:\b[^}]*)?$|\{\s+@pagebreak\s*\}|\{@page_break\}|\{@\s*(?:salto|p[aá]gina|quebra|page\s+break)[^}]*\}/i;
    if (brokenPagebreakRe.test(text)) {
        findings.push(makeFinding({
            domain: 'ftb',
            severity: 'error',
            code: 'ftb.broken_pagebreak',
            file,
            keyPath,
            message: 'Malformed or translated "{@pagebreak}" directive.',
            snippet: text,
        }));
    } else if (/\{@pagebreak\}/i.test(text)) {
        const lines = text.split(/\r?\n/);
        for (const line of lines) {
            if (/\{@pagebreak\}/i.test(line) && line.trim() !== '{@pagebreak}') {
                findings.push(makeFinding({
                    domain: 'ftb',
                    severity: 'warning',
                    code: 'ftb.broken_pagebreak',
                    file,
                    keyPath,
                    message: '"{@pagebreak}" shares a line with other text; FTB Quests expects it on its own line.',
                    snippet: line,
                }));
                break;
            }
        }
    }

    // 4. Image directive checks
    const unclosedImage = /\{image:[^}]*$/i.test(text);
    const emptyImage = /\{image:\s*\}/i.test(text);
    const localizedImageTag = /\{\s*(?:imagen|img)\s*:|\{\s+image\s*:/i.test(text);
    let translatedImageAttr = false;
    for (const imgMatch of text.matchAll(/\{image:([^}]*)\}/gi)) {
        if (/\b(?:ancho|alto|alinear|ajuste)\s*:/i.test(imgMatch[1])) {
            translatedImageAttr = true;
            break;
        }
    }
    if (unclosedImage || emptyImage || localizedImageTag || translatedImageAttr) {
        findings.push(makeFinding({
            domain: 'ftb',
            severity: 'error',
            code: 'ftb.broken_image_directive',
            file,
            keyPath,
            message: 'Malformed or translated "{image:...}" directive.',
            snippet: text,
        }));
    }

    // 5. Compare directives against English reference
    if (typeof sourceText === 'string') {
        const expected = countOccurrences(extractFtbDirectives(sourceText));
        const actual = countOccurrences(extractFtbDirectives(text));
        if (!mapsEqual(expected, actual)) {
            findings.push(makeFinding({
                domain: 'ftb',
                severity: 'error',
                code: 'ftb.directive_mismatch_vs_source',
                file,
                keyPath,
                message: 'FTB Quests directives ({@pagebreak} / {image:...}) differ from the English reference.',
                snippet: text,
            }));
        }
    }

    // 6. Long title / subtitle heuristic
    const visibleChars = estimateFtbVisibleChars(text);
    const sourceVisibleChars = typeof sourceText === 'string' ? estimateFtbVisibleChars(sourceText) : null;
    const charRatio = sourceVisibleChars && sourceVisibleChars > 0
        ? Number((visibleChars / sourceVisibleChars).toFixed(2))
        : null;

    if (isFtbTitleKey(keyPath, fieldName)) {
        if (visibleChars > 48 || (sourceVisibleChars && visibleChars > 30 && charRatio >= 1.6)) {
            findings.push(makeFinding({
                domain: 'ftb',
                severity: 'warning',
                code: 'ftb.long_title',
                file,
                keyPath,
                message: `Suspiciously long FTB quest/chapter title (${visibleChars} visible chars).`,
                snippet: text,
                metrics: { visibleChars, sourceVisibleChars, charRatio },
            }));
        }
    } else if (isFtbSubtitleKey(keyPath, fieldName)) {
        if (visibleChars > 72 || (sourceVisibleChars && visibleChars > 40 && charRatio >= 1.6)) {
            findings.push(makeFinding({
                domain: 'ftb',
                severity: 'warning',
                code: 'ftb.long_subtitle',
                file,
                keyPath,
                message: `Suspiciously long FTB quest/chapter subtitle (${visibleChars} visible chars).`,
                snippet: text,
                metrics: { visibleChars, sourceVisibleChars, charRatio },
            }));
        }
    }

    return findings;
}

function parseSnbtLangFallback(source) {
    const tokens = readSNBTStrings(source);
    const values = {};
    for (const token of tokens) {
        if (token.arrayElement) {
            if (!Object.hasOwn(values, token.field)) {
                Object.defineProperty(values, token.field, { value: [], enumerable: true, configurable: true });
            }
            if (!Array.isArray(values[token.field])) {
                throw new Error(`SNBT: tipo mixto en ${token.field}`);
            }
            values[token.field].push(token.text);
        } else {
            Object.defineProperty(values, token.field, { value: token.text, enumerable: true, configurable: true });
        }
    }
    return values;
}

function loadSnbtLangMap(rawContent) {
    // Validate structural SNBT first (handles comments, duplicate keys, unclosed quotes, invalid escapes).
    const tokens = readSNBTStrings(rawContent);
    try {
        return parseLangSNBT(rawContent);
    } catch {
        // Fallback when file contains SNBT comments (# or //) not accepted by strict parseLangSNBT regex.
        if (!/(?:^|\s)(?:#|\/\/|\/\*)/.test(rawContent)) {
            // Re-run to preserve exact parseLangSNBT error when there are no comments.
            return parseLangSNBT(rawContent);
        }
        if (tokens.length === 0 && rawContent.trim() !== '{}') {
            throw new Error('SNBT lang: contenido no válido');
        }
        return parseSnbtLangFallback(rawContent);
    }
}

function checkFtbEntries(entries, file, sourceEntries = {}) {
    const findings = [];
    for (const [keyPath, value] of Object.entries(entries)) {
        const srcVal = Object.hasOwn(sourceEntries, keyPath) ? sourceEntries[keyPath] : undefined;
        if (Array.isArray(value)) {
            const joined = value.join('\n');
            const srcJoined = Array.isArray(srcVal) ? srcVal.join('\n') : (typeof srcVal === 'string' ? srcVal : undefined);
            // Check directive parity across the whole description array, plus per-line checks.
            if (typeof srcJoined === 'string') {
                const expected = countOccurrences(extractFtbDirectives(srcJoined));
                const actual = countOccurrences(extractFtbDirectives(joined));
                if (!mapsEqual(expected, actual)) {
                    findings.push(makeFinding({
                        domain: 'ftb',
                        severity: 'error',
                        code: 'ftb.directive_mismatch_vs_source',
                        file,
                        keyPath,
                        message: 'FTB Quests directives ({@pagebreak} / {image:...}) differ from the English reference.',
                        snippet: joined,
                    }));
                }
            }
            value.forEach((line, idx) => {
                const srcLine = Array.isArray(srcVal) ? srcVal[idx] : undefined;
                const lineFindings = checkFtbString(line, {
                    file,
                    keyPath: `${keyPath}[${idx}]`,
                    sourceText: srcLine,
                }).filter(f => f.code !== 'ftb.directive_mismatch_vs_source');
                findings.push(...lineFindings);
            });
        } else if (typeof value === 'string') {
            findings.push(...checkFtbString(value, {
                file,
                keyPath,
                sourceText: typeof srcVal === 'string' ? srcVal : undefined,
            }));
        }
    }
    return findings;
}

export function checkFtbDocument(rawContent, file, sourceRawContent = undefined) {
    const lower = file.toLowerCase();
    if (lower.endsWith('.json5')) {
        let parsed;
        try {
            parsed = inspectFTBJSON5(rawContent).values;
        } catch (err) {
            return [makeFinding({
                domain: 'ftb',
                severity: 'error',
                code: 'ftb.invalid_json5',
                file,
                keyPath: '$',
                message: `Invalid FTB Quests JSON5: ${err.message}`,
            })];
        }
        let sourceValues = {};
        if (typeof sourceRawContent === 'string') {
            try {
                sourceValues = inspectFTBJSON5(sourceRawContent).values;
            } catch {
                sourceValues = {};
            }
        }
        return checkFtbEntries(parsed, file, sourceValues);
    }

    const isLangFile = /(?:^|\/)ftbquests\/(?:quests\/)?lang\//i.test(lower);
    if (isLangFile) {
        let parsed;
        try {
            parsed = loadSnbtLangMap(rawContent);
        } catch (err) {
            return [makeFinding({
                domain: 'ftb',
                severity: 'error',
                code: 'ftb.invalid_snbt',
                file,
                keyPath: '$',
                message: `Invalid FTB Quests lang SNBT: ${err.message}`,
            })];
        }
        let sourceValues = {};
        if (typeof sourceRawContent === 'string') {
            try {
                sourceValues = loadSnbtLangMap(sourceRawContent);
            } catch {
                sourceValues = {};
            }
        }
        return checkFtbEntries(parsed, file, sourceValues);
    }

    // Chapter / data SNBT file
    let tokens;
    try {
        tokens = readSNBTStrings(rawContent);
    } catch (err) {
        return [makeFinding({
            domain: 'ftb',
            severity: 'error',
            code: 'ftb.invalid_snbt',
            file,
            keyPath: '$',
            message: `Invalid FTB Quests SNBT: ${err.message}`,
        })];
    }

    let sourceTokens = [];
    if (typeof sourceRawContent === 'string') {
        try {
            sourceTokens = readSNBTStrings(sourceRawContent);
        } catch {
            sourceTokens = [];
        }
    }

    const TARGET_FIELDS = new Set(['title', 'subtitle', 'description', 'text', 'lore']);
    const relevantTokens = tokens.filter(t => TARGET_FIELDS.has(t.field));
    const relevantSource = sourceTokens.filter(t => TARGET_FIELDS.has(t.field));
    const findings = [];

    relevantTokens.forEach((token, idx) => {
        if (!token.text.trim()) return;
        if (token.text.startsWith('{') && token.text.endsWith('}') && !/^\{(?:@pagebreak|image:)/i.test(token.text)) return;
        const srcCandidate = relevantSource[idx]?.field === token.field ? relevantSource[idx].text : undefined;
        findings.push(...checkFtbString(token.text, {
            file,
            keyPath: `${token.field}#${idx}`,
            fieldName: token.field,
            sourceText: srcCandidate,
        }));
    });

    return findings;
}

async function readDirectoryFiles(rootDir) {
    const files = new Map();
    async function walk(currentDir) {
        const entries = await fs.readdir(currentDir, { withFileTypes: true });
        for (const entry of entries) {
            if (entry.isDirectory()) {
                if (IGNORED_DIRS.has(entry.name)) continue;
                await walk(path.join(currentDir, entry.name));
            } else if (entry.isFile()) {
                const fullPath = path.join(currentDir, entry.name);
                const rel = normalizeRelPath(path.relative(rootDir, fullPath));
                files.set(rel, await fs.readFile(fullPath, 'utf8'));
            }
        }
    }
    await walk(rootDir);
    return files;
}

async function readArchiveFiles(archivePath) {
    const bytes = await fs.readFile(archivePath);
    const zip = await JSZip.loadAsync(bytes);
    const files = new Map();
    for (const [entryPath, entry] of Object.entries(zip.files)) {
        if (entry.dir) continue;
        const normalized = normalizeRelPath(entryPath);
        if (/\.(?:json|json5|snbt|snbt_merged)$/i.test(normalized)) {
            files.set(normalized, await entry.async('string'));
        }
    }
    return files;
}

async function loadInputFiles(inputPath) {
    const stat = await fs.stat(inputPath);
    if (stat.isDirectory()) {
        return readDirectoryFiles(inputPath);
    }
    if (stat.isFile() && /\.(?:zip|jar|mrpack)$/i.test(inputPath)) {
        return readArchiveFiles(inputPath);
    }
    throw new Error(`Unsupported input path (expected directory, .zip, or .jar): ${inputPath}`);
}

function classifyFile(filePath) {
    if (PATCHOULI_FILE_RE.test(filePath) && !filePath.toLowerCase().endsWith('/book.json')) {
        const m = filePath.match(PATCHOULI_FILE_RE);
        const prefix = m[1] || '';
        const book = m[2];
        const locale = m[3].toLowerCase();
        const rest = m[4];
        return {
            domain: 'patchouli',
            locale,
            englishKey: `${prefix}patchouli_books/${book}/en_us/${rest}`.toLowerCase(),
            suffixKey: `patchouli_books/${book}/${rest}`.toLowerCase(),
        };
    }

    if (FTB_LANG_SNBT_RE.test(filePath)) {
        const m = filePath.match(FTB_LANG_SNBT_RE);
        const prefix = m[1] || '';
        const locale = m[2].toLowerCase();
        const rest = m[3];
        return {
            domain: 'ftb',
            locale,
            englishKey: `${prefix}ftbquests/quests/lang/en_us${rest}`.toLowerCase(),
            suffixKey: `ftbquests/lang/${rest.replace(/^\//, '')}`.toLowerCase(),
        };
    }

    if (FTB_LANG_JSON5_RE.test(filePath)) {
        const m = filePath.match(FTB_LANG_JSON5_RE);
        const prefix = m[1] || '';
        const locale = m[2].toLowerCase();
        const rest = m[3];
        return {
            domain: 'ftb',
            locale,
            englishKey: `${prefix}ftbquests/quests/lang/en_us${rest}`.toLowerCase(),
            suffixKey: `ftbquests/lang/${rest.replace(/^\//, '')}`.toLowerCase(),
        };
    }

    if (FTB_LANG_SNBT_ANY_RE.test(filePath) || FTB_LANG_JSON5_ANY_RE.test(filePath) || FTB_CHAPTER_SNBT_RE.test(filePath)) {
        return {
            domain: 'ftb',
            locale: null,
            englishKey: filePath.toLowerCase(),
            suffixKey: filePath.toLowerCase(),
        };
    }

    return null;
}

function buildReferenceIndex(filesMap) {
    const exact = new Map();
    const bySuffix = new Map();
    for (const [filePath, content] of filesMap.entries()) {
        exact.set(filePath.toLowerCase(), content);
        const info = classifyFile(filePath);
        if (!info) continue;
        if (info.locale === 'en_us' || info.locale === null) {
            exact.set(info.englishKey, content);
            bySuffix.set(info.suffixKey, content);
        }
    }
    return { exact, bySuffix };
}

function resolveReferenceContent(filePath, info, targetFiles, refIndex) {
    if (refIndex) {
        if (refIndex.exact.has(filePath.toLowerCase())) return refIndex.exact.get(filePath.toLowerCase());
        if (refIndex.exact.has(info.englishKey)) return refIndex.exact.get(info.englishKey);
        if (refIndex.bySuffix.has(info.suffixKey)) return refIndex.bySuffix.get(info.suffixKey);
    }
    if (info.locale && info.locale !== 'en_us') {
        for (const [candidatePath, content] of targetFiles.entries()) {
            const candidateInfo = classifyFile(candidatePath);
            if (candidateInfo && candidateInfo.locale === 'en_us' && candidateInfo.suffixKey === info.suffixKey) {
                return content;
            }
        }
    }
    return undefined;
}

function buildVisualReviewQueue(findings) {
    const byFile = new Map();
    for (const f of findings) {
        if (!byFile.has(f.file)) {
            byFile.set(f.file, {
                file: f.file,
                domain: f.domain,
                errors: 0,
                warnings: 0,
                maxSeverity: f.severity,
                codes: new Set(),
                paths: [],
            });
        }
        const entry = byFile.get(f.file);
        if (f.severity === 'error') {
            entry.errors++;
            entry.maxSeverity = 'error';
        } else {
            entry.warnings++;
        }
        entry.codes.add(f.code);
        if (entry.paths.length < 25) entry.paths.push(f.path);
    }

    return [...byFile.values()]
        .map(item => ({
            ...item,
            codes: [...item.codes].sort(),
        }))
        .sort((a, b) => {
            if (a.maxSeverity !== b.maxSeverity) return a.maxSeverity === 'error' ? -1 : 1;
            if (b.errors !== a.errors) return b.errors - a.errors;
            if (b.warnings !== a.warnings) return b.warnings - a.warnings;
            return a.file.localeCompare(b.file);
        });
}

export async function analyzeTarget(targetPath, options = {}) {
    const targetFiles = await loadInputFiles(targetPath);
    const refFiles = options.reference ? await loadInputFiles(options.reference) : null;
    const refIndex = refFiles ? buildReferenceIndex(refFiles) : null;
    const localeFilter = options.locale ? options.locale.toLowerCase() : null;

    // Detect if non-English localized files exist so en_us siblings act as reference instead of being flagged.
    const classified = [];
    let hasNonEnglishLocalized = false;
    for (const [filePath, content] of targetFiles.entries()) {
        const info = classifyFile(filePath);
        if (!info) continue;
        if (info.locale && info.locale !== 'en_us') hasNonEnglishLocalized = true;
        classified.push({ filePath, content, info });
    }

    let patchouliFiles = 0;
    let ftbFiles = 0;
    let referenceMatchedFiles = 0;
    const findings = [];

    for (const { filePath, content, info } of classified) {
        if (localeFilter) {
            if (info.locale && info.locale !== localeFilter) continue;
            if (!info.locale) continue;
        } else if (hasNonEnglishLocalized && info.locale === 'en_us') {
            continue;
        }

        const sourceContent = resolveReferenceContent(filePath, info, targetFiles, refIndex);
        if (typeof sourceContent === 'string') referenceMatchedFiles++;

        if (info.domain === 'patchouli') {
            patchouliFiles++;
            findings.push(...checkPatchouliEntry(content, filePath, sourceContent));
        } else if (info.domain === 'ftb') {
            ftbFiles++;
            findings.push(...checkFtbDocument(content, filePath, sourceContent));
        }
    }

    const bySeverity = { error: 0, warning: 0 };
    const byDomain = { patchouli: 0, ftb: 0 };
    const byCode = {};
    for (const f of findings) {
        bySeverity[f.severity] = (bySeverity[f.severity] || 0) + 1;
        byDomain[f.domain] = (byDomain[f.domain] || 0) + 1;
        byCode[f.code] = (byCode[f.code] || 0) + 1;
    }

    const visualReviewQueue = buildVisualReviewQueue(findings);

    return {
        schemaVersion: '1.0',
        target: toPosix(targetPath),
        reference: options.reference ? toPosix(options.reference) : null,
        localeFilter,
        summary: {
            filesScanned: patchouliFiles + ftbFiles,
            patchouliFiles,
            ftbFiles,
            referenceMatchedFiles,
            totalFindings: findings.length,
            bySeverity,
            byDomain,
            byCode,
            visualReviewCandidates: visualReviewQueue.length,
        },
        findings,
        visualReviewQueue,
    };
}

function printUsage() {
    process.stdout.write([
        'Usage: node scripts/check-patchouli-ftb.mjs <target-dir-or-zip> [options]',
        '',
        'Options:',
        '  -r, --reference <path>   English (en_us) directory or .zip/.jar for source comparison',
        '  -l, --locale <code>      Filter localized files by locale (e.g. es_es)',
        '  -o, --out <file>         Write JSON report to <file> as well as stdout',
        '      --fail-on-error      Exit with code 1 when any error-severity finding exists',
        '  -h, --help               Show this help message',
        '',
    ].join('\n'));
}

function parseArgs(argv) {
    const args = { target: null, reference: null, locale: null, out: null, failOnError: false, help: false };
    for (let i = 0; i < argv.length; i++) {
        const token = argv[i];
        if (token === '-h' || token === '--help') args.help = true;
        else if (token === '--fail-on-error') args.failOnError = true;
        else if (token === '-r' || token === '--reference') args.reference = argv[++i] || null;
        else if (token === '-l' || token === '--locale') args.locale = argv[++i] || null;
        else if (token === '-o' || token === '--out') args.out = argv[++i] || null;
        else if (!token.startsWith('-') && !args.target) args.target = token;
        else throw new Error(`Unknown or incomplete argument: ${token}`);
    }
    return args;
}

async function main() {
    let parsed;
    try {
        parsed = parseArgs(process.argv.slice(2));
    } catch (err) {
        process.stderr.write(`${err.message}\n`);
        printUsage();
        process.exitCode = 2;
        return;
    }

    if (parsed.help || !parsed.target) {
        printUsage();
        process.exitCode = parsed.help ? 0 : 2;
        return;
    }

    try {
        const report = await analyzeTarget(parsed.target, {
            reference: parsed.reference,
            locale: parsed.locale,
        });
        const jsonText = `${JSON.stringify(report, null, 2)}\n`;
        if (parsed.out) {
            await fs.mkdir(path.dirname(path.resolve(parsed.out)), { recursive: true });
            await fs.writeFile(parsed.out, Buffer.from(jsonText, 'utf8'));
        }
        process.stdout.write(jsonText);
        if (parsed.failOnError && report.summary.bySeverity.error > 0) {
            process.exitCode = 1;
        }
    } catch (err) {
        process.stderr.write(`Error: ${err.message}\n`);
        process.exitCode = 2;
    }
}

const isEntrypoint = process.argv[1] && path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);
if (isEntrypoint) {
    await main();
}
