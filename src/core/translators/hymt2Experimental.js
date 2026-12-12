const sourceTokens = text => [...text.matchAll(/%[A-Z_]{2,}|%%|%(?:\d+\$)?[-+0 #]*(?:\d+)?(?:\.\d+)?[a-zA-Z]|§[0-9a-fk-or]|\$\([^)]*\)|\$?\{[\w.]+\}|&[0-9a-fk-or]|\[\[(?:VAR_\d+|JARLOC_[0-9a-f]{32}_\d+)\]\]/gi)].map(m => m[0]);
import { validateVariables } from '../../utils/tokenizer.js';

const instructionText = /\b(?:translate the following|only output the translated|reference the following translations|copy placeholders exactly|a previous attempt failed validation|keep every placeholder exactly once|intento anterior fall[oó](?:\s+en)?\s+la validaci[oó]n|mant[eé]n(?:ga)? cada (?:marcador|placeholder)|car[aá]cter por car[aá]cter|no (?:a[ñn]adas|agregues?) ning[uú]n (?:marcador|placeholder)|copia(?:r)? los (?:marcadores|placeholders) exactamente|solo (?:devuelve|muestra|imprime) el texto traducido)\b/i;

export function hasInstructionResidue(source, candidate) {
    return typeof candidate === 'string'
        && instructionText.test(candidate)
        && !(typeof source === 'string' && instructionText.test(source));
}

const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const asAbortError = () => Object.assign(new Error('Translation aborted'), { name: 'AbortError' });
const now = () => globalThis.performance?.now?.() ?? Date.now();

function protect(source, protectedLiterals, glossary) {
    if (source.includes('[[J4_')) throw Object.assign(new Error('marker_namespace_collision'), { code: 'marker_namespace_collision' });
    const literals = [...new Set([
        ...sourceTokens(source),
        ...[...source.matchAll(/[A-Z]:\\[^\s"']+|["'][^"'\r\n]*\/[^"'\r\n]+["']|<[^>\r\n]+>|\b[A-Za-z_$][\w$]*(?:(?:\.[A-Za-z_$][\w$]*)|(?::|\/)[A-Za-z_$][\w$.-]*)+|\b\d+(?:[.,]\d+)*\b|\b(?:SHIFT|CTRL|CONTROL|ALT)(?:\s*\+\s*(?:SHIFT|CTRL|CONTROL|ALT))*\b|`[^`\r\n]+`/gi)].map(m => m[0]),
        ...(glossary.immutable_examples || []),
        ...protectedLiterals.filter(v => typeof v === 'string' && v.length),
    ])].sort((a, b) => b.length - a.length);
    const map = Object.create(null);
    let n = 0;
    const text = literals.length ? source.replace(new RegExp(literals.map(escapeRegExp).join('|'), 'g'), literal => {
        const marker = `[[J4_${n++}]]`;
        map[marker] = literal;
        return marker;
    }) : source;
    return { text, map };
}

function restore(text, map) {
    for (const marker of text.match(/\[\[J4_\d+\]\]/g) || []) if (!Object.hasOwn(map, marker)) throw Object.assign(new Error('foreign_marker'), { code: 'foreign_marker' });
    for (const [marker, literal] of Object.entries(map)) {
        if (text.split(marker).length !== 2) throw Object.assign(new Error('missing_or_duplicate_marker'), { code: 'missing_or_duplicate_marker' });
        text = text.replace(marker, () => literal);
    }
    if (text.includes('[[J4_')) throw Object.assign(new Error('malformed_marker'), { code: 'malformed_marker' });
    return text;
}

function exactTerm(source, glossary) {
    const term = glossary.terms?.find(t => t.en.toLowerCase() === source.trim().toLowerCase());
    if (!term) return null;
    return /^[A-Z]/.test(source) ? term.es[0].toUpperCase() + term.es.slice(1) : term.es;
}

function splitKeepingSeparators(text) {
    return text.split(/(\r\n|\n|\r|\\)/);
}

export function createHyMT2Translator({ url, model = 'hy-mt2-1.8b-q8', glossary, apiKey, timeoutMs = 30000, fetchImpl = fetch } = {}) {
    if (!Array.isArray(glossary?.terms) || glossary.terms.length === 0) throw new TypeError('glossary.terms must be a non-empty array');
    return { async translate(source, { signal, protectedLiterals = [], repair = false } = {}) {
        const started = now();
        const incidents = [];
        const usage = { prompt_tokens: 0, completion_tokens: 0 };
        const raw = [];
        if (signal?.aborted) throw asAbortError();
        if (typeof source !== 'string') throw new TypeError('source must be a string');
        if (!/^es_ES$/i.test(glossary?.locale || '')) return { text: source, route: 'fallback', incidents: [{ code: 'unsupported_locale' }], usage, elapsedMs: now() - started, raw: [] };
        let fullProtection;
        try { fullProtection = protect(source, protectedLiterals, glossary); }
        catch (error) { return { text: source, route: 'fallback', incidents: [{ code: error.code || 'protection_failed' }], usage, usageComplete: true, elapsedMs: now() - started, raw }; }
        // Repair numeric markers by assembling their exact source positions locally.
        // Other placeholders must still survive generation and strict restoration.
        const numericMarkers = repair ? Object.entries(fullProtection.map).filter(([, literal]) => /^\d+(?:[.,]\d+)*$/.test(literal)).map(([marker]) => marker) : [];
        const numericSet = new Set(numericMarkers);
        const parts = splitKeepingSeparators(fullProtection.text).flatMap(part => numericMarkers.length ? part.split(new RegExp(`(${numericMarkers.map(escapeRegExp).join('|')})`, 'g')) : [part]);
        const output = [];
        let route = 'model';

        for (const part of parts) {
            if (numericSet.has(part)) { output.push(fullProtection.map[part]); continue; }
            if (!part || /^(?:\r\n|\n|\r|\\)$/.test(part)) { output.push(part); continue; }
            const leading = part.match(/^\s*/)[0];
            const trailing = part.match(/\s*$/)[0];
            const core = part.slice(leading.length, part.length - trailing.length);
            if (!core) { output.push(part); continue; }
            const segmentMap = Object.fromEntries(Object.entries(fullProtection.map).filter(([marker]) => core.includes(marker)));
            const originalCore = restore(core, segmentMap);
            const direct = exactTerm(originalCore, glossary);
            if (direct !== null) { output.push(leading + direct + trailing); route = route === 'model' && raw.length === 0 ? 'exact_glossary' : route; continue; }
            let timer;
            const controller = new AbortController();
            const abort = () => controller.abort();
            if (signal?.aborted) throw asAbortError();
            signal?.addEventListener('abort', abort, { once: true });
            timer = setTimeout(abort, timeoutMs);
            try {
                if (!url) throw new Error('missing_url');
                const prepared = { text: core, map: segmentMap };
                const matchingTerms = glossary.terms.filter(t => new RegExp(`\\b${escapeRegExp(t.en)}s?\\b`, 'i').test(originalCore));
                const hints = matchingTerms.length ? `Reference the following translations:\n${matchingTerms.map(t => `${t.en} translates to ${t.es}`).join('\n')}\n\n` : '';
                const repairHint = repair ? 'Keep every placeholder exactly once.\n' : '';
                const prompt = `${hints}${repairHint}Translate the following Minecraft game text into Spanish of Spain. Use natural wording and informal singular address (tú). Only output the translated text, without explanation. Copy placeholders exactly.\n${prepared.text}`;
                const baseUrl = url.replace(/\/$/, '');
                const endpoint = /\/v1$/i.test(baseUrl) ? `${baseUrl}/chat/completions` : `${baseUrl}/v1/chat/completions`;
                route = 'model';
                const operation = (async () => {
                    const response = await fetchImpl(endpoint, {
                    method: 'POST', signal: controller.signal, redirect: 'error',
                    headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
                    body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], seed: 42, temperature: 0.7, top_p: 0.6, top_k: 20, repeat_penalty: 1.05, max_tokens: 4096, cache_prompt: false }),
                    });
                    return { response, data: await response.json() };
                })();
                const aborted = new Promise((_, reject) => controller.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }));
                const { response, data } = await Promise.race([operation, aborted]);
                raw.push(data);
                if (data.usage) { usage.prompt_tokens += data.usage.prompt_tokens || 0; usage.completion_tokens += data.usage.completion_tokens || 0; }
                if (!response.ok) throw Object.assign(new Error(`http_${response.status}`), { code: 'http_error' });
                const choice = data.choices?.[0];
                if (choice?.finish_reason === 'length') throw Object.assign(new Error('truncated'), { code: 'truncated' });
                const candidate = choice?.message?.content;
                if (typeof candidate !== 'string' || !candidate.trim()) throw Object.assign(new Error('empty_response'), { code: 'empty_response' });
                if (/[\r\n\\]/.test(candidate.trim())) throw Object.assign(new Error('unexpected_segment_separator'), { code: 'unexpected_segment_separator' });
                const restored = restore(candidate.trim(), prepared.map);
                try { validateVariables(originalCore, restored); }
                catch (error) { throw Object.assign(error, { code: 'literal_token_contract' }); }
                if (JSON.stringify(sourceTokens(originalCore).sort()) !== JSON.stringify(sourceTokens(restored).sort())) throw Object.assign(new Error('literal_token_contract'), { code: 'literal_token_contract' });
                if (hasInstructionResidue(originalCore, restored)) throw Object.assign(new Error('instruction_residue'), { code: 'instruction_residue' });
                output.push(leading + restored + trailing);
            } catch (error) {
                if (signal?.aborted || error?.name === 'AbortError') {
                    if (signal?.aborted) throw asAbortError();
                    incidents.push({ code: 'timeout', message: 'Request timed out' });
                } else incidents.push({ code: error.code || 'translation_failed', message: error.message });
                return { text: source, route: 'fallback', incidents, usage, usageComplete: error.name !== 'AbortError' && raw.length > 0 && raw.every(data => data.usage != null), elapsedMs: now() - started, raw };
            } finally {
                clearTimeout(timer);
                signal?.removeEventListener('abort', abort);
            }
        }
        if (signal?.aborted) throw asAbortError();
        if (repair) {
            const numbers = text => Object.values(protect(text, protectedLiterals, glossary).map).filter(literal => /^\d+(?:[.,]\d+)*$/.test(literal)).sort();
            try {
                if (JSON.stringify(numbers(source)) !== JSON.stringify(numbers(output.join('')))) throw new Error('numeric_contract');
            } catch {
                return { text: source, route: 'fallback', incidents: [{ code: 'literal_token_contract' }], usage, usageComplete: raw.every(data => data.usage != null), elapsedMs: now() - started, raw };
            }
        }
        return { text: output.join(''), route, incidents, usage, usageComplete: raw.every(data => data.usage != null), elapsedMs: now() - started, raw };
    } };
}

export { protect as protectHyMT2Literals, restore as restoreHyMT2Literals, exactTerm as exactHyMT2Term };
