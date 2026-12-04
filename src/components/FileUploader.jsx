import React, { useRef } from 'react';
import { Upload, FileArchive, CheckCircle, FolderOpen } from 'lucide-react';

const FileUploader = ({ files, onFileChange, onFolderChange, title = "Arrastra tus Mods (.jar) aquí", subtitle = "Soporta múltiples archivos .jar y .zip" }) => {
    const isMultiple = files && files.length > 1;
    const folderInputRef = useRef(null);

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
        <div className="flex flex-col items-center gap-3 w-full max-w-md">
            {/* Dropzone principal (sin cambios) */}
            <div className="relative group h-40 w-full">
                {/* Glow effect */}
                <div className="absolute inset-0 bg-gradient-to-r from-[var(--color-primary)] to-[var(--color-secondary)] rounded-xl blur-md opacity-0 group-hover:opacity-20 transition-opacity duration-500"></div>

                <input
                    type="file"
                    accept=".jar,.zip,.mrpack,.json"
                    multiple
                    onChange={onFileChange}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-20"
                />

                <div className={`
                    relative h-full p-4 rounded-xl border-2 border-dashed transition-all duration-300 flex flex-col items-center justify-center gap-2 glass-panel
                    ${files && files.length > 0
                        ? 'border-green-500/50 bg-green-500/10 shadow-[0_0_15px_rgba(34,197,94,0.1)]'
                        : 'border-[var(--glass-border)] hover:border-[var(--color-primary)] hover:bg-black/40'
                    }
                `}>
                    {files && files.length > 0 ? (
                        <>
                            <div className="w-10 h-10 rounded-full bg-green-500/20 flex items-center justify-center border border-green-500/50 shadow-[0_0_10px_rgba(34,197,94,0.3)]">
                                <CheckCircle className="text-green-400" size={20} />
                            </div>
                            <div className="text-center">
                                <h3 className="text-sm font-bold text-green-400 drop-shadow-[0_0_5px_rgba(74,222,128,0.5)] truncate max-w-[200px]">
                                    {isMultiple ? `${files.length} archivos seleccionados` : files[0].name}
                                </h3>
                                <p className="text-xs text-[var(--color-text-muted)] font-mono">
                                    {isMultiple ? 'Listo para procesar en lote' : 'Archivo listo para analizar'}
                                </p>
                            </div>
                        </>
                    ) : (
                        <>
                            <div className="w-10 h-10 rounded-full bg-black/50 flex items-center justify-center group-hover:scale-110 transition-transform border border-[var(--glass-border)] group-hover:border-[var(--color-primary)] group-hover:shadow-[0_0_10px_var(--color-primary-glow)]">
                                <Upload className="text-[var(--color-text-muted)] group-hover:text-[var(--color-primary)]" size={20} />
                            </div>
                            <div className="text-center">
                                <h3 className="text-sm font-bold text-[var(--color-text-main)] group-hover:text-[var(--color-primary)] transition-colors">{title}</h3>
                                <p className="text-xs text-[var(--color-text-muted)] group-hover:text-white">{subtitle}</p>
                            </div>
                        </>
                    )}
                </div>
            </div>

            {/* Botón de carpeta para modpacks */}
            {onFolderChange && (!files || files.length === 0) && (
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
                        onClick={handleFolderClick}
                        className="flex items-center gap-2 text-xs text-[var(--color-text-muted)] hover:text-[var(--color-secondary)] transition-all duration-300 group/folder"
                    >
                        <FolderOpen size={14} className="group-hover/folder:scale-110 transition-transform" />
                        <span>¿Modpack instalado? Selecciona su carpeta</span>
                    </button>
                </>
            )}
        </div>
    );
};

export default FileUploader;
