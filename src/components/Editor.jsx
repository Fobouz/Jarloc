import React, { useMemo } from 'react';
import { FileJson, ArrowRight, Download, Layers, Square, Pause, Play } from 'lucide-react';
import Button from './ui/Button';

const Editor = ({
    filesInJar,
    currentPath,
    fileContent,
    translation,
    onTranslate,
    onTranslateAll,
    isTranslating,
    onDownload,
    translationStatus,
    onPause,
    onResume,
    onStop,
    fileStatuses = {},
    chunkProgress = { current: 0, total: 0 },
    canTranslate = true
}) => {
    const originalPreview = useMemo(() => { try { return JSON.stringify(JSON.parse(fileContent), null, 2); } catch { return fileContent; } }, [fileContent]);
    return (
        <div className="editor-shell">
            <div className="editor-heading"><FileJson size={18} /><div><strong>{currentPath?.split('/').pop() || 'Elegí un archivo'}</strong><span>{currentPath || 'Los textos originales se conservan durante el proceso.'}</span></div><span className="editor-status">{fileStatuses[currentPath] === 'translated' ? 'Resultado listo' : isTranslating ? 'En proceso' : 'Vista de texto'}</span></div>

            {/* Main Editor Area - Using GRID to guarantee fixed button column */}
            <div className="editor-columns">
                {/* Original Content */}
                <div className="flex flex-col relative bg-black/20 rounded-xl border border-[var(--glass-border)] overflow-hidden min-w-0">
                    <div className="p-2 border-b border-[var(--glass-border)] bg-black/20 flex justify-between items-center flex-shrink-0">
                        <span className="text-xs text-[var(--color-secondary)] font-mono tracking-widest">ORIGINAL</span>
                    </div>
                    <textarea
                        aria-label="Texto original"
                        readOnly
                        value={originalPreview}
                        className="flex-1 bg-transparent p-4 font-mono text-xs text-[var(--color-text-muted)] resize-none outline-none custom-scrollbar"
                        placeholder="Selecciona un archivo para ver su contenido..."
                    />
                </div>

                {/* Arrow Action / Controls - Fixed center column (guaranteed by grid) */}
                <div className="editor-controls">
                    <div className="flex flex-wrap items-center gap-2">
                        {/* Translate Button */}
                        <Button
                            onClick={onTranslate}
                            disabled={isTranslating || !fileContent || !canTranslate}
                            variant="primary"
                            className="editor-translate-button"
                            title="Traducir"
                        >
                            {isTranslating ? (
                                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            ) : (
                                <ArrowRight size={24} strokeWidth={2.5} />
                            )}
                            <span>Traducir archivo</span>
                        </Button>

                        {/* Batch Translate - Using Layers icon to differentiate from Play */}
                        {filesInJar.length > 1 && (
                            <Button
                                onClick={onTranslateAll}
                                disabled={isTranslating || !canTranslate}
                                variant="secondary"
                                className="rounded-xl w-11 h-11 !p-0 flex items-center justify-center hover:scale-110 transition-all shadow-md"
                                title="Traducir TODOS los archivos"
                            >
                                <Layers size={18} />
                            </Button>
                        )}

                        {/* Pause/Resume Button - Only when translating */}
                        {isTranslating && (
                            <Button
                                onClick={translationStatus === 'paused' ? onResume : onPause}
                                variant="ghost"
                                className="rounded-full w-10 h-10 !p-0 flex items-center justify-center hover:scale-110 transition-all shadow-md border border-yellow-500/50 hover:bg-yellow-500/20"
                                title={translationStatus === 'paused' ? 'Reanudar' : 'Pausar'}
                            >
                                {translationStatus === 'paused' ? (
                                    <Play size={16} fill="currentColor" className="text-yellow-400" />
                                ) : (
                                    <Pause size={16} className="text-yellow-400" />
                                )}
                            </Button>
                        )}

                        {/* Stop Button */}
                        <Button
                            onClick={onStop}
                            disabled={!isTranslating}
                            variant="danger"
                            className={`rounded-full w-10 h-10 !p-0 flex items-center justify-center transition-opacity ${isTranslating ? 'opacity-100' : 'opacity-20 pointer-events-none'}`}
                            title="Cancelar todo"
                        >
                            <Square size={16} fill="currentColor" />
                        </Button>
                    </div>
                </div>

                {/* Translated Content */}
                <div className="flex flex-col bg-[var(--glass-surface)] rounded-xl border border-[var(--color-secondary)]/30 shadow-[0_0_15px_var(--color-secondary-glow)] overflow-hidden min-w-0">
                    <div className="p-2 border-b border-[var(--color-secondary)]/30 bg-[var(--color-secondary)]/10 flex justify-between items-center flex-shrink-0">
                        <span className="text-xs text-[var(--color-secondary)] font-mono tracking-widest neon-text">TRADUCCIÓN IA</span>
                        {translation && (
                            <Button
                                onClick={onDownload}
                                variant="secondary"
                                className="px-2 py-0.5 text-[10px] h-auto min-h-0"
                            >
                                <Download size={10} className="mr-1" /> Descargar
                            </Button>
                        )}
                    </div>

                    {/* Mini Chunk Progress Bar */}
                    {chunkProgress.total > 1 && (
                        <div className="px-3 py-2 bg-black/40 border-b border-[var(--color-secondary)]/20">
                            <div className="flex items-center justify-between mb-1">
                                <span className="text-[10px] text-cyan-400 font-mono">
                                    📦 Parte {chunkProgress.current}/{chunkProgress.total}
                                </span>
                                <span className="text-[10px] text-gray-400">
                                    {Math.round((chunkProgress.current / chunkProgress.total) * 100)}%
                                </span>
                            </div>
                            <div className="h-1.5 bg-black/60 rounded-full overflow-hidden">
                                <div
                                    className="h-full bg-gradient-to-r from-cyan-500 to-purple-500 transition-all duration-300"
                                    style={{ width: `${(chunkProgress.current / chunkProgress.total) * 100}%` }}
                                />
                            </div>
                        </div>
                    )}

                    <textarea
                        aria-label="Traducción generada"
                        readOnly
                        value={translation}
                        className="flex-1 bg-transparent p-4 font-mono text-xs text-white resize-none outline-none custom-scrollbar"
                        placeholder="La traducción aparecerá aquí..."
                    />
                </div>
            </div>
        </div>
    );
};

export default Editor;
