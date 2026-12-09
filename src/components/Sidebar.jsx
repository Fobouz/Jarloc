import React, { useState } from 'react';
import {
    FileText, FileCode, FileJson, Settings, ChevronDown, ChevronRight,
    CheckCircle2, XCircle, SkipForward, Loader2, Clock, Search,
    BookOpen, BookMarked, ScrollText, Folder, X, Package
} from 'lucide-react';

/**
 * Sidebar - Obsidian Glass file tree with resource-specific iconography
 */
const Sidebar = ({
    jarName,
    filesInJar,
    fileStatuses,
    currentPath,
    onSelectFile
}) => {
    const [collapsed, setCollapsed] = useState({});
    const [query, setQuery] = useState('');
    const visibleFiles = filesInJar.filter(path => path.toLowerCase().includes(query.trim().toLowerCase()));

    // Group files by directory
    const groupedFiles = visibleFiles.reduce((acc, path) => {
        const parts = path.split('/');
        const dir = parts.slice(0, -1).join('/') || 'root';
        if (!acc[dir]) acc[dir] = [];
        acc[dir].push(path);
        return acc;
    }, Object.create(null));

    // Calculate stats
    const stats = {
        total: filesInJar.length,
        translated: Object.values(fileStatuses).filter(s => s === 'translated').length,
        skipped: Object.values(fileStatuses).filter(s => s === 'skipped').length,
        errors: Object.values(fileStatuses).filter(s => s === 'error').length,
        pending: Object.values(fileStatuses).filter(s => s === 'pending' || s === 'class').length
    };

    // Get resource-aware file icon based on path and extension
    const getFileIcon = (path) => {
        const lower = (path || '').toLowerCase();
        if (lower.includes('patchouli_books/')) return <BookOpen size={14} strokeWidth={1.8} className="text-fuchsia-400 shrink-0" aria-hidden="true" />;
        if (lower.includes('/guides/') || lower.endsWith('.md')) return <BookMarked size={14} strokeWidth={1.8} className="text-cyan-400 shrink-0" aria-hidden="true" />;
        if (lower.includes('ftbquests/') || lower.endsWith('.snbt') || lower.endsWith('.json5')) return <ScrollText size={14} strokeWidth={1.8} className="text-amber-300 shrink-0" aria-hidden="true" />;
        if (lower.endsWith('.class')) return <FileCode size={14} strokeWidth={1.8} className="text-orange-400 shrink-0" aria-hidden="true" />;
        if (lower.endsWith('.json')) return <FileJson size={14} strokeWidth={1.8} className="text-sky-400 shrink-0" aria-hidden="true" />;
        if (lower.endsWith('.lang')) return <FileText size={14} strokeWidth={1.8} className="text-emerald-400 shrink-0" aria-hidden="true" />;
        if (lower.endsWith('.toml') || lower.endsWith('.yaml') || lower.endsWith('.yml'))
            return <Settings size={14} strokeWidth={1.8} className="text-purple-400 shrink-0" aria-hidden="true" />;
        return <FileText size={14} strokeWidth={1.8} className="text-[var(--color-text-muted)] shrink-0" aria-hidden="true" />;
    };

    // Get status icon
    const getStatusIcon = (status) => {
        switch (status) {
            case 'translated': return <CheckCircle2 size={13} strokeWidth={2} className="text-emerald-400 shrink-0" aria-hidden="true" />;
            case 'skipped': return <SkipForward size={13} strokeWidth={2} className="text-amber-400 shrink-0" aria-hidden="true" />;
            case 'error': return <XCircle size={13} strokeWidth={2} className="text-rose-400 shrink-0" aria-hidden="true" />;
            case 'translating': return <Loader2 size={13} strokeWidth={2} className="text-purple-400 animate-spin shrink-0" aria-hidden="true" />;
            case 'class': return <Clock size={13} strokeWidth={2} className="text-orange-400 shrink-0" aria-hidden="true" />;
            default: return null;
        }
    };

    const toggleDir = (dir) => {
        setCollapsed(prev => ({ ...prev, [dir]: !prev[dir] }));
    };

    return (
        <div className="glass-panel h-full flex flex-col overflow-hidden">
            {/* Search bar */}
            <div className="file-search">
                <div className="file-search-box">
                    <Search size={13} strokeWidth={1.9} className="file-search-icon" aria-hidden="true" />
                    <input
                        aria-label="Buscar archivos"
                        placeholder="Buscar archivos…"
                        value={query}
                        onChange={event => setQuery(event.target.value)}
                    />
                </div>
                {query && (
                    <button type="button" aria-label="Limpiar búsqueda de archivos" onClick={() => setQuery('')}>
                        <X size={13} strokeWidth={2} aria-hidden="true" />
                    </button>
                )}
            </div>

            {/* Archive Header & Stats */}
            <div className="p-3 border-b border-[var(--glass-border)] bg-black/20">
                <div className="flex items-center gap-2 mb-2.5">
                    <Package size={16} strokeWidth={1.75} className="text-purple-300 shrink-0" aria-hidden="true" />
                    <h3 className="text-xs font-semibold text-[var(--color-text-main)] truncate">
                        {jarName || 'Sin archivo'}
                    </h3>
                </div>

                {/* Quick Stats */}
                <div className="grid grid-cols-2 gap-1.5 text-[11px] tabular-nums">
                    <div className="flex items-center justify-between px-2 py-1 rounded-md bg-emerald-500/10 border border-emerald-500/20">
                        <span className="text-emerald-200/80">Listos</span>
                        <span className="font-semibold text-emerald-300">{stats.translated}</span>
                    </div>
                    <div className="flex items-center justify-between px-2 py-1 rounded-md bg-amber-500/10 border border-amber-500/20">
                        <span className="text-amber-200/80">Omitidos</span>
                        <span className="font-semibold text-amber-300">{stats.skipped}</span>
                    </div>
                    <div className="flex items-center justify-between px-2 py-1 rounded-md bg-rose-500/10 border border-rose-500/20">
                        <span className="text-rose-200/80">Errores</span>
                        <span className="font-semibold text-rose-300">{stats.errors}</span>
                    </div>
                    <div className="flex items-center justify-between px-2 py-1 rounded-md bg-white/[0.04] border border-white/[0.08]">
                        <span className="text-[var(--color-text-muted)]">Pendientes</span>
                        <span className="font-semibold text-[var(--color-text-secondary)]">{stats.pending}</span>
                    </div>
                </div>
            </div>

            {/* File Tree */}
            <div className="flex-1 overflow-y-auto p-2 custom-scrollbar">
                {Object.keys(groupedFiles).length === 0 ? (
                    <div className="text-center text-[var(--color-text-muted)] py-8 text-xs">
                        Carga un archivo .jar para ver su contenido
                    </div>
                ) : (
                    Object.entries(groupedFiles).map(([dir, files]) => (
                        <div key={dir} className="mb-1">
                            {/* Directory */}
                            {dir !== 'root' && (
                                <button
                                    type="button"
                                    onClick={() => toggleDir(dir)}
                                    className="w-full flex items-center gap-1.5 px-1.5 py-1 rounded-md hover:bg-white/[0.05] text-left text-[11.5px] text-[var(--color-text-muted)] cursor-pointer transition-colors"
                                >
                                    {collapsed[dir]
                                        ? <ChevronRight size={12} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                                        : <ChevronDown size={12} strokeWidth={2} className="shrink-0" aria-hidden="true" />}
                                    <Folder size={12} strokeWidth={1.8} className="text-slate-400 shrink-0" aria-hidden="true" />
                                    <span className="truncate">{dir.split('/').pop()}</span>
                                    <span className="ml-auto text-[10px] font-mono tabular-nums text-[var(--color-text-faint)]">({files.length})</span>
                                </button>
                            )}

                            {/* Files */}
                            {!collapsed[dir] && (
                                <div className={dir !== 'root' ? 'ml-3 border-l border-slate-700/50 pl-2 mt-0.5 space-y-0.5' : 'space-y-0.5'}>
                                    {files.map(path => {
                                        const fileName = path.split('/').pop();
                                        const status = fileStatuses[path];
                                        const isActive = currentPath === path;

                                        return (
                                            <button
                                                type="button"
                                                key={path}
                                                onClick={() => onSelectFile(path)}
                                                title={path}
                                                className={`
                                                    w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-xs
                                                    transition-all duration-150 cursor-pointer border
                                                    ${isActive
                                                        ? 'bg-gradient-to-r from-purple-500/20 to-cyan-500/10 border-purple-400/40 text-purple-100 shadow-[inset_2px_0_0_#a855f7]'
                                                        : 'border-transparent hover:bg-white/[0.05] text-[var(--color-text-secondary)] hover:text-white'}
                                                `}
                                            >
                                                {getFileIcon(path)}
                                                <span className="truncate flex-1">{fileName}</span>
                                                {getStatusIcon(status)}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    ))
                )}
            </div>

            {/* Footer */}
            <div className="px-3 py-2 border-t border-[var(--glass-border)] bg-black/25 text-[11px] text-center text-[var(--color-text-muted)] tabular-nums">
                {query ? `${visibleFiles.length} de ${stats.total}` : stats.total} archivos traducibles
            </div>
        </div>
    );
};

export default Sidebar;
