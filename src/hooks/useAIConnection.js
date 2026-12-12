import { useRef, useState } from 'react';
import { discoverGeminiModels } from '../core/translators/gemini.js';
import { discoverLocalModels } from '../core/translators/localLLM.js';
import { discoverOpenAIModels, PROVIDERS_CONFIG } from '../core/translators/openaiCompatible.js';
import { hyMT2BaseUrl } from '../core/translators/hymt2Endpoint.js';
import { SMART_ROUTABLE_PROVIDERS, pickBestDefaultModel, sortModelsForProvider } from '../core/translation/modelRouter.js';
import { browserCredentialStorage, readCredentials, saveCredential, forgetCredential, CREDENTIAL_KEYS } from '../core/storage/apiCredentials.js';

const HY_MODEL = 'hy-mt2-1.8b-q8';
const HY_DEFAULT_URL = 'http://127.0.0.1:18791/v1';

function getHyModelsUrl(endpoint) {
    return `${hyMT2BaseUrl(endpoint)}/models`;
}

async function discoverHyModels(endpoint, token, signal) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error('Tiempo de espera agotado al conectar con Hy-MT2 (10 s).')), 10_000);
    const abortFromCaller = () => controller.abort(signal.reason);
    signal?.addEventListener('abort', abortFromCaller, { once: true });
    try {
        const headers = { Accept: 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        const response = await fetch(getHyModelsUrl(endpoint), { headers, signal: controller.signal, redirect: 'error' });
        const body = await response.json().catch(() => null);
        if (!response.ok) {
            const detail = body?.error?.message || body?.error || response.statusText;
            throw new Error(`Hy-MT2 respondió ${response.status}: ${detail || 'error del servidor'}`);
        }
        const models = Array.isArray(body?.data) ? body.data.map(model => model?.id).filter(Boolean) : [];
        if (!models.includes(HY_MODEL)) {
            throw new Error(`El servidor local no ofrece el modelo requerido ${HY_MODEL}.`);
        }
        return [HY_MODEL];
    } catch (error) {
        if (controller.signal.aborted && !signal?.aborted && controller.signal.reason instanceof Error) throw controller.signal.reason;
        if (error.name === 'AbortError') throw new Error('Conexión con Hy-MT2 cancelada o agotada.');
        throw error;
    } finally {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', abortFromCaller);
    }
}

export const useAIConnection = (log) => {
    const [provider, setProviderState] = useState('gemini'); // Gemini sigue siendo el proveedor predeterminado.
    const [localUrlState, setLocalUrlState] = useState('http://localhost:11434/v1');
    const [hyUrl, setHyUrl] = useState(HY_DEFAULT_URL);

    const initialCredentials = useRef();
    if (initialCredentials.current === undefined) initialCredentials.current = readCredentials(browserCredentialStorage());
    const [apiKeys, setApiKeys] = useState(initialCredentials.current?.keys || {});
    const [rememberedKeys, setRememberedKeys] = useState(initialCredentials.current?.remembered || {});
    const [legacyKeys, setLegacyKeys] = useState(initialCredentials.current?.legacy || {});
    // Do not retain a second copy of initial secrets after initialization.
    initialCredentials.current = null;
    const [credentialNotices, setCredentialNotices] = useState({});
    const rememberedRef = useRef(rememberedKeys);
    rememberedRef.current = rememberedKeys;

    const [modelsList, setModelsList] = useState([]);
    const [selectedModel, setSelectedModelState] = useState('');
    const [connectionStatus, setConnectionStatus] = useState('idle');
    const [connectedProviders, setConnectedProviders] = useState({});
    const [modelFailoverEnabled, setModelFailoverEnabledState] = useState(true);
    const [crossProviderRoutingEnabled, setCrossProviderRoutingEnabledState] = useState(false);
    const [strictLocalMode, setStrictLocalModeState] = useState(false);
    const generationRef = useRef(0);
    const activeControllerRef = useRef(null);
    const providerRef = useRef(provider);
    const apiKeysRef = useRef(apiKeys);
    const selectedModelRef = useRef(selectedModel);
    const connectedProvidersRef = useRef(connectedProviders);
    const modelFailoverEnabledRef = useRef(modelFailoverEnabled);
    const crossProviderRoutingEnabledRef = useRef(crossProviderRoutingEnabled);
    const strictLocalModeRef = useRef(strictLocalMode);

    // Runtime consumers read current values from refs without waiting for effects.
    providerRef.current = provider;
    apiKeysRef.current = apiKeys;
    selectedModelRef.current = selectedModel;
    connectedProvidersRef.current = connectedProviders;
    modelFailoverEnabledRef.current = modelFailoverEnabled;
    crossProviderRoutingEnabledRef.current = crossProviderRoutingEnabled;
    strictLocalModeRef.current = strictLocalMode;

    const setModelFailoverEnabled = (enabled) => {
        const next = Boolean(enabled);
        modelFailoverEnabledRef.current = next;
        setModelFailoverEnabledState(next);
    };
    const setCrossProviderRoutingEnabled = (enabled) => {
        const next = Boolean(enabled) && !strictLocalModeRef.current;
        crossProviderRoutingEnabledRef.current = next;
        setCrossProviderRoutingEnabledState(next);
    };
    const setStrictLocalMode = (enabled) => {
        const next = Boolean(enabled);
        strictLocalModeRef.current = next;
        setStrictLocalModeState(next);
        if (next) {
            crossProviderRoutingEnabledRef.current = false;
            setCrossProviderRoutingEnabledState(false);
        }
    };

    const setSelectedModel = (model) => {
        selectedModelRef.current = model;
        setSelectedModelState(model);
        setConnectedProviders(prev => {
            const active = prev[providerRef.current];
            if (!active || active.model === model) return prev;
            return { ...prev, [providerRef.current]: { ...active, model } };
        });
    };

    const invalidateConnection = (targetProvider = providerRef.current) => {
        generationRef.current += 1;
        activeControllerRef.current?.abort();
        activeControllerRef.current = null;
        setConnectedProviders(prev => {
            if (!Object.hasOwn(prev, targetProvider)) return prev;
            const next = { ...prev };
            delete next[targetProvider];
            connectedProvidersRef.current = next;
            return next;
        });
        if (targetProvider === providerRef.current) {
            setModelsList([]);
            selectedModelRef.current = '';
            setSelectedModelState('');
            setConnectionStatus('idle');
        }
    };

    const setProvider = (nextProvider) => {
        if (nextProvider === provider) return;
        generationRef.current += 1;
        activeControllerRef.current?.abort();
        activeControllerRef.current = null;
        providerRef.current = nextProvider;
        setProviderState(nextProvider);
        const existing = connectedProvidersRef.current[nextProvider];
        if (existing) {
            setModelsList(existing.models);
            selectedModelRef.current = existing.model;
            setSelectedModelState(existing.model);
            setConnectionStatus('success');
        } else {
            setModelsList([]);
            selectedModelRef.current = '';
            setSelectedModelState('');
            setConnectionStatus('idle');
        }
    };
    const localUrl = provider === 'hymt2' ? hyUrl : localUrlState;
    const setLocalUrl = (value) => {
        if (provider === 'hymt2') {
            if (value !== hyUrl) invalidateConnection();
            setHyUrl(value);
        } else {
            if (value !== localUrlState) invalidateConnection();
            setLocalUrlState(value);
        }
    };

    const handleApiKeyChange = (value) => {
        if (value !== (apiKeysRef.current[provider] || '')) invalidateConnection();
        apiKeysRef.current = { ...apiKeysRef.current, [provider]: value };
        setApiKeys(prev => ({ ...prev, [provider]: value }));
    };
    const setRememberKey = enabled => {
        rememberedRef.current = { ...rememberedRef.current, [provider]: enabled };
        setRememberedKeys(rememberedRef.current);
        setLegacyKeys(prev => ({ ...prev, [provider]: false }));
        const removed = enabled || forgetCredential(browserCredentialStorage(), provider);
        setCredentialNotices(prev => ({ ...prev, [provider]: enabled
            ? 'La clave se guardará al conectar. Quien tenga acceso a este navegador puede leerla.'
            : removed ? 'La clave ya no se guarda en este navegador. Podés seguir usándola en esta sesión.'
                : 'No se pudo borrar la clave guardada. Revisá los datos de este sitio en el navegador.' }));
    };
    const clearApiKey = () => {
        invalidateConnection();
        apiKeysRef.current = { ...apiKeysRef.current, [provider]: '' };
        setApiKeys(prev => ({ ...prev, [provider]: '' }));
        rememberedRef.current = { ...rememberedRef.current, [provider]: false };
        setRememberedKeys(rememberedRef.current);
        setLegacyKeys(prev => ({ ...prev, [provider]: false }));
        const removed = provider === 'hymt2' || forgetCredential(browserCredentialStorage(), provider);
        setCredentialNotices(prev => ({ ...prev, [provider]: removed ? 'Clave borrada de JarLoc en este navegador. No se revocó en el proveedor.' : 'La clave se quitó de esta sesión, pero no se pudo borrar del navegador. Revisá los datos de este sitio.' }));
    };
    const clearAllApiKeys = () => {
        generationRef.current += 1;
        activeControllerRef.current?.abort();
        activeControllerRef.current = null;
        const storage = browserCredentialStorage();
        const removed = Object.keys(CREDENTIAL_KEYS).map(key => forgetCredential(storage, key)).every(Boolean);
        apiKeysRef.current = {};
        connectedProvidersRef.current = {};
        setConnectedProviders({});
        setModelsList([]);
        selectedModelRef.current = '';
        setSelectedModelState('');
        setConnectionStatus('idle');
        setApiKeys({}); rememberedRef.current = {}; setRememberedKeys({}); setLegacyKeys({});
        setCredentialNotices({});
        return removed;
    };
    const disconnectProvider = (targetProvider) => invalidateConnection(targetProvider);
    const hyToken = apiKeys.hymt2 || '';
    const handleHyTokenChange = (value) => {
        if (value !== hyToken) invalidateConnection();
        setApiKeys(prev => ({ ...prev, hymt2: value }));
    };

    const handleConnect = async () => {
        const requestId = ++generationRef.current;
        activeControllerRef.current?.abort();
        const controller = new AbortController();
        activeControllerRef.current = controller;
        const connectedProvider = provider;
        const connectedUrl = localUrl;
        const connectedToken = hyToken;
        const connectedKeys = apiKeys;
        setConnectionStatus('loading');
        setModelsList([]);
        selectedModelRef.current = '';
        setSelectedModelState('');
        const providerName = connectedProvider === 'local' ? 'Local LLM' :
            connectedProvider === 'hymt2' ? 'Hy-MT2 experimental' :
                connectedProvider === 'gemini' ? 'Google Gemini' :
                    PROVIDERS_CONFIG[connectedProvider]?.name || connectedProvider;
        log(`Conectando a ${providerName}...`, 'info');

        try {
            let validModels = [];
            if (connectedProvider === 'gemini') {
                validModels = await discoverGeminiModels(connectedKeys.gemini, { signal: controller.signal });
            } else if (connectedProvider === 'local') {
                validModels = await discoverLocalModels(connectedUrl, { signal: controller.signal });
            } else if (connectedProvider === 'hymt2') {
                validModels = await discoverHyModels(connectedUrl, connectedToken, controller.signal);
            } else if (['groq', 'deepseek', 'openrouter'].includes(connectedProvider)) {
                validModels = await discoverOpenAIModels(connectedProvider, connectedKeys[connectedProvider]);
            }
            if (requestId !== generationRef.current || connectedProvider !== providerRef.current) return;
            if (validModels.length === 0) throw new Error('No se encontraron modelos disponibles.');
            if (Object.hasOwn(CREDENTIAL_KEYS, connectedProvider) && rememberedRef.current[connectedProvider]) {
                const saved = saveCredential(browserCredentialStorage(), connectedProvider, connectedKeys[connectedProvider]);
                setCredentialNotices(prev => ({ ...prev, [connectedProvider]: saved
                    ? 'Clave guardada en este navegador. Podés borrarla cuando quieras.'
                    : 'Conexión disponible, pero no se pudo completar el guardado de la clave. Revisá los datos de este sitio antes de cerrar.' }));
                if (saved) setLegacyKeys(prev => ({ ...prev, [connectedProvider]: false }));
            }
            const orderedModels = SMART_ROUTABLE_PROVIDERS.has(connectedProvider)
                ? sortModelsForProvider(connectedProvider, validModels)
                : validModels;
            const defaultModel = SMART_ROUTABLE_PROVIDERS.has(connectedProvider)
                ? pickBestDefaultModel(connectedProvider, orderedModels)
                : orderedModels[0];
            const nextEntry = {
                provider: connectedProvider,
                model: defaultModel,
                models: orderedModels,
                localUrl: connectedUrl,
                connectedAt: Date.now()
            };
            connectedProvidersRef.current = { ...connectedProvidersRef.current, [connectedProvider]: nextEntry };
            setConnectedProviders(prev => ({ ...prev, [connectedProvider]: nextEntry }));
            setModelsList(orderedModels);
            selectedModelRef.current = defaultModel;
            setSelectedModelState(defaultModel);
            setConnectionStatus('success');
            log(`Conectado. ${validModels.length} modelos encontrados.`, 'success');
        } catch (err) {
            if (requestId !== generationRef.current || connectedProvider !== providerRef.current) return;
            setConnectionStatus('error');
            log(`Error de conexión: ${err.message}`, 'error');
        }
    };

    const routableConnections = Object.values(connectedProviders).filter(entry =>
        SMART_ROUTABLE_PROVIDERS.has(entry.provider) && (entry.provider === 'local' || Boolean(apiKeys[entry.provider]))
    );
    const routableConnectionsRef = useRef(routableConnections);
    routableConnectionsRef.current = routableConnections;

    return {
        provider, setProvider,
        localUrl, setLocalUrl,
        apiKeys, setApiKeys,
        hyToken, setHyToken: handleHyTokenChange,
        modelsList, setModelsList,
        selectedModel, setSelectedModel,
        connectionStatus, setConnectionStatus,
        connectedProviders, routableConnections, routableConnectionsRef,
        modelFailoverEnabled, setModelFailoverEnabled, modelFailoverEnabledRef,
        crossProviderRoutingEnabled, setCrossProviderRoutingEnabled, crossProviderRoutingEnabledRef,
        strictLocalMode, setStrictLocalMode, strictLocalModeRef,
        smartRoutingEnabled: crossProviderRoutingEnabled,
        setSmartRoutingEnabled: setCrossProviderRoutingEnabled,
        disconnectProvider,
        handleApiKeyChange,
        rememberKey: Boolean(rememberedKeys[provider]), setRememberKey,
        legacyKey: Boolean(legacyKeys[provider]), credentialNotice: credentialNotices[provider] || '',
        clearApiKey, clearAllApiKeys,
        handleConnect,
        providerRef,
        apiKeysRef,
        selectedModelRef
    };
};
