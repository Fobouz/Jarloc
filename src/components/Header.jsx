import React from 'react';
import { Settings, Globe, Cpu, Link, Coffee, Heart } from 'lucide-react';
import Button from './ui/Button';

const LANGUAGES = [
    { code: 'es', name: 'Español' },
    { code: 'es_es', name: 'Español (España)' },
    { code: 'en', name: 'English' },
    { code: 'pt', name: 'Português' },
    { code: 'fr', name: 'Français' },
    { code: 'de', name: 'Deutsch' },
    { code: 'it', name: 'Italiano' },
    { code: 'ru', name: 'Русский' },
    { code: 'zh', name: '简体中文' }
];

const Header = ({
    provider, setProvider,
    apiKeys, onApiKeyChange,
    localUrl, setLocalUrl,
    modelsList, selectedModel, setSelectedModel,
    targetLang, setTargetLang,
    onConnect, connectionStatus,
    connectedProviders = {},
    rememberKey, onRememberKeyChange, legacyKey, credentialNotice, onClearKey,
    isJavaReady, javaEnabled = true
}) => {
    return (
        <header className="workspace-header glass-panel relative">
            {/* Glow effect */}
            <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-purple-500 to-cyan-400 opacity-50"></div>

            <div className="workspace-brand flex items-center gap-3 z-10">
                <div className="relative group">
                    <div className="absolute -inset-1 bg-gradient-to-r from-purple-500 to-cyan-400 rounded-full blur opacity-40 group-hover:opacity-75 transition duration-1000 group-hover:duration-200"></div>
                    <div className="relative w-12 h-12 bg-black rounded-full flex items-center justify-center border border-white/10">
                        <img src="/logo.png" alt="Logo" className="w-8 h-8 object-contain" />
                    </div>
                </div>
                <div>
                    <h1 className="text-2xl font-bold tracking-tight" style={{ background: 'linear-gradient(90deg, #a855f7, #22d3ee)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                        JarLoc{' '}
                        <span style={{ color: '#22d3ee', opacity: 0.7, fontSize: '0.75rem', fontFamily: 'monospace', WebkitTextFillColor: '#22d3ee' }}>
                            CORE
                        </span>
                        <span
                            className="ml-2 px-2 py-0.5 rounded-full"
                            style={{
                                background: 'linear-gradient(90deg, #f59e0b, #f97316)',
                                color: '#000',
                                fontSize: '10px',
                                fontWeight: 'bold',
                                WebkitTextFillColor: '#000'
                            }}
                        >
                            BETA
                        </span>
                    </h1>
                    <p className="workspace-brand-subtitle">Traducción de mods</p>
                    <span className={`connection-state connection-${connectionStatus}`}>{connectionStatus === 'success' ? 'Conectado' : connectionStatus === 'loading' ? 'Conectando…' : connectionStatus === 'error' ? 'Error de conexión' : 'Sin conexión'}</span>
                </div>
            </div>

            <div className="workspace-connection flex flex-wrap items-center gap-2 z-10">
                {/* Java Status */}
                {javaEnabled && <div
                    className={`p-2 rounded-lg border transition-all flex items-center justify-center ${isJavaReady ? 'bg-orange-500/10 border-orange-500/50 text-orange-400' : 'bg-white/5 border-white/10 text-gray-500'}`}
                    title={isJavaReady ? "Motor para leer textos del código: listo" : "Preparando el motor para leer textos del código…"}
                >
                    <Coffee size={18} className={!isJavaReady ? "opacity-50" : ""} />
                </div>}

                {/* Provider Selector */}
                <div className="provider-selector flex items-center bg-black/40 rounded-lg p-1 border border-white/10">
                    {['gemini', 'groq', 'deepseek', 'openrouter', 'local', 'hymt2'].map(p => (
                        <button
                            key={p}
                            onClick={() => setProvider(p)}
                            aria-pressed={provider === p}
                            data-connected={connectedProviders[p] ? 'true' : undefined}
                            className={`px-3 py-1.5 rounded-md text-sm transition-all capitalize ${provider === p
                                ? 'bg-purple-500 text-white'
                                : 'text-gray-400 hover:text-white'
                                }`}
                        >
                            {p === 'hymt2' ? 'Hy-MT2 experimental' : p}
                            {connectedProviders[p] && <span aria-hidden="true" className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 ml-1.5 align-middle" />}
                        </button>
                    ))}
                </div>

                {/* Credentials Input */}
                <div className="relative">
                    {provider === 'local' ? (
                        <input
                            aria-label="Dirección del servidor local"
                            type="text"
                            value={localUrl}
                            onChange={(e) => setLocalUrl(e.target.value)}
                            placeholder="http://localhost:11434..."
                            className="glass-input px-3 py-2 text-sm w-48"
                        />
                    ) : provider === 'hymt2' ? (
                        <div className="flex flex-wrap items-center gap-2">
                            <label className="sr-only" htmlFor="hymt2-endpoint">Dirección del servidor Hy-MT2</label>
                            <input
                                id="hymt2-endpoint"
                                type="text"
                                value={localUrl}
                                onChange={(e) => setLocalUrl(e.target.value)}
                                placeholder="http://127.0.0.1:18791/v1"
                                className="glass-input px-3 py-2 text-sm w-56"
                            />
                            <label className="sr-only" htmlFor="hymt2-token">Token opcional de Hy-MT2</label>
                            <input
                                id="hymt2-token"
                                type="password"
                                value={apiKeys.hymt2 || ''}
                                onChange={(e) => onApiKeyChange(e.target.value)}
                                placeholder="Token local (opcional)"
                                autoComplete="off"
                                className="glass-input px-3 py-2 text-sm w-48"
                            />
                            <p className="w-full text-xs text-amber-300" role="note">
                                Requiere servidor local compatible. Si falla, se conserva el original; no hace falta revisión obligatoria.
                            </p>
                        </div>
                    ) : (
                        <input
                            aria-label={`Clave API de ${provider}`}
                            type="password"
                            value={apiKeys[provider] || ''}
                            onChange={(e) => onApiKeyChange(e.target.value)}
                            placeholder={`API Key de ${provider}...`}
                            autoComplete="off"
                            className="glass-input px-3 py-2 text-sm w-48"
                        />
                    )}
                </div>

                {!['local', 'hymt2'].includes(provider) && <div className="credential-controls">
                    <label><input type="checkbox" checked={rememberKey} onChange={event => onRememberKeyChange(event.target.checked)} /> Recordar clave en este navegador al conectar</label>
                    <button type="button" onClick={onClearKey}>Borrar clave</button>
                    <p>Sin marcar, una clave nueva se usa solo mientras esta página permanezca abierta.</p>
                    {legacyKey && <p role="note">Esta clave ya estaba guardada por una versión anterior. Podés desmarcar la opción para dejar de guardarla o borrarla.</p>}
                    {credentialNotice && <p role="status">{credentialNotice}</p>}
                </div>}

                {/* Connect Button */}
                <Button
                    aria-label="Conectar proveedor"
                    onClick={onConnect}
                    disabled={connectionStatus === 'loading'}
                    variant={connectionStatus === 'success' ? 'secondary' : connectionStatus === 'error' ? 'danger' : 'ghost'}
                    className="p-2"
                >
                    {connectionStatus === 'loading' ? <Cpu className="animate-spin" size={18} /> : <Link size={18} />}
                </Button>

                {/* Model Selector */}
                {modelsList?.length > 0 && (
                    <select
                        aria-label="Modelo de traducción"
                        value={selectedModel}
                        onChange={(e) => setSelectedModel(e.target.value)}
                        className="glass-input px-3 py-2 text-sm appearance-none cursor-pointer hover:bg-white/5"
                    >
                        {modelsList.map(m => <option key={m} value={m} className="bg-gray-900">{m}</option>)}
                    </select>
                )}

                {/* Language Selector */}
                {provider === 'hymt2' && targetLang !== 'es' && targetLang !== 'es_es' && (
                    <p className="text-xs text-amber-300" role="status">Hy-MT2 experimental solo admite Español (España).</p>
                )}
                <select
                    aria-label="Idioma de destino"
                    value={provider === 'hymt2' && targetLang === 'es' ? 'es_es' : targetLang}
                    onChange={(e) => setTargetLang(e.target.value)}
                    className="glass-input px-3 py-2 text-sm appearance-none cursor-pointer hover:bg-white/5"
                >
                    {(provider === 'hymt2' ? [
                        ...(targetLang !== 'es' && targetLang !== 'es_es' ? [{ code: targetLang, name: `${targetLang} (no compatible)`, disabled: true }] : []),
                        { code: 'es_es', name: 'Español (España)' }
                    ] : LANGUAGES).map(l => (
                        <option key={l.code} value={l.code} disabled={l.disabled} className="bg-gray-900">{l.name}</option>
                    ))}
                </select>

                {/* Ko-fi Button */}
                <a
                    href="https://ko-fi.com/fouboz"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2 rounded-lg bg-red-500/10 border border-red-500/50 text-red-400 hover:bg-red-500/20 transition-all flex items-center justify-center"
                    title="Support on Ko-fi"
                >
                    <Heart size={18} fill="currentColor" />
                </a>
            </div>
        </header>
    );
};

export default Header;
