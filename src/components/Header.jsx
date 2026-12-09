import React from 'react';
import {
    Cpu, Link, Coffee, Heart, Trash2,
    Sparkles, Zap, Compass, GitBranch, Server, FlaskConical
} from 'lucide-react';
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

const PROVIDERS = [
    { id: 'gemini', label: 'gemini', placeholder: 'Gemini', capitalize: true, Icon: Sparkles },
    { id: 'groq', label: 'groq', placeholder: 'Groq', capitalize: true, Icon: Zap },
    { id: 'deepseek', label: 'DeepSeek', placeholder: 'DeepSeek', capitalize: false, Icon: Compass },
    { id: 'openrouter', label: 'OpenRouter', placeholder: 'OpenRouter', capitalize: false, Icon: GitBranch },
    { id: 'local', label: 'Local', placeholder: 'Local', capitalize: false, Icon: Server },
    { id: 'hymt2', label: 'Hy-MT2 experimental', placeholder: 'Hy-MT2', capitalize: false, Icon: FlaskConical }
];

const PROVIDER_MAP = Object.fromEntries(PROVIDERS.map(item => [item.id, item]));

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
    const activeProviderName = PROVIDER_MAP[provider]?.placeholder || provider;

    return (
        <header className="workspace-header glass-panel relative">
            {/* Neon Hairline */}
            <div className="workspace-header-hairline" aria-hidden="true" />

            <div className="workspace-brand flex items-center gap-3 z-10 min-w-0">
                <img
                    src="/assets/logo-cube.png"
                    alt="JarLoc"
                    width={42}
                    height={42}
                    draggable={false}
                    className="workspace-brand-mark"
                />
                <div className="min-w-0">
                    <h1 className="text-[20px] leading-tight font-bold tracking-tight flex items-center gap-1.5 flex-wrap">
                        <span className="text-gradient">JarLoc</span>
                        <span className="workspace-badge-core">CORE</span>
                        <span className="workspace-badge-beta">BETA</span>
                    </h1>
                    <p className="workspace-brand-subtitle">Traducción de mods</p>
                    <span className={`connection-state connection-${connectionStatus}`}>
                        {connectionStatus === 'success'
                            ? 'Conectado'
                            : connectionStatus === 'loading'
                                ? 'Conectando…'
                                : connectionStatus === 'error'
                                    ? 'Error de conexión'
                                    : 'Sin conexión'}
                    </span>
                </div>
            </div>

            <div className="workspace-connection flex flex-wrap items-center gap-2 z-10">
                {/* Java ASM Status — harmonized with dark toolbar controls */}
                {javaEnabled && (
                    <div
                        className={`relative h-[34px] w-[34px] rounded-[9px] border transition-colors flex items-center justify-center shrink-0 ${
                            isJavaReady
                                ? 'bg-white/[0.04] border-slate-500/35 text-slate-200'
                                : 'bg-white/[0.02] border-[var(--glass-border)] text-slate-500'
                        }`}
                        title={isJavaReady ? 'Motor para leer textos del código: listo' : 'Preparando el motor para leer textos del código…'}
                    >
                        <Coffee size={15} strokeWidth={1.75} className={!isJavaReady ? 'opacity-55' : ''} aria-hidden="true" />
                        {isJavaReady && (
                            <span
                                aria-hidden="true"
                                className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-emerald-400/90"
                            />
                        )}
                    </div>
                )}

                {/* Provider Selector */}
                <div className="provider-selector flex items-center">
                    {PROVIDERS.map(item => (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => setProvider(item.id)}
                            aria-pressed={provider === item.id}
                            data-connected={connectedProviders[item.id] ? 'true' : undefined}
                            className={item.capitalize ? 'capitalize' : ''}
                        >
                            {React.createElement(item.Icon, {
                                size: 13,
                                strokeWidth: 1.75,
                                'aria-hidden': 'true',
                                className: provider === item.id ? 'text-cyan-300 shrink-0' : 'opacity-70 shrink-0'
                            })}
                            {item.label}
                            {connectedProviders[item.id] && (
                                <span
                                    aria-hidden="true"
                                    className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]"
                                />
                            )}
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
                            className="glass-input px-3 py-1.5 text-xs w-40 2xl:w-48"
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
                                className="glass-input px-3 py-1.5 text-xs w-52"
                            />
                            <label className="sr-only" htmlFor="hymt2-token">Token opcional de Hy-MT2</label>
                            <input
                                id="hymt2-token"
                                type="password"
                                value={apiKeys.hymt2 || ''}
                                onChange={(e) => onApiKeyChange(e.target.value)}
                                placeholder="Token local (opcional)"
                                autoComplete="off"
                                className="glass-input px-3 py-1.5 text-xs w-44"
                            />
                            <p className="w-full text-xs text-amber-300/95" role="note">
                                Requiere servidor local compatible. Si falla, se conserva el original; no hace falta revisión obligatoria.
                            </p>
                        </div>
                    ) : (
                        <input
                            aria-label={`Clave API de ${provider}`}
                            type="password"
                            value={apiKeys[provider] || ''}
                            onChange={(e) => onApiKeyChange(e.target.value)}
                            placeholder={`API Key de ${activeProviderName}...`}
                            autoComplete="off"
                            className="glass-input px-3 py-1.5 text-xs w-40 2xl:w-48"
                        />
                    )}
                </div>

                {!['local', 'hymt2'].includes(provider) && (
                    <div className="credential-controls">
                        <label>
                            <input
                                type="checkbox"
                                checked={rememberKey}
                                onChange={event => onRememberKeyChange(event.target.checked)}
                            />
                            Recordar clave en este navegador al conectar
                        </label>
                        <button type="button" onClick={onClearKey}>
                            <Trash2 size={12} strokeWidth={1.75} aria-hidden="true" />
                            Borrar clave
                        </button>
                        <p>Sin marcar, una clave nueva se usa solo mientras esta página permanezca abierta.</p>
                        {legacyKey && (
                            <p role="note">
                                Esta clave ya estaba guardada por una versión anterior. Podés desmarcar la opción para dejar de guardarla o borrarla.
                            </p>
                        )}
                        {credentialNotice && <p role="status">{credentialNotice}</p>}
                    </div>
                )}

                {/* Connect Button — keeps Lucide Link (svg.lucide-link) for tests & accessibility */}
                <Button
                    aria-label="Conectar proveedor"
                    onClick={onConnect}
                    disabled={connectionStatus === 'loading'}
                    variant={connectionStatus === 'success' ? 'secondary' : connectionStatus === 'error' ? 'danger' : 'primary'}
                    className="!px-2.5 !py-0 h-[34px] min-w-[36px]"
                    title="Conectar proveedor"
                >
                    {connectionStatus === 'loading'
                        ? <Cpu className="animate-spin" size={16} strokeWidth={1.75} aria-hidden="true" />
                        : <Link size={16} strokeWidth={1.75} aria-hidden="true" />}
                </Button>

                {/* Model Selector (must remain first <select> in header when models are loaded) */}
                {modelsList?.length > 0 && (
                    <select
                        aria-label="Modelo de traducción"
                        value={selectedModel}
                        onChange={(e) => setSelectedModel(e.target.value)}
                        className="glass-input workspace-select px-3 py-1.5 text-xs max-w-[230px]"
                    >
                        {modelsList.map(m => (
                            <option key={m} value={m} className="bg-[#0e1322] text-slate-100">
                                {m}
                            </option>
                        ))}
                    </select>
                )}

                {/* Language Selector */}
                {provider === 'hymt2' && targetLang !== 'es' && targetLang !== 'es_es' && (
                    <p className="text-xs text-amber-300" role="status">
                        Hy-MT2 experimental solo admite Español (España).
                    </p>
                )}
                <select
                    aria-label="Idioma de destino"
                    value={provider === 'hymt2' && targetLang === 'es' ? 'es_es' : targetLang}
                    onChange={(e) => setTargetLang(e.target.value)}
                    className="glass-input workspace-select px-3 py-1.5 text-xs"
                >
                    {(provider === 'hymt2'
                        ? [
                            ...(targetLang !== 'es' && targetLang !== 'es_es'
                                ? [{ code: targetLang, name: `${targetLang} (no compatible)`, disabled: true }]
                                : []),
                            { code: 'es_es', name: 'Español (España)' }
                        ]
                        : LANGUAGES
                    ).map(l => (
                        <option key={l.code} value={l.code} disabled={l.disabled} className="bg-[#0e1322] text-slate-100">
                            {l.name}
                        </option>
                    ))}
                </select>

                {/* Ko-fi Button — restrained dark theme outline harmonizing with the bar */}
                <a
                    href="https://ko-fi.com/fouboz"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-[34px] w-[34px] rounded-[9px] bg-white/[0.03] border border-[var(--glass-border)] text-slate-400 hover:text-rose-300 hover:border-rose-400/35 hover:bg-rose-500/10 transition-colors flex items-center justify-center shrink-0"
                    title="Apoyar en Ko-fi"
                    aria-label="Apoyar en Ko-fi"
                >
                    <Heart size={15} strokeWidth={1.75} aria-hidden="true" />
                </a>
            </div>
        </header>
    );
};

export default Header;
