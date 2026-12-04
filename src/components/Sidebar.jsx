import React, { useState } from 'react';
import {
    FileText, FileCode, Settings, ChevronDown, ChevronRight,
    CheckCircle, XCircle, SkipForward, Loader2, Clock, Package
} from 'lucide-react';

/**
 * Sidebar - Professional file tree with status indicators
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

    // Get file icon based on extension
    const getFileIcon = (path) => {
        if (path.endsWith('.class')) return <FileCode size={14} className="text-orange-400" />;
        if (path.endsWith('.json')) return <FileText size={14} className="text-blue-400" />;
        if (path.endsWith('.lang')) return <FileText size={14} className="text-green-400" />;
        if (path.endsWith('.toml') || path.endsWith('.yaml') || path.endsWith('.yml'))
            return <Settings size={14} className="text-purple-400" />;
        return <FileText size={14} className="text-[var(--color-text-muted)]" />;
    };

    // Get status icon
    const getStatusIcon = (status) => {
        switch (status) {
            case 'translated': return <CheckCircle size={12} className="text-green-400" />;
            case 'skipped': return <SkipForward size={12} className="text-yellow-400" />;
            case 'error': return <XCircle size={12} className="text-red-400" />;
            case 'translating': return <Loader2 size={12} className="text-[var(--color-primary)] animate-spin" />;
            case 'class': return <Clock size={12} className="text-orange-400" />;
            default: return null;
        }
    };

    const toggleDir = (dir) => {
        setCollapsed(prev => ({ ...prev, [dir]: !prev[dir] }));
    };

    return (
        <div className="glass-panel h-full flex flex-col overflow-hidden">
            <div className="file-search"><input aria-label="Buscar archivos" placeholder="Buscar archivos…" value={query} onChange={event => setQuery(event.target.value)} />{query && <button aria-label="Limpiar búsqueda de archivos" onClick={() => setQuery('')}>×</button>}</div>
            {/* Header */}
            <div className="p-4 border-b border-[var(--glass-border)] bg-black/20">
                <div className="flex items-center gap-2 mb-3">
                    <Package size={20} className="text-[var(--color-primary)]" />
                    <h3 className="font-bold text-[var(--color-text-main)] truncate">
                        {jarName || 'Sin archivo'}
                    </h3>
                </div>

                {/* Quick Stats */}
                <div className="grid grid-cols-2 gap-1 text-xs">
                    <div className="text-center p-1 rounded bg-green-500/10">
                        <p className="font-bold text-green-400">{stats.translated}</p>
                        <p className="text-[var(--color-text-muted)]">Listos</p>
                    </div>
                    <div className="text-center p-1 rounded bg-yellow-500/10">
                        <p className="font-bold text-yellow-400">{stats.skipped}</p>
                        <p className="text-[var(--color-text-muted)]">Omitidos</p>
                    </div>
                    <div className="text-center p-1 rounded bg-red-500/10">
                        <p className="font-bold text-red-400">{stats.errors}</p>
                        <p className="text-[var(--color-text-muted)]">Errores</p>
                    </div>
                    <div className="text-center p-1 rounded bg-white/5">
                        <p className="font-bold text-[var(--color-text-muted)]">{stats.pending}</p>
                        <p className="text-[var(--color-text-muted)]">Pendientes</p>
                    </div>
                </div>
            </div>

            {/* File Tree */}
            <div className="flex-1 overflow-y-auto p-2 custom-scrollbar">
                {Object.keys(groupedFiles).length === 0 ? (
                    <div className="text-center text-[var(--color-text-muted)] py-8 text-sm">
                        Carga un archivo .jar para ver su contenido
                    </div>
                ) : (
                    Object.entries(groupedFiles).map(([dir, files]) => (
                        <div key={dir} className="mb-1">
                            {/* Directory */}
                            {dir !== 'root' && (
                                <button
                                    onClick={() => toggleDir(dir)}
                                    className="w-full flex items-center gap-1 p-1.5 rounded hover:bg-white/5 text-left text-xs text-[var(--color-text-muted)]"
                                >
                                    {collapsed[dir] ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                                    <span className="truncate">{dir.split('/').pop()}</span>
                                    <span className="ml-auto text-[var(--color-text-muted)]">({files.length})</span>
                                </button>
                            )}

                            {/* Files */}
                            {!collapsed[dir] && (
                                <div className={dir !== 'root' ? 'ml-3 border-l border-[var(--glass-border)] pl-2' : ''}>
                                    {files.map(path => {
                                        const fileName = path.split('/').pop();
                                        const status = fileStatuses[path];
                                        const isActive = currentPath === path;

                                        return (
                                            <button
                                                key={path}
                                                onClick={() => onSelectFile(path)}
                                                title={path}
                                                className={`
                                                    w-full flex items-center gap-2 p-1.5 rounded text-left text-xs
                                                    transition-all duration-200
                                                    ${isActive
                                                        ? 'bg-[var(--color-primary)]/20 border border-[var(--color-primary)]/40 text-[var(--color-primary)]'
                                                        : 'hover:bg-white/5 text-[var(--color-text-main)]'}
                                                    cursor-pointer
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
            <div className="p-3 border-t border-[var(--glass-border)] bg-black/20 text-xs text-center text-[var(--color-text-muted)]">
                {query ? `${visibleFiles.length} de ${stats.total}` : stats.total} archivos traducibles
            </div>
        </div>
    );
};

export default Sidebar;
