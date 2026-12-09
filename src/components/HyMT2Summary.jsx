import { FlaskConical } from 'lucide-react';

export default function HyMT2Summary({ reports }) {
    const entries = Object.entries(reports);
    if (!entries.length) return null;
    const reused = entries.reduce((sum, [, report]) => sum + (report.reused || 0), 0);
    const recovered = entries.reduce((sum, [, report]) => sum + (report.recovered || 0), 0);
    const retries = entries.reduce((sum, [, report]) => sum + (report.retries || 0), 0);
    const totals = entries.reduce(
        (sum, [, report]) => ({
            units: sum.units + report.units,
            changed: sum.changed + report.changed,
            fallback: sum.fallback + report.fallback,
            tokens: sum.tokens + report.promptTokens + report.completionTokens,
            seconds: sum.seconds + report.elapsedMs / 1000
        }),
        { units: 0, changed: 0, fallback: 0, tokens: 0, seconds: 0 }
    );

    return (
        <section
            aria-label="Resultado de Hy-MT2"
            className="rounded-xl border border-amber-400/35 bg-gradient-to-r from-amber-500/[0.08] via-[#101628]/90 to-[#0d1222]/90 px-3.5 py-2.5 text-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
        >
            <p role="status" className="flex items-center gap-2 text-amber-100 font-medium tabular-nums">
                <FlaskConical size={14} strokeWidth={1.9} className="text-amber-300 shrink-0" aria-hidden="true" />
                <span>
                    Hy-MT2: {totals.changed}/{totals.units} cadenas cambiadas · {totals.fallback} originales conservados por fallo técnico · {totals.seconds.toFixed(1)} s · {totals.tokens} tokens locales reportados.
                </span>
            </p>
            <p className="text-[11.5px] text-slate-300 mt-1 tabular-nums">
                {reused} textos recuperados del progreso guardado · {recovered} de {retries} reintentos recuperados. Volvé a traducir para intentar solamente los pendientes.
            </p>
            {entries.some(([, report]) => !report.usageComplete) && (
                <p className="text-[11.5px] text-amber-300 mt-1">
                    El servidor no informó todo el consumo de estas respuestas.
                </p>
            )}
            {totals.fallback > 0 && (
                <details className="mt-2">
                    <summary className="cursor-pointer text-amber-200 font-medium">Ver incidencias técnicas</summary>
                    <ul className="max-h-32 overflow-auto mt-1 pl-4 list-disc text-slate-300">
                        {entries.flatMap(([file, report]) =>
                            report.incidents.map((incident, index) => (
                                <li key={`${file}:${index}`}>
                                    {file} — {incident.key}: {incident.codes.join(', ')}. Se conserva el original.
                                </li>
                            ))
                        )}
                    </ul>
                </details>
            )}
            <p className="mt-1 text-[11px] text-slate-400">
                La validación técnica no garantiza el significado. No se exige revisión manual para exportar.
            </p>
        </section>
    );
}
