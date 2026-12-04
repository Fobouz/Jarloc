import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildDiagnosticReport, sanitizeDiagnosticMessage } from '../core/diagnostics/session';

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
        <details className={`diagnostic-console ${className}`} onToggle={event => {
            const nextOpen = event.currentTarget.open;
            setOpen(nextOpen);
            onOpenChange?.(nextOpen);
        }}>
            <summary className="diagnostic-panel cursor-pointer list-none px-3 py-2 text-sm" aria-label="Diagnóstico">
                Diagnóstico <span aria-label={`${errors} errores, ${warnings} advertencias`}>(E {errors} · A {warnings})</span>
            </summary>
            {open && <div className="diagnostic-context">{context.provider || 'Sin proveedor'} · {context.model || 'Sin modelo'} · {context.language || 'Sin idioma'} · {context.status || 'idle'} · {typeof context.tokens === 'number' ? `${context.tokens} tokens locales reportados` : 'Consumo no disponible'}</div>}
            <div className="diagnostic-toolbar flex flex-wrap items-center gap-2 p-2">
                <label>Filtrar
                    <select aria-label="Filtrar diagnósticos" value={filter} onChange={event => setFilter(event.target.value)}>
                        <option value="all">Todos</option><option value="error">Error</option>
                        <option value="warning">Advertencia</option><option value="debug">Debug</option>
                    </select>
                </label>
                <label>Buscar
                    <input aria-label="Buscar diagnósticos" value={query} onChange={event => setQuery(event.target.value)} />
                </label>
                <label><input type="checkbox" checked={follow} onChange={event => setFollow(event.target.checked)} /> Seguir actividad</label>
                <button type="button" onClick={exportReport}>Exportar JSON</button>
                {onClear && <button type="button" onClick={onClear}>Limpiar</button>}
            </div>
            {open && <div ref={listRef} className="diagnostic-entries max-h-72 overflow-auto" aria-live="polite">
                {logs.length === 0 && <p>Sin eventos de diagnóstico.</p>}
                {logs.length > 0 && visibleRows.size === 0 && <p>No hay eventos que coincidan con estos filtros.</p>}
                {logs.map((log, index) => {
                    const message = sanitizeDiagnosticMessage(log.msg);
                    const visible = visibleRows.has(index);
                    return <div key={log.id ?? `${log.at}-${index}`} hidden={!visible}>
                        <time dateTime={log.at}>{log.time}</time> <strong>{log.type}</strong> {message}
                    </div>;
                })}
            </div>}
        </details>
    );
};

export default LogConsole;
