export function explainRateLimit(status, message) {
    return Number(status) === 429
        ? `${message} — Error 429: El proveedor alcanzó un límite de solicitudes o está saturado. Esperá o elegí otro proveedor con cuota disponible. Tus archivos originales se conservan.`
        : message;
}

/**
 * Parse retry wait duration embedded in provider error text (e.g. "try again in 6.42s").
 */
export function parseRetryAfterFromMessage(message = '') {
    const match = String(message).match(/(?:try again|retry|wait)\s+(?:in|after)\s+(?:(\d+)\s*m(?:in(?:ute)?s?)?\s*)?(\d+(?:\.\d+)?)\s*(ms|s|sec(?:ond)?s?)/i);
    if (!match) return undefined;
    const minutes = match[1] ? Number(match[1]) : 0;
    const value = Number(match[2]);
    const unit = match[3].toLowerCase();
    if (!Number.isFinite(minutes) || !Number.isFinite(value)) return undefined;
    const ms = unit === 'ms' ? value : value * 1000;
    return Math.max(0, Math.ceil(minutes * 60_000 + ms));
}

/**
 * Detect daily quota exhaustion messages that will not clear after a short backoff.
 */
export function isDailyQuotaError(message = '') {
    return /\b(per[- ]day|daily|requests per day|tokens per day|rpd|tpd|day limit|quota exceeded for the day)\b/i.test(String(message));
}

/**
 * Detect account-wide daily quota limits that apply across every model of the provider.
 */
export function isAccountWideDailyQuotaError(message = '') {
    return /\bfree-models-per-day\b/i.test(String(message || ''));
}
