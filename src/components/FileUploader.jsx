import React, { useRef, useState } from 'react';
import { CheckCircle2, FolderOpen } from 'lucide-react';

const FileUploader = ({
    files,
    onFileChange,
    onFolderChange,
    title = 'Arrastra tus Mods (.jar) aquí',
    subtitle = 'Soporta múltiples archivos .jar y .zip'
}) => {
    const isMultiple = files && files.length > 1;
    const hasFiles = Boolean(files && files.length > 0);
    const folderInputRef = useRef(null);
    const [isDragging, setIsDragging] = useState(false);

    const handleFolderClick = (e) => {
        e.stopPropagation();
        folderInputRef.current?.click();
    };

    const handleFolderSelect = (e) => {
        if (onFolderChange && e.target.files.length > 0) {
            onFolderChange(e.target.files);
        }
    };

    return (
        <div className="flex flex-col items-center gap-3 w-full max-w-lg">
            {/* Dropzone */}
            <div
                className="relative group w-full min-h-[168px]"
                onDragEnter={() => setIsDragging(true)}
                onDragLeave={() => setIsDragging(false)}
                onDrop={() => setIsDragging(false)}
            >
                <div
                    aria-hidden="true"
                    className={`absolute -inset-[1px] rounded-2xl bg-gradient-to-r from-purple-500/40 via-indigo-500/30 to-cyan-400/40 blur-md transition-opacity duration-300 ${
                        isDragging ? 'opacity-50' : 'opacity-0 group-hover:opacity-28'
                    }`}
                />

                <input
                    type="file"
                    accept=".jar,.zip,.mrpack,.json"
                    multiple
                    onChange={onFileChange}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-20"
                />

                <div
                    className={`relative h-full min-h-[168px] px-6 py-4 rounded-2xl border border-dashed transition-all duration-200 flex flex-col items-center justify-center gap-2.5 ${
                        hasFiles
                            ? 'border-emerald-400/55 bg-emerald-950/25 shadow-[0_0_24px_rgba(52,211,153,0.12)]'
                            : isDragging
                                ? 'border-cyan-400/80 bg-[#121933]/90 shadow-[0_0_28px_rgba(34,211,238,0.18)] scale-[1.01]'
                                : 'border-slate-500/35 bg-[#090d1b]/82 hover:border-purple-400/65 hover:bg-[#0e1428]/90'
                    }`}
                >
                    {hasFiles ? (
                        <>
                            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 flex items-center justify-center border border-emerald-400/45 shadow-[0_0_16px_rgba(52,211,153,0.22)]">
                                <CheckCircle2 className="text-emerald-400" size={24} strokeWidth={1.75} aria-hidden="true" />
                            </div>
                            <div className="text-center">
                                <h3 className="text-sm font-semibold text-emerald-300 truncate max-w-[260px]">
                                    {isMultiple ? `${files.length} archivos seleccionados` : files[0].name}
                                </h3>
                                <p className="text-xs text-[var(--color-text-muted)] font-mono mt-0.5">
                                    {isMultiple ? 'Listo para procesar en lote' : 'Archivo listo para analizar'}
                                </p>
                            </div>
                        </>
                    ) : (
                        <>
                            <img
                                src="/assets/icon-json.png"
                                alt=""
                                aria-hidden="true"
                                width={60}
                                height={60}
                                draggable={false}
                                className="object-contain select-none transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:scale-105"
                            />
                            <div className="text-center space-y-1">
                                <h3 className="text-sm font-semibold text-[var(--color-text-main)] group-hover:text-cyan-200 transition-colors">
                                    {title}
                                </h3>
                                <p className="text-xs text-[var(--color-text-muted)] max-w-[380px] leading-relaxed">
                                    {subtitle}
                                </p>
                            </div>
                        </>
                    )}
                </div>
            </div>

            {/* Folder selector for installed modpacks */}
            {onFolderChange && !hasFiles && (
                <>
                    <input
                        ref={folderInputRef}
                        type="file"
                        aria-label="Carpeta de misiones para traducir"
                        webkitdirectory=""
                        directory=""
                        onChange={handleFolderSelect}
                        className="hidden"
                    />
                    <button
                        type="button"
                        onClick={handleFolderClick}
                        className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-medium text-[var(--color-text-secondary)] bg-white/[0.03] border border-[var(--glass-border)] hover:border-cyan-400/45 hover:text-cyan-200 hover:bg-cyan-500/10 transition-all duration-200 cursor-pointer group/folder"
                    >
                        <FolderOpen size={14} strokeWidth={1.75} className="text-cyan-400 group-hover/folder:scale-110 transition-transform" aria-hidden="true" />
                        ¿Modpack instalado? Seleccioná su carpeta para traducir
                    </button>
                </>
            )}
        </div>
    );
};

export default FileUploader;
