import React, { useRef } from 'react';
import { FolderSearch, Download } from 'lucide-react';

const names = {
    language: 'Textos de interfaz',
    patchouli: 'Libros Patchouli',
    ftb: 'Misiones FTB Quests',
    guideme: 'Guías GuideME',
    scripts: 'Textos de scripts'
};

export default function ContentAnalysis({ report, status, onAnalyze }) {
    const folder = useRef(null);
    const download = () => {
        const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'jarloc-analisis-contenido.json';
        link.click();
        URL.revokeObjectURL(url);
    };

    return (
        <section className="content-analysis section-strip glass-panel" aria-label="Análisis de contenido">
            <div className="section-strip-head">
                <div className="section-strip-lead">
                    <img
                        src="/assets/icon-folder-scan.png"
                        alt=""
                        aria-hidden="true"
                        width={28}
                        height={28}
                        draggable={false}
                        className="section-strip-icon"
                    />
                    <div className="section-strip-text">
                        <strong>Contenido del modpack</strong>
                        <p role="status" className="section-strip-subtitle">
                            {status === 'running'
                                ? 'Revisando archivos y mods…'
                                : status === 'error'
                                    ? 'No se pudo completar el análisis. Volvé a seleccionar la carpeta.'
                                    : report
                                        ? `${report.summary.supported} recursos traducibles · ${report.summary.unsupported} avisos sin soporte · ${report.summary.review} referencias o archivos para revisar`
                                        : 'Al importar archivos verás qué textos reconoce JarLoc. También podés revisar una carpeta sin traducirla.'}
                        </p>
                    </div>
                </div>
                <input
                    ref={folder}
                    aria-label="Carpeta para analizar contenido"
                    type="file"
                    webkitdirectory=""
                    directory=""
                    className="sr-only"
                    onChange={event => { onAnalyze(event.target.files); event.target.value = ''; }}
                />
                <button
                    type="button"
                    onClick={() => folder.current?.click()}
                    title="Revisa qué archivos y mods reconoce JarLoc sin cargarlos ni modificarlos"
                >
                    <FolderSearch size={13} strokeWidth={1.75} className="text-cyan-300" aria-hidden="true" />
                    Inspeccionar carpeta (solo lectura)
                </button>
            </div>
            {report && (
                <details className="content-analysis-details">
                    <summary>Ver alcance y resultados</summary>
                    <div className="content-analysis-results">
                        <p>Se revisaron solo los archivos seleccionados. Detectar textos no comprueba que el juego los utilice ni garantiza todos los objetivos, recompensas o guardados. Este análisis no modifica archivos.</p>
                        <p>Para traducir interfaz y libros, importá los JAR de sus mods. La importación de una carpeta de misiones o de un MRPACK extrae las misiones; este informe también puede detectar otros recursos sin incorporarlos al editor.</p>
                        <p>{report.archives} archivos comprimidos inspeccionados · {report.disabledMods.length} mods desactivados.</p>
                        {report.disabledMods.length > 0 && (
                            <details>
                                <summary>Ver mods desactivados</summary>
                                <ul>{report.disabledMods.map(path => <li key={path}>{path}</li>)}</ul>
                            </details>
                        )}
                        {report.indexedDownloads > 0 && (
                            <p className="content-analysis-warning">
                                El MRPACK referencia {report.indexedDownloads} descargas de mods. No se descargan ni se inspeccionan desde ese índice. Analizá la carpeta instalada para ampliar el diagnóstico.
                            </p>
                        )}
                        {['supported', 'unsupported', 'technical'].map(category => (
                            <div key={category}>
                                <h3>
                                    {category === 'supported'
                                        ? 'Recursos con soporte de traducción'
                                        : category === 'technical'
                                            ? 'Datos del juego que se conservan'
                                            : 'Contenido sin soporte automático'}
                                </h3>
                                {Object.entries(names)
                                    .filter(([system]) => report.content.some(row => row.system === system && row.status === category))
                                    .map(([system, name]) => {
                                        const rows = report.content.filter(row => row.system === system && row.status === category);
                                        return (
                                            <details key={system}>
                                                <summary>{name}: {rows.length}</summary>
                                                <p>{rows[0].message}</p>
                                                <ul>{rows.map((row, index) => <li key={index}>{row.path}</li>)}</ul>
                                            </details>
                                        );
                                    })}
                                {!report.content.some(row => row.status === category) && <p>No se detectaron recursos en esta categoría.</p>}
                            </div>
                        ))}
                        <h3>Referencias de misiones y archivos para revisar</h3>
                        <p>Un identificador de mod no confirma que un objeto exista. Las referencias sin verificar son indicios; requieren comprobar el registro de objetos dentro del juego. JarLoc no agrega objetos ni activa mods.</p>
                        {!report.references.length && !report.issues.length && (
                            <p>No se detectaron avisos con estas comprobaciones. Esto no valida todo el contenido del pack.</p>
                        )}
                        <ul>
                            {report.references.map((row, index) => (
                                <li key={index}>
                                    <strong>{row.item}</strong> — {row.message}
                                    <small>{row.path} · {row.occurrences} apariciones</small>
                                </li>
                            ))}
                            {report.issues.map((row, index) => (
                                <li key={`issue-${index}`}>
                                    {row.message}
                                    <small>{row.path}</small>
                                </li>
                            ))}
                        </ul>
                        <button type="button" onClick={download} className="mt-3">
                            <Download size={13} strokeWidth={1.75} className="text-cyan-300" aria-hidden="true" />
                            Descargar informe de contenido
                        </button>
                    </div>
                </details>
            )}
        </section>
    );
}
