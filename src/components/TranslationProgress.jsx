import React from 'react';
import { Clock, Zap, CheckCircle2, XCircle, SkipForward, FileText, Loader2, Save } from 'lucide-react';

/**
 * TranslationProgress - Obsidian Glass progress panel with live metrics
 */
const TranslationProgress = ({
    isTranslating,
    currentFile,
    fileStatuses,
    totalFiles,
    timing,
    onEmergencyDownload
}) => {
    const elapsed = Math.floor((timing?.elapsedMs || 0) / 1000);

    // Calculate stats from fileStatuses
    const translated = Object.values(fileStatuses).filter(s => s === 'translated').length;
    const skipped = Object.values(fileStatuses).filter(s => s === 'skipped').length;
    const errors = Object.values(fileStatuses).filter(s => s === 'error').length;
    const processed = translated + skipped + errors;
    const progress = totalFiles > 0 ? (processed / totalFiles) * 100 : 0;

    const eta = timing?.etaSeconds;
    const speed = (timing?.speed || 0).toFixed(1);
    const statusLabel = timing?.status === 'cancelled' ? 'Cancelado' : timing?.status === 'paused' ? 'En pausa' : isTranslating ? 'Traduciendo...' : 'Finalizado';

    const formatTime = (seconds) => {
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    };

    if (!isTranslating && processed === 0 && (!timing || timing.status === 'idle')) return null;

    return (
        <div className="translation-progress glass-panel p-4 space-y-3.5">
            {/* Header */}
            <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3">
                    <h3 className="text-base font-bold text-gradient flex items-center gap-2">
                        {isTranslating ? (
                            <Loader2 size={18} strokeWidth={2} className="animate-spin text-purple-400" aria-hidden="true" />
                        ) : (
                            timing?.status === 'cancelled'
                                ? <XCircle size={18} strokeWidth={2} className="text-rose-400" aria-hidden="true" />
                                : <CheckCircle2 size={18} strokeWidth={2} className="text-emerald-400" aria-hidden="true" />
                        )}
                        {statusLabel}
                    </h3>

                    {isTranslating && onEmergencyDownload && (
                        <button
                            type="button"
                            onClick={onEmergencyDownload}
                            title="Descargar ZIP Parcial (Guardar Progreso)"
                            className="bg-white/[0.04] hover:bg-purple-500/15 text-slate-200 hover:text-white border border-[var(--glass-border-strong)] rounded-lg px-2.5 py-1 text-xs font-medium transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                        >
                            <Save size={13} strokeWidth={1.9} className="text-cyan-300" aria-hidden="true" />
                            Guardar Progreso
                        </button>
                    )}
                </div>

                <span className="text-xl font-mono font-bold tabular-nums text-gradient">
                    {progress.toFixed(0)}%
                </span>
            </div>

            {/* Progress Bar */}
            <div className="relative h-3 bg-[var(--surface-inset)] rounded-full overflow-hidden border border-[var(--glass-border)]">
                <div
                    className="absolute inset-0 opacity-20"
                    style={{
                        backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 10px, rgba(255,255,255,0.12) 10px, rgba(255,255,255,0.12) 20px)',
                        backgroundSize: '28.28px 28.28px',
                        animation: isTranslating ? 'progress-stripe 1s linear infinite' : 'none'
                    }}
                />
                <div
                    className="h-full transition-all duration-500 ease-out relative rounded-full"
                    style={{
                        width: `${progress}%`,
                        background: 'var(--gradient-brand)',
                        boxShadow: '0 0 18px rgba(168, 85, 247, 0.45)'
                    }}
                >
                    <div className="absolute right-0 top-0 bottom-0 w-4 bg-gradient-to-r from-transparent to-white/35" />
                </div>
            </div>

            {/* Current File */}
            {isTranslating && currentFile && (
                <div className="flex items-center gap-2 text-xs bg-[var(--surface-inset)] px-3 py-2 rounded-lg border border-[var(--glass-border)]">
                    <FileText size={14} strokeWidth={1.9} className="text-cyan-300 shrink-0" aria-hidden="true" />
                    <span className="text-[var(--color-text-muted)]">Archivo actual:</span>
                    <span className="text-[var(--color-text-main)] font-mono truncate">
                        {currentFile.split('/').pop()}
                    </span>
                </div>
            )}

            {/* Stats Grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 tabular-nums">
                <div className="flex items-center gap-2.5 bg-emerald-500/10 px-3 py-2 rounded-xl border border-emerald-500/20">
                    <CheckCircle2 size={16} strokeWidth={1.9} className="text-emerald-400 shrink-0" aria-hidden="true" />
                    <div>
                        <p className="text-[11px] text-[var(--color-text-muted)]">Traducidos</p>
                        <p className="text-base font-bold text-emerald-300">{translated}</p>
                    </div>
                </div>

                <div className="flex items-center gap-2.5 bg-amber-500/10 px-3 py-2 rounded-xl border border-amber-500/20">
                    <SkipForward size={16} strokeWidth={1.9} className="text-amber-400 shrink-0" aria-hidden="true" />
                    <div>
                        <p className="text-[11px] text-[var(--color-text-muted)]">Saltados</p>
                        <p className="text-base font-bold text-amber-300">{skipped}</p>
                    </div>
                </div>

                <div className="flex items-center gap-2.5 bg-rose-500/10 px-3 py-2 rounded-xl border border-rose-500/20">
                    <XCircle size={16} strokeWidth={1.9} className="text-rose-400 shrink-0" aria-hidden="true" />
                    <div>
                        <p className="text-[11px] text-[var(--color-text-muted)]">Errores</p>
                        <p className="text-base font-bold text-rose-300">{errors}</p>
                    </div>
                </div>

                <div className="flex items-center gap-2.5 bg-purple-500/10 px-3 py-2 rounded-xl border border-purple-500/25">
                    <Zap size={16} strokeWidth={1.9} className="text-purple-300 shrink-0" aria-hidden="true" />
                    <div>
                        <p className="text-[11px] text-[var(--color-text-muted)]">Velocidad</p>
                        <p className="text-base font-bold text-purple-200">{speed}/min</p>
                    </div>
                </div>
            </div>

            {/* Time Info */}
            <div className="flex items-center justify-between text-xs border-t border-[var(--glass-border)] pt-2.5 tabular-nums">
                <div className="flex items-center gap-1.5 text-[var(--color-text-muted)]">
                    <Clock size={14} strokeWidth={1.85} aria-hidden="true" />
                    <span>Tiempo: <span className="font-mono text-[var(--color-text-main)]">{formatTime(elapsed)}</span></span>
                </div>
                {isTranslating && eta > 0 && (
                    <div className="text-[var(--color-text-muted)]">
                        Restante: <span className="font-mono text-cyan-300">~{formatTime(eta)}</span>
                    </div>
                )}
                <div className="text-[var(--color-text-muted)]">
                    <span className="font-mono text-[var(--color-text-main)]">{processed}/{totalFiles}</span> archivos
                </div>
            </div>
        </div>
    );
};

export default TranslationProgress;
