export default function HyMT2Summary({ reports }) {
    const entries = Object.entries(reports);
    if (!entries.length) return null;
    const reused = entries.reduce((sum, [, report]) => sum + (report.reused || 0), 0);
    const recovered = entries.reduce((sum, [, report]) => sum + (report.recovered || 0), 0);
    const retries = entries.reduce((sum, [, report]) => sum + (report.retries || 0), 0);
    const totals = entries.reduce((sum, [, report]) => ({ units: sum.units + report.units, changed: sum.changed + report.changed, fallback: sum.fallback + report.fallback, tokens: sum.tokens + report.promptTokens + report.completionTokens, seconds: sum.seconds + report.elapsedMs / 1000 }), { units: 0, changed: 0, fallback: 0, tokens: 0, seconds: 0 });
    return (
        <section aria-label="Resultado de Hy-MT2" className="mx-4 mt-2 rounded-lg border border-amber-500/40 bg-black/50 p-3 text-sm">
            <p role="status">Hy-MT2: {totals.changed}/{totals.units} cadenas cambiadas · {totals.fallback} originales conservados por fallo técnico · {totals.seconds.toFixed(1)} s · {totals.tokens} tokens locales reportados.</p>
            <p className="text-xs text-gray-300">{reused} textos recuperados del progreso guardado · {recovered} de {retries} reintentos recuperados. Volvé a traducir para intentar solamente los pendientes.</p>
            {entries.some(([, report]) => !report.usageComplete) && <p className="text-xs text-amber-300">El servidor no informó todo el consumo de estas respuestas.</p>}
            {totals.fallback > 0 && <details className="mt-2"><summary>Ver incidencias técnicas</summary><ul className="max-h-32 overflow-auto">{entries.flatMap(([file, report]) => report.incidents.map((incident, index) => <li key={`${file}:${index}`}>{file} — {incident.key}: {incident.codes.join(', ')}. Se conserva el original.</li>))}</ul></details>}
            <p className="mt-1 text-xs text-gray-400">La validación técnica no garantiza el significado. No se exige revisión manual para exportar.</p>
        </section>
    );
}
