import React from 'react';
import { FileText, CheckCircle, Loader2, AlertCircle, Download, AlertTriangle, Pause, Play, Square, Trash2 } from 'lucide-react';
import Button from './ui/Button';

const BatchProgress = ({ files = [], status = 'idle', onDownloadAll, onTranslate, onPause, onResume, onStop, onClear, onExportProgress, onImportProgress, onReexportCached, reuseExisting = false, onReuseExisting, minecraftVersion = '1.20.1', onMinecraftVersion }) => {
    // Safety check: ensure files is always an array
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
            <div className="p-4 border-b border-[var(--glass-border)] bg-black/40 flex justify-between items-center flex-wrap gap-2">
                <div>
                    <h2 className="text-lg font-bold text-gradient neon-text">
                        Progreso del Lote
                    </h2>
                    <p className="text-sm text-[var(--color-text-muted)] font-mono">
                        {completedCount} de {totalCount} archivos procesados
                        {isPaused && <span className="ml-2 text-yellow-400">(PAUSADO)</span>}
                        {isRunning && <span className="ml-2 text-cyan-400">(Traduciendo...)</span>}
                    </p>
                </div>
                <div className="flex gap-2 flex-wrap">
                    {hasRetryable && !hasPending && !isRunning && !isPaused && <Button onClick={onTranslate} variant="primary">Reintentar pendientes</Button>}
                    <label className="text-sm flex items-center gap-2">
                        Minecraft
                        <select aria-label="Versión de Minecraft del pack" value={minecraftVersion} onChange={event => onMinecraftVersion?.(event.target.value)} className="bg-black border border-[var(--glass-border)] rounded p-2">
                            <option value="1.20.1">1.20.1</option>
                            <option value="1.21.1">1.21.1</option>
                        </select>
                    </label>
                    {/* Start/Translate Button */}
                    {!isAllDone && hasPending && !isRunning && !isPaused && (
                        <Button
                            onClick={onTranslate}
                            variant="primary"
                            className="px-4 py-2"
                        >
                            <FileText size={18} />
                            Traducir Lote
                        </Button>
                    )}

                    {/* Pause Button - shown when running */}
                    {isRunning && onPause && (
                        <Button
                            onClick={onPause}
                            variant="ghost"
                            className="px-3 py-2 border border-yellow-500/50 hover:bg-yellow-500/20"
                        >
                            <Pause size={18} className="text-yellow-400" />
                            Pausar
                        </Button>
                    )}

                    {/* Resume Button - shown when paused */}
                    {isPaused && onResume && (
                        <Button
                            onClick={onResume}
                            variant="primary"
                            className="px-3 py-2"
                        >
                            <Play size={18} />
                            Reanudar
                        </Button>
                    )}

                    {/* Stop Button - shown when running or paused */}
                    {(isRunning || isPaused) && onStop && (
                        <Button
                            onClick={onStop}
                            variant="danger"
                            className="px-3 py-2"
                        >
                            <Square size={16} fill="currentColor" />
                            Detener
                        </Button>
                    )}

                    {/* Download Button */}
                    {downloadableCount > 0 && (
                        <Button
                            onClick={onDownloadAll}
                            variant="secondary"
                            className="px-4 py-2"
                        >
                            <Download size={18} />
                            {isAllDone ? 'Descargar Todo' : `Descargar (${downloadableCount})`}
                        </Button>
                    )}

                    {/* Reexport Cached Button */}
                    {onReexportCached && !isRunning && !isPaused && totalCount > 0 && (
                        <Button
                            onClick={onReexportCached}
                            variant="secondary"
                            className="px-3 py-1.5 text-xs"
                        >
                            Exportar desde caché
                        </Button>
                    )}

                    {/* Clear Button - only when idle or stopped */}
                    {!isRunning && !isPaused && onClear && (
                        <Button
                            onClick={onClear}
                            variant="ghost"
                            className="px-3 py-2 border border-red-500/30 hover:bg-red-500/20"
                        >
                            <Trash2 size={16} className="text-red-400" />
                        </Button>
                    )}
                </div>
            </div>

            {onExportProgress && <div className="px-4 py-2 text-xs border-b border-[var(--glass-border)] space-y-2">
                <p>El progreso de idiomas se guarda en este navegador. Vuelve a seleccionar los mismos mods e idioma para retomar.</p>
                <div className="flex gap-3 flex-wrap">
                    <button onClick={onExportProgress} className="underline">Guardar copia del progreso</button>
                    {!isRunning && !isPaused && <label>Recuperar copia del progreso<input aria-label="Recuperar copia del progreso" type="file" accept=".json" onChange={onImportProgress} className="block max-w-48" /></label>}
                </div>
                <label className="flex gap-2 items-center"><input type="checkbox" checked={reuseExisting} disabled={isRunning || isPaused} onChange={e => onReuseExisting?.(e.target.checked)} />Conservar traducciones válidas incluidas en los mods</label>
                <p>Activa esta opción si confías en el idioma incluido. Las cadenas que alteran variables se vuelven a traducir; el resto se conserva. El progreso del mismo JAR se recupera automáticamente.</p>
            </div>}
            {/* Progress Bar */}
            {totalCount > 0 && (
                <div className="px-4 py-3 bg-black/30 border-b border-[var(--glass-border)]">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs text-cyan-400 font-mono">
                            Progreso: {completedCount}/{totalCount}
                        </span>
                        <span className="text-xs text-gray-400 font-mono">
                            {totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0}%
                        </span>
                    </div>
                    <div className="h-2 bg-black/60 rounded-full overflow-hidden">
                        <div
                            className="h-full bg-gradient-to-r from-cyan-500 via-purple-500 to-pink-500 transition-all duration-500"
                            style={{ width: `${totalCount > 0 ? (completedCount / totalCount) * 100 : 0}%` }}
                        />
                    </div>
                </div>
            )}

            {/* List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar bg-black/20">
                {batchFiles.map((file, index) => (
                    <div
                        key={index}
                        className={`
                            flex items-center justify-between p-3 rounded-lg border transition-all
                            ${file.status === 'translating' ? 'bg-[var(--color-primary-glow)] border-[var(--color-primary)] shadow-[0_0_10px_var(--color-primary-glow)]' :
                                file.status === 'done' ? 'bg-green-500/10 border-green-500/30' :
                                    file.status === 'warning' ? 'bg-yellow-500/10 border-yellow-500/30' :
                                        file.status === 'error' ? 'bg-red-500/10 border-red-500/30' :
                                            'bg-white/5 border-white/5 hover:bg-white/10'}
                        `}
                    >
                        <div className="flex items-center gap-3 overflow-hidden">
                            <div className={`
                                w-8 h-8 rounded-full flex items-center justify-center shrink-0
                                ${file.status === 'translating' ? 'text-white animate-pulse' :
                                    file.status === 'done' ? 'text-green-400' :
                                        file.status === 'warning' ? 'text-yellow-400' :
                                            file.status === 'error' ? 'text-red-400' :
                                                'text-[var(--color-text-muted)]'}
                            `}>
                                {file.status === 'translating' ? <Loader2 size={18} className="animate-spin" /> :
                                    file.status === 'done' ? <CheckCircle size={18} /> :
                                        file.status === 'warning' ? <AlertTriangle size={18} /> :
                                            file.status === 'error' ? <AlertCircle size={18} /> :
                                                <FileText size={18} />}
                            </div>
                            <div className="min-w-0">
                                <p className={`text-sm font-medium truncate ${file.status === 'translating' ? 'text-white' : 'text-[var(--color-text-main)]'}`}>{file.name}</p>
                                <p className="text-xs text-[var(--color-text-muted)] truncate font-mono">
                                    {file.status === 'pending' && 'Pendiente'}
                                    {file.status === 'translating' && (file.summary || 'Traduciendo...')}
                                    {file.status === 'done' && (file.summary || 'Completado')}
                                    {file.status === 'warning' && (file.summary || 'Sin traducción')}
                                    {file.status === 'error' && 'Error'}
                                </p>
                            </div>
                        </div>

                        {file.status === 'done' && (
                            <span className="text-xs text-green-400 font-mono px-2 py-1 bg-green-500/10 rounded border border-green-500/20">
                                OK
                            </span>
                        )}
                        {file.status === 'warning' && (
                            <span className="text-xs text-yellow-400 font-mono px-2 py-1 bg-yellow-500/10 rounded border border-yellow-500/20">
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
