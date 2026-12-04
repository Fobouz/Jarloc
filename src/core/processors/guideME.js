import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfm } from 'micromark-extension-gfm';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { frontmatter } from 'micromark-extension-frontmatter';
import { frontmatterFromMarkdown } from 'mdast-util-frontmatter';
import { localeFor } from '../locales.js';
import { validateTranslationShape } from '../translation/integrity.js';
import { validateVariables } from '../../utils/tokenizer.js';

export function guideMEPath(path) {
    if (path.split('/').some(part => ['.', '..'].includes(part))) return null;
    const match = path.match(/^(assets\/[a-z0-9_.-]+\/guides\/[a-z0-9_.-]+\/[a-z0-9_.-]+)\/([a-z0-9_./-]+\.md)$/);
    if (!match || match[2].split('/').some(part => /^_[a-z]{2,3}_[a-z0-9]+$/.test(part))) return null;
    return { root: match[1], page: match[2] };
}

export function translatedGuideMEPath(path, lang) {
    const parsed = guideMEPath(path);
    if (!parsed) throw new Error(`Ruta GuideME no compatible: ${path}`);
    return `${parsed.root}/_${localeFor(lang)}/${parsed.page}`;
}

export function isTranslatedGuideMEPath(path, lang) {
    const match = path.match(/\/_([a-z]{2,3}_[a-z0-9]+)\//);
    return Boolean(match && (!lang || match[1] === localeFor(lang)) && guideMEPath(path.replace(match[0], '/')));
}

function inspect(source) {
    const tree = fromMarkdown(source, {
        extensions: [gfm(), frontmatter(['yaml'])],
        mdastExtensions: [gfmFromMarkdown(), frontmatterFromMarkdown(['yaml'])]
    });
    const ranges = [], selected = new Set(), expressions = [];
    let expressionStart = -1, depth = 0, quote = '', escaped = false;
    for (let index = 0; index < source.length; index++) {
        const char = source[index];
        if (depth && quote) {
            if (escaped) escaped = false;
            else if (char === '\\') escaped = true;
            else if (char === quote) quote = '';
        } else if (depth && ['"', "'", '`'].includes(char)) quote = char;
        else if (char === '{') { if (!depth) expressionStart = index; depth++; }
        else if (char === '}' && depth && !--depth) expressions.push([expressionStart, index + 1]);
    }
    if (depth) expressions.push([expressionStart, source.length]);
    function visit(node, protectedParent = false) {
        // Headings generate link anchors. Keep them, frontmatter, code, MDX
        // expressions and custom tags untouched in this first implementation.
        const protectedNode = protectedParent || ['heading', 'yaml', 'code', 'inlineCode', 'html', 'definition', 'image', 'imageReference'].includes(node.type);
        if (node.type === 'text' && !protectedNode) {
            const start = node.position.start.offset, end = node.position.end.offset;
            if (expressions.some(([left, right]) => start < right && end > left)) return;
            const raw = source.slice(start, end);
            if (/[<>{}]/.test(raw)) return;
            const parts = [...raw.matchAll(/[^\r\n]+/g)].map(match => {
                const trimmed = match[0].trim();
                return { text: trimmed, start: start + match.index + match[0].indexOf(trimmed), end: start + match.index + match[0].indexOf(trimmed) + trimmed.length };
            }).filter(part => /\p{L}/u.test(part.text));
            if (parts.length) { selected.add(node); ranges.push(...parts); }
        }
        for (const child of node.children || []) visit(child, protectedNode);
    }
    visit(tree);
    const skeleton = node => Object.fromEntries(Object.entries(node).filter(([key]) => key !== 'position').map(([key, value]) => [key,
        key === 'value' && selected.has(node) ? '__JARLOC_TEXT__' : key === 'children' ? value.map(skeleton) : value
    ]));
    return { ranges, signature: JSON.stringify(skeleton(tree)) };
}

export function extractGuideMEStrings(source) {
    return Object.fromEntries(inspect(source).ranges.map((range, index) => [`text_${index}`, range.text]));
}

export function applyGuideMETranslations(source, translations) {
    const original = inspect(source);
    const strings = Object.fromEntries(original.ranges.map((range, index) => [`text_${index}`, range.text]));
    validateTranslationShape(strings, translations);
    let output = source;
    for (let index = original.ranges.length - 1; index >= 0; index--) {
        const range = original.ranges[index], value = translations[`text_${index}`];
        if (/[\r\n]/.test(value) || !value.trim()) throw new Error('GuideME: el texto introduce saltos o queda vacío.');
        validateVariables(range.text, value);
        output = output.slice(0, range.start) + value + output.slice(range.end);
    }
    if (inspect(output).signature !== original.signature) throw new Error('GuideME: la traducción alteró enlaces, formato o datos técnicos. Se conserva la fuente.');
    return output;
}
