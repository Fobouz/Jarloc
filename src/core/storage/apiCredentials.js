export const CREDENTIAL_KEYS = Object.freeze({
    gemini: 'gemini_key_v5', groq: 'groq_key', deepseek: 'deepseek_key', openrouter: 'openrouter_key',
});
const preferenceKey = provider => `jarloc-remember-${provider}`;

export function browserCredentialStorage() {
    try { return window.localStorage; } catch { return null; }
}

export function readCredentials(storage) {
    const keys = {}, remembered = {}, legacy = {};
    for (const [provider, key] of Object.entries(CREDENTIAL_KEYS)) {
        try {
            keys[provider] = storage?.getItem(key) || '';
            // Existing saved keys are disclosed, not silently deleted or newly opted in.
            remembered[provider] = Boolean(keys[provider]);
            legacy[provider] = Boolean(keys[provider]) && storage?.getItem(preferenceKey(provider)) !== 'true';
        } catch { keys[provider] = ''; remembered[provider] = false; legacy[provider] = false; }
    }
    return { keys, remembered, legacy };
}

export function forgetCredential(storage, provider) {
    if (!storage || !Object.hasOwn(CREDENTIAL_KEYS, provider)) return false;
    try {
        storage.removeItem(CREDENTIAL_KEYS[provider]);
        storage.removeItem(preferenceKey(provider));
        return true;
    } catch { return false; }
}

export function saveCredential(storage, provider, value) {
    if (!storage || !Object.hasOwn(CREDENTIAL_KEYS, provider) || typeof value !== 'string' || !value) return false;
    try {
        storage.setItem(CREDENTIAL_KEYS[provider], value);
        storage.setItem(preferenceKey(provider), 'true');
        return true;
    } catch { return false; }
}
