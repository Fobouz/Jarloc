import React from 'react';
import {
    FileText, CheckCircle2, Loader2, AlertCircle, Download,
    AlertTriangle, Pause, Play, Square, Trash2, RotateCcw,
    Archive, Save, Layers
} from 'lucide-react';
import Button from './ui/Button';

const BatchProgress = ({
    files = [],
    status = 'idle',
    onDownloadAll,
    onTranslate,
    onPause,
    onResume,
    onStop,
    onClear,
    onExportProgress,
    onImportProgress,
    onReexportCached,
    reuseExisting = false,
    onReuseExisting,
    minecraftVersion = '1.20.1',
    onMinecraftVersion
}) => {
    const batchFiles = files || [];
    const completedCount = batchFiles.filter(f => f.status === 'done' || (f.status === 'warning' && !f.retryable)).length;
    const totalCount = batchFiles.length;
    const isAllDone = completedCount === totalCount && totalCount > 0;
    const hasPending = batchFiles.some(f => f.status === 'pending' || f.status === 'error');
    const hasRetryable = batchFiles.some(f => f.retryable);
    const downloadableCount = batchFiles.filter(f => ['done', 'warning'].includes(f.status) && f.result).length;
    const isRunning = status === 'running';
    const isPaused = status === 'paused';

    return (
        <div className="w-full h-full flex flex-col overflow-hidden">
            {/* Header */}
            <div className="p-3.5 border-b border-[var(--glass-border)] bg-black/30 flex justify-between items-center flex-wrap gap-3">
                <div className="flex items-center gap-3">
                    <Layers size={22} strokeWidth={1.75} className="text-purple-300 shrink-0" aria-hidden="true" />
                    <div>
                        <h2 className="text-base font-bold text-gradient leading-tight">
                            Progreso del Lote
                        </h2>
                        <p className="text-xs text-[var(--color-text-muted)] font-mono tabular-nums mt-0.5">
                            {completedCount} de {totalCount} archivos procesados
                            {isPaused && <span className="ml-2 text-amber-300">(PAUSADO)</span>}
                            {isRunning && <span className="ml-2 text-cyan-300">(Traduciendo...)</span>}
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    {hasRetryable && !hasPending && !isRunning && !isPaused && (
                        <Button onClick={onTranslate} variant="primary" className="!py-1.5 !px-3 text-xs">
                            <RotateCcw size={14} strokeWidth={1.9} aria-hidden="true" />
                            Reintentar pendientes
                        </Button>
                    )}

                    <label className="text-xs text-[var(--color-text-secondary)] flex items-center gap-2">
                        Minecraft
                        <select
                            aria-label="Versión de Minecraft del pack"
                            value={minecraftVersion}
                            onChange={event => onMinecraftVersion?.(event.target.value)}
                            className="glass-input workspace-select px-2.5 py-1.5 text-xs"
                        >
                            <option value="1.20.1" className="bg-[#0e1322]">1.20.1</option>
                            <option value="1.21.1" className="bg-[#0e1322]">1.21.1</option>
                        </select>
                    </label>

                    {/* Start/Translate Button */}
                    {!isAllDone && hasPending && !isRunning && !isPaused && (
                        <Button
                            onClick={onTranslate}
                            variant="primary"
                            className="!px-3.5 !py-1.5 text-xs"
                        >
                            <Play size={14} strokeWidth={2} aria-hidden="true" />
                            Traducir Lote
                        </Button>
                    )}

                    {/* Pause Button */}
                    {isRunning && onPause && (
                        <Button
                            onClick={onPause}
                            variant="ghost"
                            className="!px-3 !py-1.5 text-xs border-amber-400/45 hover:bg-amber-500/15"
                        >
                            <Pause size={14} strokeWidth={1.9} className="text-amber-300" aria-hidden="true" />
                            Pausar
                        </Button>
                    )}

                    {/* Resume Button */}
                    {isPaused && onResume && (
                        <Button
                            onClick={onResume}
                            variant="primary"
                            className="!px-3 !py-1.5 text-xs"
                        >
                            <Play size={14} strokeWidth={2} aria-hidden="true" />
                            Reanudar
                        </Button>
                    )}

                    {/* Stop Button */}
                    {(isRunning || isPaused) && onStop && (
                        <Button
                            onClick={onStop}
                            variant="danger"
                            className="!px-3 !py-1.5 text-xs"
                        >
                            <Square size={13} fill="currentColor" aria-hidden="true" />
                            Detener
                        </Button>
                    )}

                    {/* Download Button */}
                    {downloadableCount > 0 && (
                        <Button
                            onClick={onDownloadAll}
                            variant="secondary"
                            className="!px-3.5 !py-1.5 text-xs"
                        >
                            <Download size={14} strokeWidth={1.9} aria-hidden="true" />
                            {isAllDone ? 'Descargar Todo' : `Descargar (${downloadableCount})`}
                        </Button>
                    )}

                    {/* Reexport Cached Button */}
                    {onReexportCached && !isRunning && !isPaused && totalCount > 0 && (
                        <Button
                            onClick={onReexportCached}
                            variant="ghost"
                            className="!px-3 !py-1.5 text-xs"
                        >
                            <Archive size={14} strokeWidth={1.85} aria-hidden="true" />
                            Exportar desde caché
                        </Button>
                    )}

                    {/* Clear Button */}
                    {!isRunning && !isPaused && onClear && (
                        <Button
                            onClick={onClear}
                            variant="ghost"
                            aria-label="Vaciar lote"
                            title="Vaciar lote"
                            className="!px-2.5 !py-1.5 border-rose-500/30 hover:bg-rose-500/15 hover:border-rose-400/50"
                        >
                            <Trash2 size={14} strokeWidth={1.9} className="text-rose-400" aria-hidden="true" />
                        </Button>
                    )}
                </div>
            </div>

            {onExportProgress && (
                <div className="px-4 py-2.5 text-xs border-b border-[var(--glass-border)] bg-[#090d1b]/65 space-y-2 text-[var(--color-text-secondary)]">
                    <p className="text-[var(--color-text-muted)]">
                        El progreso de idiomas se guarda en este navegador. Vuelve a seleccionar los mismos mods e idioma para retomar.
                    </p>
                    <div className="flex items-center gap-3 flex-wrap">
                        <button
                            type="button"
                            onClick={onExportProgress}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--glass-border-strong)] bg-white/[0.04] hover:bg-purple-500/15 hover:border-purple-400/45 text-slate-200 cursor-pointer transition-colors"
                        >
                            <Save size={12} strokeWidth={1.9} className="text-cyan-300" aria-hidden="true" />
                            Guardar copia del progreso
                        </button>
                        {!isRunning && !isPaused && (
                            <label className="inline-flex items-center gap-2 text-[var(--color-text-secondary)]">
                                <span>Recuperar copia del progreso</span>
                                <input
                                    aria-label="Recuperar copia del progreso"
                                    type="file"
                                    accept=".json"
                                    onChange={onImportProgress}
                                    className="block max-w-48 text-[11px] text-[var(--color-text-muted)]"
                                />
                            </label>
                        )}
                    </div>
                    <label className="flex gap-2 items-center cursor-pointer">
                        <input
                            type="checkbox"
                            checked={reuseExisting}
                            disabled={isRunning || isPaused}
                            onChange={e => onReuseExisting?.(e.target.checked)}
                            className="accent-purple-500"
                        />
                        Conservar traducciones válidas incluidas en los mods
                    </label>
                    <p className="text-[11px] text-[var(--color-text-muted)]">
                        Activa esta opción si confías en el idioma incluido. Las cadenas que alteran variables se vuelven a traducir; el resto se conserva. El progreso del mismo JAR se recupera automáticamente.
                    </p>
                </div>
            )}

            {/* Progress Bar */}
            {totalCount > 0 && (
                <div className="px-4 py-2.5 bg-black/25 border-b border-[var(--glass-border)] tabular-nums">
                    <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs text-cyan-300 font-mono">
                            Progreso: {completedCount}/{totalCount}
                        </span>
                        <span className="text-xs text-[var(--color-text-muted)] font-mono">
                            {totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0}%
                        </span>
                    </div>
                    <div className="h-2 bg-[var(--surface-inset)] rounded-full overflow-hidden border border-[var(--glass-border)]">
                        <div
                            className="h-full transition-all duration-500 rounded-full"
                            style={{
                                width: `${totalCount > 0 ? (completedCount / totalCount) * 100 : 0}%`,
                                background: 'var(--gradient-brand)'
                            }}
                        />
                    </div>
                </div>
            )}

            {/* File List */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-2 custom-scrollbar bg-black/15">
                {batchFiles.map((file, index) => (
                    <div
                        key={index}
                        className={`
                            flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border transition-all
                            ${file.status === 'translating'
                                ? 'bg-purple-500/15 border-purple-400/50 shadow-[0_0_16px_rgba(168,85,247,0.18)]'
                                : file.status === 'done'
                                    ? 'bg-emerald-500/[0.08] border-emerald-500/25'
                                    : file.status === 'warning'
                                        ? 'bg-amber-500/[0.08] border-amber-500/25'
                                        : file.status === 'error'
                                            ? 'bg-rose-500/[0.09] border-rose-500/30'
                                            : 'bg-[#090d1b]/60 border-[var(--glass-border)] hover:bg-white/[0.04]'}
                        `}
                    >
                        <div className="flex items-center gap-3 overflow-hidden">
                            <div
                                className={`
                                    w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border
                                    ${file.status === 'translating'
                                        ? 'bg-purple-500/20 border-purple-400/40 text-purple-200'
                                        : file.status === 'done'
                                            ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-400'
                                            : file.status === 'warning'
                                                ? 'bg-amber-500/15 border-amber-400/30 text-amber-300'
                                                : file.status === 'error'
                                                    ? 'bg-rose-500/15 border-rose-400/30 text-rose-400'
                                                    : 'bg-white/[0.03] border-white/[0.08] text-[var(--color-text-muted)]'}
                                `}
                            >
                                {file.status === 'translating' ? <Loader2 size={16} strokeWidth={2} className="animate-spin" aria-hidden="true" /> :
                                    file.status === 'done' ? <CheckCircle2 size={16} strokeWidth={2} aria-hidden="true" /> :
                                        file.status === 'warning' ? <AlertTriangle size={16} strokeWidth={2} aria-hidden="true" /> :
                                            file.status === 'error' ? <AlertCircle size={16} strokeWidth={2} aria-hidden="true" /> :
                                                <FileText size={16} strokeWidth={1.85} aria-hidden="true" />}
                            </div>
                            <div className="min-w-0">
                                <p className={`text-xs font-semibold truncate ${file.status === 'translating' ? 'text-white' : 'text-[var(--color-text-main)]'}`}>
                                    {file.name}
                                </p>
                                <p className="text-[11px] text-[var(--color-text-muted)] truncate font-mono">
                                    {file.status === 'pending' && 'Pendiente'}
                                    {file.status === 'translating' && (file.summary || 'Traduciendo...')}
                                    {file.status === 'done' && (file.summary || 'Completado')}
                                    {file.status === 'warning' && (file.summary || 'Sin traducción')}
                                    {file.status === 'error' && 'Error'}
                                </p>
                            </div>
                        </div>

                        {file.status === 'done' && (
                            <span className="text-[10.5px] font-semibold text-emerald-300 font-mono px-2 py-0.5 bg-emerald-500/15 rounded-full border border-emerald-400/30 shrink-0">
                                OK
                            </span>
                        )}
                        {file.status === 'warning' && (
                            <span className="text-[10.5px] font-semibold text-amber-300 font-mono px-2 py-0.5 bg-amber-500/15 rounded-full border border-amber-400/30 shrink-0">
                                {file.retryable ? 'PENDIENTES' : 'SKIP'}
                            </span>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
};

export default BatchProgress;
