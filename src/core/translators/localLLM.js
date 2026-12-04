const parseRetryAfterMs = (res) => {
    const retryAfter = res?.headers?.get?.('Retry-After')?.trim();
    if (!retryAfter) return undefined;
    const seconds = Number(retryAfter);
    const milliseconds = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
    return Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : undefined;
};

const buildLocalHttpError = (res) => {
    const detail = res.statusText ? `: ${res.statusText}` : '';
    const error = new Error(`Error del servidor local (${res.status})${detail}`);
    error.status = res.status;
    const retryAfterMs = parseRetryAfterMs(res);
    if (retryAfterMs !== undefined) error.retryAfterMs = retryAfterMs;
    return error;
};

const createAbortError = () => new DOMException('Traducción detenida por el usuario.', 'AbortError');

const createTimeoutError = (message) => Object.assign(
    new Error(message),
    { code: 'PROVIDER_TIMEOUT', retryable: false }
);

const runWithDeadline = async (timeoutMs, signal, timeoutMessage, execute) => {
    if (signal?.aborted) throw createAbortError();

    const controller = new AbortController();
    let timedOut = false;
    let timeoutId;
    let onExternalAbort;

    const cancel = new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
            timedOut = true;
            controller.abort();
            reject(createTimeoutError(timeoutMessage));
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
            if (timedOut) throw createTimeoutError(timeoutMessage);
            if (signal?.aborted || error?.name === 'AbortError') throw createAbortError();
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

export const discoverLocalModels = async (url, { timeoutMs = 15000, signal } = {}) => {
    const limitLabel = timeoutMs >= 1000 ? `${Math.round(timeoutMs / 1000)}s` : `${timeoutMs}ms`;
    return runWithDeadline(
        timeoutMs,
        signal,
        `Timeout: El servidor local tardó demasiado en responder (>${limitLabel}).`,
        async (requestSignal, isCancelled) => {
            let res;
            try {
                res = await fetch(`${url}/models`, { signal: requestSignal });
            } catch (error) {
                if (error instanceof TypeError && !isCancelled()) error.retryable = true;
                throw error;
            }
            if (!res.ok) throw buildLocalHttpError(res);
            const data = await res.json();

            if (data.data && Array.isArray(data.data)) {
                return data.data.map(m => m.id).sort();
            }
            throw new Error("Formato de respuesta desconocido del servidor local.");
        }
    );
};

export const translateWithLocalLLM = async (url, model, text, targetLang, { timeoutMs = 300000, signal } = {}) => {
    const prompt = `TASK: Translate the values of this JSON to target language code: "${targetLang}".

RULES:
1. Output ONLY a valid JSON object. No markdown, no explanations, no extra text.
2. DO NOT translate keys, only values.
3. Preserve all formatting codes (§, &a, &r, &6, %, <br>) and placeholders like [[VAR_N]].
4. Preserve escaped characters like \\n, \\t exactly as they are.
5. The input is Minecraft quest/mod text. Use key names as context.
6. Return EXACTLY a JSON object with the same keys and translated values.

INPUT JSON:
${text}`;

    const limitLabel = timeoutMs >= 1000 ? `${Math.round(timeoutMs / 1000)}s` : `${timeoutMs}ms`;
    return runWithDeadline(
        timeoutMs,
        signal,
        `Timeout: El modelo local tardó demasiado en responder (>${limitLabel}). Puede estar trabado.`,
        async (requestSignal, isCancelled) => {
            let res;
            try {
                res = await fetch(`${url}/chat/completions`, {
                    method: 'POST',
                    signal: requestSignal,
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        model: model,
                        response_format: { type: "json_object" },
                        messages: [
                            { role: "system", content: "You are a JSON translator. You ONLY output valid JSON. No thinking, no explanations." },
                            { role: "user", content: prompt }
                        ],
                        temperature: 0.1,
                        max_tokens: 8192
                    })
                });
            } catch (error) {
                if (error instanceof TypeError && !isCancelled()) error.retryable = true;
                throw error;
            }

            if (!res.ok) throw buildLocalHttpError(res);
            const data = await res.json();
            if (!data.choices?.[0]?.message?.content) throw new Error("La IA local no generó respuesta.");

            let txt = data.choices[0].message.content;

            // Limpiar "thinking mode" de Qwen3/DeepSeek
            txt = txt.replace(/<think>[\s\S]*?<\/think>/g, '');

            txt = txt.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
            return JSON.parse(txt);
        }
    );
};
