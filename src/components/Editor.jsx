import React, { useMemo } from 'react';
import {
    FileJson, FileCode, FileText, BookOpen, BookMarked, ScrollText,
    ArrowRight, Download, Layers, Square, Pause, Play, Package, Sparkles
} from 'lucide-react';
import Button from './ui/Button';

function renderHeadingIcon(path) {
    const lower = (path || '').toLowerCase();
    if (lower.includes('patchouli_books/')) return <BookOpen size={16} strokeWidth={1.85} className="text-fuchsia-300" aria-hidden="true" />;
    if (lower.includes('/guides/') || lower.endsWith('.md')) return <BookMarked size={16} strokeWidth={1.85} className="text-cyan-300" aria-hidden="true" />;
    if (lower.includes('ftbquests/') || lower.endsWith('.snbt') || lower.endsWith('.json5')) return <ScrollText size={16} strokeWidth={1.85} className="text-amber-300" aria-hidden="true" />;
    if (lower.endsWith('.class')) return <FileCode size={16} strokeWidth={1.85} className="text-orange-300" aria-hidden="true" />;
    if (lower.endsWith('.lang')) return <FileText size={16} strokeWidth={1.85} className="text-emerald-300" aria-hidden="true" />;
    return <FileJson size={16} strokeWidth={1.85} className="text-sky-300" aria-hidden="true" />;
}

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
    const originalPreview = useMemo(() => {
        try {
            return JSON.stringify(JSON.parse(fileContent), null, 2);
        } catch {
            return fileContent;
        }
    }, [fileContent]);

    const statusState = fileStatuses[currentPath] === 'translated'
        ? 'ready'
        : isTranslating
            ? 'working'
            : 'idle';

    return (
        <div className="editor-shell">
            <div className="editor-heading">
                <span className="w-8 h-8 rounded-lg bg-[#090d1b] border border-[var(--glass-border)] flex items-center justify-center shrink-0">
                    {renderHeadingIcon(currentPath)}
                </span>
                <div>
                    <strong>{currentPath?.split('/').pop() || 'Elegí un archivo'}</strong>
                    <span>{currentPath || 'Los textos originales se conservan durante el proceso.'}</span>
                </div>
                <span className="editor-status" data-state={statusState}>
                    {fileStatuses[currentPath] === 'translated' ? 'Resultado listo' : isTranslating ? 'En proceso' : 'Vista de texto'}
                </span>
            </div>

            {/* Main Editor Area */}
            <div className="editor-columns">
                {/* Original Content */}
                <div className="flex flex-col relative rounded-xl border overflow-hidden min-w-0">
                    <div className="border-b border-[var(--glass-border)] bg-black/30 flex justify-between items-center flex-shrink-0">
                        <span className="text-[11px] font-semibold text-slate-300 font-mono tracking-widest uppercase">
                            Original
                        </span>
                    </div>
                    <textarea
                        aria-label="Texto original"
                        readOnly
                        value={originalPreview}
                        className="flex-1 bg-transparent resize-none outline-none custom-scrollbar"
                        placeholder="Selecciona un archivo para ver su contenido..."
                    />
                </div>

                {/* Controls Row */}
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
                                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" aria-hidden="true" />
                            ) : (
                                <ArrowRight size={17} strokeWidth={2.2} aria-hidden="true" />
                            )}
                            <span>Traducir archivo</span>
                        </Button>

                        {/* Batch Translate All Internal Files */}
                        {filesInJar.length > 1 && (
                            <Button
                                onClick={onTranslateAll}
                                disabled={isTranslating || !canTranslate}
                                variant="secondary"
                                className="rounded-[9px] w-10 h-9 !p-0 flex items-center justify-center"
                                title="Traducir TODOS los archivos"
                            >
                                <Layers size={16} strokeWidth={1.9} aria-hidden="true" />
                            </Button>
                        )}

                        {/* Pause/Resume Button - Only when translating */}
                        {isTranslating && (
                            <Button
                                onClick={translationStatus === 'paused' ? onResume : onPause}
                                variant="ghost"
                                className="rounded-full w-9 h-9 !p-0 flex items-center justify-center border border-amber-400/45 hover:bg-amber-500/15"
                                title={translationStatus === 'paused' ? 'Reanudar' : 'Pausar'}
                            >
                                {translationStatus === 'paused' ? (
                                    <Play size={15} fill="currentColor" className="text-amber-300" aria-hidden="true" />
                                ) : (
                                    <Pause size={15} className="text-amber-300" aria-hidden="true" />
                                )}
                            </Button>
                        )}

                        {/* Stop Button */}
                        <Button
                            onClick={onStop}
                            disabled={!isTranslating}
                            variant="danger"
                            className={`rounded-full w-9 h-9 !p-0 flex items-center justify-center transition-opacity ${
                                isTranslating ? 'opacity-100' : 'opacity-25 pointer-events-none'
                            }`}
                            title="Cancelar todo"
                        >
                            <Square size={14} fill="currentColor" aria-hidden="true" />
                        </Button>
                    </div>
                </div>

                {/* Translated Content */}
                <div className="flex flex-col rounded-xl border border-cyan-400/25 overflow-hidden min-w-0">
                    <div className="border-b border-cyan-400/20 bg-cyan-500/[0.08] flex justify-between items-center flex-shrink-0">
                        <span className="text-[11px] font-semibold text-cyan-300 font-mono tracking-widest uppercase inline-flex items-center gap-1.5">
                            <Sparkles size={12} strokeWidth={2} aria-hidden="true" />
                            Traducción IA
                        </span>
                        {translation && (
                            <Button
                                onClick={onDownload}
                                variant="secondary"
                                className="!px-2.5 !py-0.5 text-[11px] h-auto min-h-0"
                            >
                                <Download size={11} strokeWidth={2} aria-hidden="true" />
                                Descargar
                            </Button>
                        )}
                    </div>

                    {/* Mini Chunk Progress Bar */}
                    {chunkProgress.total > 1 && (
                        <div className="px-3 py-2 bg-black/40 border-b border-cyan-400/15">
                            <div className="flex items-center justify-between mb-1 tabular-nums">
                                <span className="text-[11px] text-cyan-300 font-mono inline-flex items-center gap-1.5">
                                    <Package size={12} strokeWidth={1.9} aria-hidden="true" />
                                    Parte {chunkProgress.current}/{chunkProgress.total}
                                </span>
                                <span className="text-[11px] text-slate-400 font-mono">
                                    {Math.round((chunkProgress.current / chunkProgress.total) * 100)}%
                                </span>
                            </div>
                            <div className="h-1.5 bg-black/60 rounded-full overflow-hidden">
                                <div
                                    className="h-full bg-gradient-to-r from-purple-500 via-indigo-400 to-cyan-400 transition-all duration-300"
                                    style={{ width: `${(chunkProgress.current / chunkProgress.total) * 100}%` }}
                                />
                            </div>
                        </div>
                    )}

                    <textarea
                        aria-label="Traducción generada"
                        readOnly
                        value={translation}
                        className="flex-1 bg-transparent text-white resize-none outline-none custom-scrollbar"
                        placeholder="La traducción aparecerá aquí..."
                    />
                </div>
            </div>
        </div>
    );
};

export default Editor;
