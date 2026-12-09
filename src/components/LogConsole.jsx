import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Terminal, ChevronRight, ChevronDown, Download, Trash2 } from 'lucide-react';
import { buildDiagnosticReport, sanitizeDiagnosticMessage } from '../core/diagnostics/session';

const TYPE_STYLES = {
    error: 'text-rose-400',
    warning: 'text-amber-300',
    success: 'text-emerald-400',
    debug: 'text-slate-400',
    info: 'text-cyan-300'
};

const LogConsole = ({ logs = [], context = {}, onClear, onOpenChange, className = '' }) => {
    const listRef = useRef(null);
    const [filter, setFilter] = useState('all');
    const [query, setQuery] = useState('');
    const [follow, setFollow] = useState(true);
    const [open, setOpen] = useState(false);
    const errors = logs.filter(log => log.type === 'error').length;
    const warnings = logs.filter(log => log.type === 'warning').length;
    const visibleRows = useMemo(() => new Set(logs.map((log, index) => {
        const matchesFilter = filter === 'all' || log.type === filter || (filter === 'debug' && log.type === 'debug');
        const text = `${log.msg ?? ''} ${log.type ?? ''}`.toLowerCase();
        return matchesFilter && text.includes(query.toLowerCase()) ? index : null;
    }).filter(index => index !== null)), [logs, filter, query]);

    useEffect(() => {
        if (follow && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
    }, [logs, follow]);

    const exportReport = () => {
        const report = buildDiagnosticReport(logs, context);
        const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = 'diagnostico-v1.json';
        anchor.click();
        URL.revokeObjectURL(url);
    };

    return (
        <details
            className={`diagnostic-console ${className}`}
            onToggle={event => {
                const nextOpen = event.currentTarget.open;
                setOpen(nextOpen);
                onOpenChange?.(nextOpen);
            }}
        >
            <summary className="diagnostic-panel cursor-pointer list-none px-3 py-2 text-xs" aria-label="Diagnóstico">
                {open
                    ? <ChevronDown size={14} strokeWidth={2} className="text-cyan-300 shrink-0" aria-hidden="true" />
                    : <ChevronRight size={14} strokeWidth={2} className="text-slate-400 shrink-0" aria-hidden="true" />}
                <Terminal size={13} strokeWidth={1.9} className="text-purple-300 shrink-0" aria-hidden="true" />
                Diagnóstico
                <span aria-label={`${errors} errores, ${warnings} advertencias`} className="tabular-nums">
                    (E {errors} · A {warnings})
                </span>
            </summary>
            {open && (
                <div className="diagnostic-context">
                    {context.provider || 'Sin proveedor'} · {context.model || 'Sin modelo'} · {context.language || 'Sin idioma'} · {context.status || 'idle'} · {typeof context.tokens === 'number' ? `${context.tokens} tokens locales reportados` : 'Consumo no disponible'}
                </div>
            )}
            <div className="diagnostic-toolbar flex flex-wrap items-center gap-2 p-2">
                <label>
                    Filtrar
                    <select aria-label="Filtrar diagnósticos" value={filter} onChange={event => setFilter(event.target.value)}>
                        <option value="all">Todos</option>
                        <option value="error">Error</option>
                        <option value="warning">Advertencia</option>
                        <option value="debug">Debug</option>
                    </select>
                </label>
                <label>
                    Buscar
                    <input aria-label="Buscar diagnósticos" value={query} onChange={event => setQuery(event.target.value)} />
                </label>
                <label className="cursor-pointer">
                    <input type="checkbox" checked={follow} onChange={event => setFollow(event.target.checked)} className="accent-purple-500" />
                    Seguir actividad
                </label>
                <button type="button" onClick={exportReport}>
                    <Download size={12} strokeWidth={1.9} className="text-cyan-300" aria-hidden="true" />
                    Exportar JSON
                </button>
                {onClear && (
                    <button type="button" onClick={onClear}>
                        <Trash2 size={12} strokeWidth={1.9} className="text-rose-300" aria-hidden="true" />
                        Limpiar
                    </button>
                )}
            </div>
            {open && (
                <div ref={listRef} className="diagnostic-entries max-h-72 overflow-auto custom-scrollbar" aria-live="polite">
                    {logs.length === 0 && <p className="text-slate-400">Sin eventos de diagnóstico.</p>}
                    {logs.length > 0 && visibleRows.size === 0 && <p className="text-slate-400">No hay eventos que coincidan con estos filtros.</p>}
                    {logs.map((log, index) => {
                        const message = sanitizeDiagnosticMessage(log.msg);
                        const visible = visibleRows.has(index);
                        return (
                            <div key={log.id ?? `${log.at}-${index}`} hidden={!visible} className="py-0.5">
                                <time dateTime={log.at} className="text-slate-500">{log.time}</time>{' '}
                                <strong className={`uppercase text-[11px] ${TYPE_STYLES[log.type] || 'text-slate-300'}`}>{log.type}</strong>{' '}
                                <span className="text-slate-200">{message}</span>
                            </div>
                        );
                    })}
                </div>
            )}
        </details>
    );
};

export default LogConsole;
