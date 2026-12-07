
import { explainRateLimit, parseRetryAfterFromMessage } from './providerErrors.js';

export const PROVIDERS_CONFIG = {
    groq: {
        name: 'Groq',
        baseUrl: 'https://api.groq.com/openai/v1',
        defaultModel: 'llama3-70b-8192',
        apiKeyLink: 'https://console.groq.com/keys'
    },
    deepseek: {
        name: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com',
        defaultModel: 'deepseek-chat',
        apiKeyLink: 'https://platform.deepseek.com/api_keys'
    },
    openrouter: {
        name: 'OpenRouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        defaultModel: 'openrouter/free',
        apiKeyLink: 'https://openrouter.ai/keys'
    }
};

export const discoverOpenAIModels = async (providerKey, apiKey) => {
    if (!apiKey) throw new Error("Por favor pega tu API Key primero");

    const config = PROVIDERS_CONFIG[providerKey];
    if (!config) throw new Error("Proveedor desconocido");

    try {
        const res = await fetch(`${config.baseUrl}/models`, {
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            }
        });

        if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(explainRateLimit(res.status, `Error ${res.status}: ${errData.error?.message || res.statusText}`));
        }

        const data = await res.json();

        let models = [];
        if (Array.isArray(data.data)) {
            models = data.data.filter(m => providerKey !== 'openrouter' || ((m.id === 'openrouter/free' || m.id.endsWith(':free')) && Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0)).map(m => m.id);
        } else {
            models = [config.defaultModel];
        }

        return models.sort((a, b) => a === 'openrouter/free' ? -1 : b === 'openrouter/free' ? 1 : a.localeCompare(b));
    } catch (e) {
        console.warn(`Error fetching models for ${providerKey}:`, e);
        throw e;
    }
};

export const translateWithOpenAICompatible = async (providerKey, apiKey, model, text, targetLang, { timeoutMs = 120000, signal } = {}) => {
    const config = PROVIDERS_CONFIG[providerKey];

    if (providerKey === 'openrouter' && model !== 'openrouter/free' && !model.endsWith(':free')) throw new Error('Solo se permiten modelos gratuitos de OpenRouter');

    const prompt = `
      TASK: Translate the values of this JSON to target language code: "${targetLang}".
      CRITICAL RULES: 
      1. Output MUST be valid, parseable JSON. No markdown formatting.
      2. DO NOT translate keys.
      3. Preserve all formatting codes (§, %, <br>), placeholders like [[VAR_N]], and the exact number and positions of line breaks (\n) in every value.
      4. The input is a list of Minecraft language keys. Use the key name as context (e.g. 'item.chest' means a box, 'armor.chest' means a breastplate).
      
      INPUT JSON:
      ${text}
  `;

    const body = {
        model: model,
        messages: [
            { role: "system", content: "You are a helpful assistant that translates JSON files. You output ONLY valid JSON." },
            { role: "user", content: prompt }
        ],
        temperature: 0.1,
        response_format: { type: "json_object" }
    };

    const groqStructuredModels = new Set([
        'openai/gpt-oss-20b',
        'openai/gpt-oss-120b',
        'qwen/qwen3.8-27b'
    ]);
    if (providerKey === 'groq' && groqStructuredModels.has(model)) {
        try {
            const input = JSON.parse(text);
            if (input !== null && typeof input === 'object' && !Array.isArray(input)) {
                const keys = Object.keys(input);
                if (keys.length > 0 && keys.every(key => typeof input[key] === 'string')) {
                    body.response_format = {
                        type: 'json_schema',
                        json_schema: {
                            name: 'minecraft_translations',
                            strict: true,
                            schema: {
                                type: 'object',
                                properties: Object.fromEntries(keys.map(key => [key, { type: 'string' }])),
                                required: keys,
                                additionalProperties: false
                            }
                        }
                    };
                }
            }
        } catch {
            // Keep the existing JSON object mode for input that is not valid JSON.
        }
    }

    const headers = {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
    };

    if (providerKey === 'openrouter') {
        body.provider = { max_price: { prompt: 0, completion: 0 } };
        headers['HTTP-Referer'] = 'https://jarloc.app';
        headers['X-Title'] = 'JarLoc';
    }

    if (signal?.aborted) throw new DOMException('Traducción detenida por el usuario.', 'AbortError');

    const controller = new AbortController();
    let timedOut = false;
    let timeoutId;
    let onExternalAbort;
    const abortError = () => new DOMException('Traducción detenida por el usuario.', 'AbortError');
    const timeoutError = () => Object.assign(new Error(`La solicitud al proveedor superó el tiempo límite de ${timeoutMs} ms.`), {
        code: 'PROVIDER_TIMEOUT',
        retryable: false
    });
    const request = (async () => {
        try {
            let res;
            try {
                res = await fetch(`${config.baseUrl}/chat/completions`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify(body),
                    signal: controller.signal
                });
            } catch (error) {
                if (error instanceof TypeError && !timedOut && !signal?.aborted) error.retryable = true;
                throw error;
            }

            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                const detail = errData.error?.message || res.statusText || 'El proveedor no pudo completar la solicitud.';
                const error = new Error(explainRateLimit(res.status, `Error ${res.status}: ${detail}`));
                error.status = res.status;
                const retryAfter = res.headers?.get?.('Retry-After');
                if (retryAfter) {
                    const seconds = Number(retryAfter);
                    const milliseconds = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
                    if (Number.isFinite(milliseconds)) error.retryAfterMs = Math.max(0, milliseconds);
                }
                if (error.retryAfterMs === undefined && Number(res.status) === 429) {
                    const parsedMs = parseRetryAfterFromMessage(detail);
                    if (parsedMs !== undefined) error.retryAfterMs = parsedMs;
                }
                throw error;
            }

            const data = await res.json();
            if (!data.choices?.[0]?.message?.content) throw Object.assign(new Error("La IA no generó respuesta."), { code: 'EMPTY_RESPONSE', retryable: true });

            let txt = data.choices[0].message.content;
            txt = txt.trim().replace(/^```json\s*/, '').replace(/^```\s*/, '').replace(/```$/, '').trim();

            try { return JSON.parse(txt); }
            catch { throw new SyntaxError('El proveedor no devolvió un JSON de traducción válido. Cambia de modelo y reintenta.'); }
        } catch (error) {
            if (timedOut) throw timeoutError();
            if (signal?.aborted) throw abortError();
            throw error;
        }
    })();

    const deadline = new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
            timedOut = true;
            controller.abort();
            reject(timeoutError());
        }, timeoutMs);
        if (signal) {
            onExternalAbort = () => {
                controller.abort();
                reject(abortError());
            };
            signal.addEventListener('abort', onExternalAbort, { once: true });
        }
    });

    try { return await Promise.race([request, deadline]); }
    finally {
        clearTimeout(timeoutId);
        if (signal && onExternalAbort) signal.removeEventListener('abort', onExternalAbort);
    }
};
