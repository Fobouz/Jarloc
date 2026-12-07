/**
 * gemini.js
 * Conexión con Google Gemini API.
 */
import { explainRateLimit, parseRetryAfterFromMessage } from './providerErrors.js';

const parseRetryAfterMs = (res) => {
    const retryAfter = res?.headers?.get?.('Retry-After');
    if (!retryAfter) return undefined;
    const seconds = Number(retryAfter);
    const milliseconds = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
    return Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : undefined;
};

const createAbortError = () => new DOMException('Traducción detenida por el usuario.', 'AbortError');

const createTimeoutError = (timeoutMs) => Object.assign(
    new Error(`La solicitud al proveedor superó el tiempo límite de ${timeoutMs} ms.`),
    { code: 'PROVIDER_TIMEOUT', retryable: false }
);

const buildHttpError = async (res, fallbackCode, fallbackMessage) => {
    const errData = await res.json().catch(() => ({}));
    const status = Number(errData.error?.code) || fallbackCode || res.status;
    const detail = errData.error?.message || fallbackMessage || res.statusText || 'El proveedor no pudo completar la solicitud.';
    const message = status && !String(detail).includes(String(status))
        ? `Error ${status}: ${detail}`
        : detail;
    const error = new Error(explainRateLimit(status, message));
    error.status = status;
    const retryAfterMs = parseRetryAfterFromMessage(detail);
    const headerRetryAfterMs = parseRetryAfterMs(res);
    if (headerRetryAfterMs !== undefined) error.retryAfterMs = headerRetryAfterMs;
    else if (Number(status) === 429 && retryAfterMs !== undefined) error.retryAfterMs = retryAfterMs;
    return error;
};

const runWithDeadline = async (timeoutMs, signal, execute) => {
    if (signal?.aborted) throw createAbortError();

    const controller = new AbortController();
    let timedOut = false;
    let timeoutId;
    let onExternalAbort;

    const cancel = new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
            timedOut = true;
            controller.abort();
            reject(createTimeoutError(timeoutMs));
        }, timeoutMs);

        if (signal) {
            onExternalAbort = () => {
                controller.abort();
                reject(createAbortError());
            };
            signal.addEventListener('abort', onExternalAbort, { once: true });
        }
    });

    const request = (async () => {
        try {
            return await execute(controller.signal, () => timedOut || Boolean(signal?.aborted));
        } catch (error) {
            if (timedOut) throw createTimeoutError(timeoutMs);
            if (signal?.aborted) throw createAbortError();
            throw error;
        }
    })();

    try {
        return await Promise.race([request, cancel]);
    } finally {
        clearTimeout(timeoutId);
        if (signal && onExternalAbort) signal.removeEventListener('abort', onExternalAbort);
    }
};

export const discoverGeminiModels = async (apiKey, { timeoutMs = 30000, signal } = {}) => {
    if (!apiKey) throw new Error("Por favor pega tu API Key primero");

    return runWithDeadline(timeoutMs, signal, async (requestSignal, isCancelled) => {
        let res;
        try {
            res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
                headers: { 'x-goog-api-key': apiKey },
                signal: requestSignal
            });
        } catch (error) {
            if (error instanceof TypeError && !isCancelled()) error.retryable = true;
            throw error;
        }

        if (!res.ok) throw await buildHttpError(res);

        const data = await res.json();
        if (data.error) {
            const status = Number(data.error.code) || res.status;
            const error = new Error(explainRateLimit(status, data.error.message));
            error.status = status;
            throw error;
        }

        return data.models
            .filter(m => m.supportedGenerationMethods.includes("generateContent"))
            .map(m => m.name.replace('models/', ''))
            .sort();
    });
};

export const translateWithGemini = async (apiKey, model, text, targetLang, { timeoutMs = 120000, signal } = {}) => {
    // Protection is now handled in App.jsx

    const prompt = `
      TASK: Translate the values of this JSON to target language code: "${targetLang}".
      
      CONTEXT:
      The input JSON contains strings extracted from Minecraft Java Edition mods (either lang files or directly from .class files).
      
      CRITICAL RULES: 
      1. Output MUST be valid, parseable JSON. No markdown formatting.
      2. DO NOT translate keys.
      3. Preserve all formatting codes (§, %, <br>), placeholders like [[VAR_N]] or %s, %d, and the exact number and positions of line breaks (\n) in every string.
      4. INTELLIGENT FILTERING:
         - If a value looks like a file path, class name (com.example.Mod), internal ID (item_name), or code snippet, DO NOT TRANSLATE IT. Return it exactly as is.
         - Only translate text that looks like user-facing UI, messages, or item/block names.
      5. Use the key name as context if available (e.g. 'item.chest' -> box, 'armor.chest' -> breastplate). If the key is a hash or meaningless, rely solely on the value.

      INPUT JSON:
      ${text}
  `;

    return runWithDeadline(timeoutMs, signal, async (requestSignal, isCancelled) => {
        let res;
        try {
            res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': apiKey
                },
                signal: requestSignal,
                body: JSON.stringify({
                    contents: [{ parts: [{ text: prompt }] }],
                    generationConfig: {
                        temperature: 0.1,
                        maxOutputTokens: 8192,
                        responseMimeType: 'application/json'
                    }
                })
            });
        } catch (error) {
            if (error instanceof TypeError && !isCancelled()) error.retryable = true;
            throw error;
        }

        if (!res.ok) throw await buildHttpError(res);

        const data = await res.json();
        if (data.error) {
            const status = Number(data.error.code) || res.status;
            const error = new Error(explainRateLimit(status, data.error.message || 'El proveedor no pudo completar la solicitud.'));
            error.status = status;
            throw error;
        }
        if (!data.candidates?.[0]?.content?.parts?.[0]?.text) throw Object.assign(new Error("La IA no generó respuesta."), { code: 'EMPTY_RESPONSE', retryable: true });

        let txt = data.candidates[0].content.parts[0].text;
        txt = txt.trim().replace(/^```json\s*/, '').replace(/^```\s*/, '').replace(/```$/, '').trim();

        try { return JSON.parse(txt); }
        catch { throw new SyntaxError('El proveedor no devolvió un JSON de traducción válido. Cambia de modelo y reintenta.'); }
    });
};
