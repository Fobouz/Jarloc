const MAX_MESSAGE_LENGTH = 2400;
const CONTEXT_FIELDS = [
    'provider', 'model', 'language', 'currentFile', 'batch', 'status',
    'exportMode', 'progress', 'reports', 'sum', 'latency', 'tokens',
    'fieldMetadata'
];
const SECRET_KEYS = /(?:api.?key|authorization|secret|password|token|header|request|source|code|raw)/i;

function redactKnownSecrets(text, secrets) {
    let result = text;
    for (const secret of Array.isArray(secrets) ? secrets : []) {
        if (typeof secret === 'string' && secret.length > 0) {
            result = result.replaceAll(secret, '[REDACTED]');
        }
    }
    return result;
}

export function sanitizeDiagnosticMessage(value, secrets = []) {
    let message;
    try {
        message = typeof value === 'string' ? value : String(value ?? '');
    } catch {
        message = '[unavailable message]';
    }
    message = redactKnownSecrets(message, secrets)
        .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [REDACTED]')
        .replace(/\bAIza[\w-]{20,}/g, '[REDACTED]')
        .replace(/\bsk-[A-Za-z0-9_-]{12,}/g, '[REDACTED]')
        .replace(/\bgh[pousr]_[A-Za-z0-9]{20,}/g, '[REDACTED]')
        .replace(/(https?:\/\/)[^/\s@]+@/gi, '$1[REDACTED]@')
        .replace(/(["']?(?:api[_-]?key|access[_-]?token|password|authorization)["']?\s*[:=]\s*)(?:["'][^"']*["']|[^\s,;}]+)/gi, '$1[REDACTED]')
        .replace(/(https?:\/\/[^\s?#]+)\?[^\s#]*/gi, '$1?[REDACTED]');
    return message.length > MAX_MESSAGE_LENGTH
        ? `${message.slice(0, MAX_MESSAGE_LENGTH)}…[truncated]`
        : message;
}

function safeValue(value, secrets, depth = 0) {
    if (depth > 3) return undefined;
    if (value == null) return value;
    if (typeof value === 'string') return sanitizeDiagnosticMessage(value, secrets);
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (Array.isArray(value)) return value.slice(0, 100).map(item => safeValue(item, secrets, depth + 1));
    if (typeof value !== 'object') return undefined;
    return Object.fromEntries(Object.entries(value)
        .filter(([key]) => !SECRET_KEYS.test(key))
        .map(([key, item]) => [key, safeValue(item, secrets, depth + 1)])
        .filter(([, item]) => item !== undefined));
}

export function createDiagnosticEvent(msg, type, secrets = [], context = {}) {
    return {
        id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        at: new Date().toISOString(),
        time: new Date().toLocaleTimeString(),
        type: ['info', 'success', 'error', 'warning', 'debug'].includes(type) ? type : 'info',
        msg: sanitizeDiagnosticMessage(msg, secrets),
        context: buildSafeContext(context, secrets)
    };
}

function buildSafeContext(context, secrets = []) {
    if (!context || typeof context !== 'object' || Array.isArray(context)) return {};
    return Object.fromEntries(CONTEXT_FIELDS
        .filter(key => Object.hasOwn(context, key))
        .map(key => [key, safeValue(context[key], secrets)])
        .filter(([, value]) => value !== undefined));
}

export function buildDiagnosticReport(logs, context = {}) {
    const source = Array.isArray(logs) ? logs : [];
    const safeLogs = source.slice(-2000).map(log => ({
        id: sanitizeDiagnosticMessage(log?.id ?? '', []),
        time: sanitizeDiagnosticMessage(log?.time ?? '', []),
        at: sanitizeDiagnosticMessage(log?.at ?? '', []),
        type: sanitizeDiagnosticMessage(log?.type ?? 'info', []),
        msg: sanitizeDiagnosticMessage(log?.msg ?? '', []),
        context: buildSafeContext(log?.context)
    }));
    return {
        schema: 'diagnostic-v1',
        version: 1,
        generatedAt: new Date().toISOString(),
        context: buildSafeContext(context),
        logs: safeLogs
    };
}
