import React from 'react';
import { Clock, Zap, CheckCircle, XCircle, SkipForward, FileText, Loader2 } from 'lucide-react';

/**
 * TranslationProgress - Professional progress bar with detailed statistics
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

    // Format time as MM:SS
    const formatTime = (seconds) => {
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    };

    if (!isTranslating && processed === 0 && (!timing || timing.status === 'idle')) return null;

    return (
        <div className="translation-progress glass-panel p-4 space-y-4">
            {/* Header */}
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <h3 className="text-lg font-bold text-gradient flex items-center gap-2">
                        {isTranslating ? (
                            <Loader2 size={20} className="animate-spin text-[var(--color-primary)]" />
                        ) : (
                            timing?.status === 'cancelled' ? <XCircle size={20} /> : <CheckCircle size={20} className="text-green-400" />
                        )}
                        {statusLabel}
                    </h3>

                    {isTranslating && onEmergencyDownload && (
                        <button
                            onClick={onEmergencyDownload}
                            title="Descargar ZIP Parcial (Guardar Progreso)"
                            className="bg-black/40 hover:bg-[var(--color-primary)]/20 text-[var(--color-text-muted)] hover:text-white border border-[var(--glass-border)] rounded px-3 py-1 text-xs font-bold transition-colors flex items-center gap-1"
                        >
                            💾 Guardar Progreso
                        </button>
                    )}
                </div>

                <span className="text-2xl font-mono font-bold text-[var(--color-primary)]">
                    {progress.toFixed(0)}%
                </span>
            </div>

            {/* Progress Bar */}
            <div className="relative h-4 bg-black/30 rounded-full overflow-hidden border border-[var(--glass-border)]">
                {/* Animated stripe pattern */}
                <div
                    className="absolute inset-0 opacity-20"
                    style={{
                        backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 10px, rgba(255,255,255,0.1) 10px, rgba(255,255,255,0.1) 20px)',
                        backgroundSize: '28.28px 28.28px',
                        animation: isTranslating ? 'progress-stripe 1s linear infinite' : 'none'
                    }}
                />
                {/* Progress fill */}
                <div
                    className="h-full transition-all duration-500 ease-out relative"
                    style={{
                        width: `${progress}%`,
                        background: 'linear-gradient(90deg, var(--color-primary), var(--color-secondary))',
                        boxShadow: '0 0 20px var(--color-primary-glow)'
                    }}
                >
                    {/* Glow effect at end */}
                    <div className="absolute right-0 top-0 bottom-0 w-4 bg-gradient-to-r from-transparent to-white/30" />
                </div>
            </div>

            {/* Current File */}
            {isTranslating && currentFile && (
                <div className="flex items-center gap-2 text-sm bg-black/20 p-2 rounded-lg border border-[var(--glass-border)]">
                    <FileText size={16} className="text-[var(--color-secondary)] shrink-0" />
                    <span className="text-[var(--color-text-muted)]">Archivo actual:</span>
                    <span className="text-[var(--color-text-main)] font-mono truncate">
                        {currentFile.split('/').pop()}
                    </span>
                </div>
            )}

            {/* Stats Grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {/* Translated */}
                <div className="flex items-center gap-2 bg-green-500/10 p-2 rounded-lg border border-green-500/20">
                    <CheckCircle size={18} className="text-green-400 shrink-0" />
                    <div>
                        <p className="text-xs text-[var(--color-text-muted)]">Traducidos</p>
                        <p className="text-lg font-bold text-green-400">{translated}</p>
                    </div>
                </div>

                {/* Skipped */}
                <div className="flex items-center gap-2 bg-yellow-500/10 p-2 rounded-lg border border-yellow-500/20">
                    <SkipForward size={18} className="text-yellow-400 shrink-0" />
                    <div>
                        <p className="text-xs text-[var(--color-text-muted)]">Saltados</p>
                        <p className="text-lg font-bold text-yellow-400">{skipped}</p>
                    </div>
                </div>

                {/* Errors */}
                <div className="flex items-center gap-2 bg-red-500/10 p-2 rounded-lg border border-red-500/20">
                    <XCircle size={18} className="text-red-400 shrink-0" />
                    <div>
                        <p className="text-xs text-[var(--color-text-muted)]">Errores</p>
                        <p className="text-lg font-bold text-red-400">{errors}</p>
                    </div>
                </div>

                {/* Speed */}
                <div className="flex items-center gap-2 bg-[var(--color-primary)]/10 p-2 rounded-lg border border-[var(--color-primary)]/20">
                    <Zap size={18} className="text-[var(--color-primary)] shrink-0" />
                    <div>
                        <p className="text-xs text-[var(--color-text-muted)]">Velocidad</p>
                        <p className="text-lg font-bold text-[var(--color-primary)]">{speed}/min</p>
                    </div>
                </div>
            </div>

            {/* Time Info */}
            <div className="flex items-center justify-between text-sm border-t border-[var(--glass-border)] pt-3">
                <div className="flex items-center gap-2 text-[var(--color-text-muted)]">
                    <Clock size={16} />
                    <span>Tiempo: <span className="font-mono text-[var(--color-text-main)]">{formatTime(elapsed)}</span></span>
                </div>
                {isTranslating && eta > 0 && (
                    <div className="text-[var(--color-text-muted)]">
                        Restante: <span className="font-mono text-[var(--color-secondary)]">~{formatTime(eta)}</span>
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
