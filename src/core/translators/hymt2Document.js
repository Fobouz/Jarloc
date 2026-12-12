import glossary from './hymt2Glossary.json' with { type: 'json' };
import { createHyMT2Translator, hasInstructionResidue, protectHyMT2Literals } from './hymt2Experimental.js';
import { hyMT2BaseUrl } from './hymt2Endpoint.js';
import { parseHyMT2JSON } from './hymt2Resources.js';
import { validateTranslationShape } from '../translation/integrity.js';
import { validateVariables } from '../../utils/tokenizer.js';

function validSaved(source, candidate) {
    if (typeof candidate !== 'string' || (source.trim() && !candidate.trim())) return false;
    if (hasInstructionResidue(source, candidate)) return false;
    try {
        validateVariables(source, candidate);
        const literals = text => Object.values(protectHyMT2Literals(text, [], glossary).map).sort();
        return JSON.stringify(literals(source)) === JSON.stringify(literals(candidate)) &&
            JSON.stringify(source.match(/\r\n|\n|\r|\\/g)) === JSON.stringify(candidate.match(/\r\n|\n|\r|\\/g));
    } catch { return false; }
}

export async function translateHyMT2Document(content, { url, model, apiKey, lang, signal, status = () => 'running', onProgress = () => {}, onValidated = async () => {}, onFallback = () => {}, getSaved = () => undefined, retryInvalid = true, timeoutMs = 30000, fetchImpl = fetch } = {}) {
    if (!['es', 'es_es'].includes(lang?.toLowerCase())) throw new Error('Hy-MT2 experimental solo admite Español (España).');
    if (model !== 'hy-mt2-1.8b-q8') throw new Error('Seleccioná el modelo local hy-mt2-1.8b-q8 antes de traducir.');
    const endpoint = hyMT2BaseUrl(url);
    const source = parseHyMT2JSON(content);
    if (!source || typeof source !== 'object') throw new Error('Hy-MT2 requiere un documento de cadenas extraídas.');
    const translator = createHyMT2Translator({ url: endpoint, model, glossary, apiKey, timeoutMs, fetchImpl });
    const started = performance.now();
    const report = { units: 0, changed: 0, fallback: 0, cacheHits: 0, reused: 0, retries: 0, recovered: 0, incidents: [], promptTokens: 0, completionTokens: 0, usageComplete: true, elapsedMs: 0 };
    const cache = new Map();
    const waitUntilActive = async () => {
        signal?.throwIfAborted();
        while (status() === 'paused') { await new Promise(resolve => setTimeout(resolve, 50)); signal?.throwIfAborted(); }
        if (status() === 'stopped') throw new DOMException('Traducción detenida por el usuario.', 'AbortError');
    };
    const count = value => typeof value === 'string' ? Number(Boolean(value.trim())) : value && typeof value === 'object' ? Object.values(value).reduce((sum, child) => sum + count(child), 0) : 0;
    const total = count(source);
    const visit = async (value, keyPath) => {
        await waitUntilActive();
        if (typeof value === 'string') {
            if (!value.trim()) { await onValidated(keyPath, value); await waitUntilActive(); return value; }
            let result;
            const saved = await getSaved(keyPath);
            await waitUntilActive();
            if (validSaved(value, saved)) {
                result = { text: saved, incidents: [] };
                report.reused++;
            }
            else if (cache.has(value)) { result = cache.get(value); report.cacheHits++; }
            else {
                const attempt = async repair => {
                    const answer = await translator.translate(value, { signal, repair });
                    await waitUntilActive();
                    report.promptTokens += answer.usage.prompt_tokens;
                    report.completionTokens += answer.usage.completion_tokens;
                    report.usageComplete &&= answer.usageComplete !== false;
                    return answer;
                };
                result = await attempt(false);
                const repairable = new Set(['missing_or_duplicate_marker', 'foreign_marker', 'malformed_marker', 'literal_token_contract', 'empty_response', 'unexpected_segment_separator', 'instruction_residue', 'truncated']);
                if (retryInvalid && result.incidents.length && result.incidents.every(incident => repairable.has(incident.code))) {
                    report.retries++;
                    result = await attempt(true);
                    if (!result.incidents.length) report.recovered++;
                }
                // A broken connection stops the active file; do not label an untouched mod as translated.
                if (result.incidents.some(incident => ['timeout', 'http_error', 'translation_failed', 'missing_url'].includes(incident.code))) throw new Error(`Hy-MT2: conexión fallida en ${keyPath.join('.')}; no se exportó un resultado parcial.`);
                if (!result.incidents.length) cache.set(value, result);
            }
            report.units++;
            report.changed += Number(result.text !== value);
            if (result.incidents.length) {
                report.fallback++;
                report.incidents.push({ key: keyPath.join('.'), codes: result.incidents.map(incident => incident.code) });
                onFallback(report.incidents.at(-1));
            }
            else { await onValidated(keyPath, result.text); await waitUntilActive(); }
            onProgress(report.units, total);
            return result.text;
        }
        if (Array.isArray(value)) {
            const output = [];
            for (const [index, child] of value.entries()) output.push(await visit(child, [...keyPath, index]));
            return output;
        }
        if (value && typeof value === 'object') {
            const entries = [];
            for (const [key, child] of Object.entries(value)) entries.push([key, await visit(child, [...keyPath, key])]);
            return Object.fromEntries(entries);
        }
        return value;
    };
    const document = await visit(source, []);
    await waitUntilActive();
    validateTranslationShape(source, document);
    report.elapsedMs = performance.now() - started;
    return { document, report };
}
