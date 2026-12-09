import { useEffect, useRef, useState } from 'react';
import { Sparkles, Download, ScanSearch } from 'lucide-react';
import { parseInspectorReport, inspectorQuestSource, createInspectorDictionary } from '../core/diagnostics/inspectorReport.js';
import { localeFor } from '../core/locales.js';

export default function GameTextInspector({ targetLang, disabled, onTranslate, onStop }) {
    const dialog = useRef(null);
    const generation = useRef(0);
    const activeStop = useRef(null);
    const [report, setReport] = useState(null);
    const [translations, setTranslations] = useState(null);
    const [existing, setExisting] = useState(null);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [selected, setSelected] = useState([]);
    const [search, setSearch] = useState('');
    const selectionReport = report && { ...report, entries: report.entries.filter(entry => entry.kind === 'quest-text' && selected.includes(entry.source)) };
    const source = report ? inspectorQuestSource(report) : {};
    const selectedSource = selectionReport ? inspectorQuestSource(selectionReport) : {};
    const changeSelection = next => {
        generation.current++;
        setSelected(next); setTranslations(null); setMessage('');
    };
    useEffect(() => {
        generation.current++;
        activeStop.current?.();
        activeStop.current = null;
        setTranslations(null);
        setBusy(false);
        setMessage('');
    }, [targetLang]);
    const close = () => {
        generation.current++;
        activeStop.current?.();
        activeStop.current = null;
        setBusy(false);
        dialog.current?.close();
    };
    const load = async (file, type) => {
        if (!file) return;
        const mine = ++generation.current;
        setMessage('');
        setTranslations(null);
        if (type === 'report') { setReport(null); setExisting(null); setSelected([]); setSearch(''); } else setExisting(null);
        try {
            if (file.size > (type === 'report' ? 8 : 32) * 1024 * 1024) throw new Error('El archivo supera el tamaño admitido.');
            const text = await file.text();
            const value = type === 'report' ? parseInspectorReport(text) : JSON.parse(text);
            if (mine !== generation.current) return;
            if (type === 'report') { setReport(value); setSelected(Object.values(inspectorQuestSource(value))); }
            else {
                if (value === null) throw new Error('El diccionario actual debe ser un objeto JSON.');
                createInspectorDictionary(report, inspectorQuestSource(report), value); setExisting(value);
            }
        } catch (error) {
            if (mine === generation.current) setMessage(error.message);
        }
    };
    const translate = async () => {
        const mine = ++generation.current;
        activeStop.current = onStop;
        setBusy(true); setMessage('Traduciendo candidatos de misiones…'); setTranslations(null);
        try {
            const result = await onTranslate(selectedSource, report.locale);
            // Validate before enabling any download; unresolved keys are excluded.
            createInspectorDictionary(selectionReport, result, existing);
            if (mine === generation.current) {
                const source = selectedSource;
                const changed = Object.keys(source).filter(key => source[key] !== result[key]).length;
                setTranslations(result);
                setMessage(`Validación completada: ${changed}/${Object.keys(source).length} textos cambiados; ${Object.keys(source).length - changed} originales conservados. Podés descargar el diccionario.`);
            }
        } catch (error) {
            if (mine === generation.current) setMessage(error.message);
        } finally {
            if (mine === generation.current) { activeStop.current = null; setBusy(false); }
        }
    };
    const download = () => {
        try {
            const dictionary = createInspectorDictionary(selectionReport, translations, existing);
            const url = URL.createObjectURL(new Blob([JSON.stringify(dictionary, null, 2)], { type: 'application/json' }));
            const link = document.createElement('a'); link.href = url;
            link.download = existing ? 'jarloc-mapping.json' : 'jarloc-inspector-additions.json'; link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (error) {
            setMessage(error.message);
        }
    };
    const sameLocale = report && report.locale === localeFor(targetLang);
    const candidates = Object.values(source);
    const visible = candidates.filter(text => text.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
    const missingKeys = report?.entries.filter(entry => entry.kind === 'missing-key') ?? [];

    return (
        <>
            <button type="button" disabled={disabled} onClick={() => dialog.current.showModal()} className="w-full justify-start">
                <ScanSearch size={14} strokeWidth={1.75} className="text-cyan-300" aria-hidden="true" />
                Revisar informe del juego
            </button>
            <dialog ref={dialog} className="prism-dialog game-text-inspector" aria-label="Inspector de textos del juego" onCancel={close}>
                <div className="dialog-hero-header">
                    <img
                        src="/assets/icon-quests.png"
                        alt=""
                        aria-hidden="true"
                        width={40}
                        height={40}
                        draggable={false}
                        className="object-contain shrink-0"
                    />
                    <div>
                        <span className="inspector-eyebrow">REVISIÓN DE MISIONES · EXPERIMENTAL</span>
                        <h2>Elegí qué falta traducir</h2>
                    </div>
                </div>
                <p>Revisá los textos encontrados mientras jugabas y traducí solo los que necesites. Un texto detectado puede estar traducido o ser un nombre propio.</p>
                <details className="inspector-help">
                    <summary>Cómo obtener el informe</summary>
                    <p>En Minecraft: <code>/jarloc inspector iniciar</code>, recorré las misiones y usá <code>/jarloc inspector guardar</code>. Buscá el archivo en <code>config/jarloc/inspector/</code>.</p>
                    <p>Compatible con Forge 1.20.1, Fabric 1.20.1 / 1.21.1 y NeoForge 1.21.1. La captura empieza desactivada, no lee el chat ni envía datos. No detecta automáticamente el idioma ni todos los libros.</p>
                </details>
                <h3>1. Cargá el informe del juego</h3>
                <label>
                    Informe del inspector
                    <input
                        type="file"
                        accept=".json"
                        disabled={busy}
                        onChange={event => { void load(event.target.files[0], 'report'); event.target.value = ''; }}
                    />
                </label>
                {report && (
                    <>
                        <p>{Object.keys(source).length} textos de misiones · {report.entries.filter(entry => entry.kind === 'missing-key').length} claves ausentes · idioma {report.locale}</p>
                        <p className="inspector-context">Minecraft {report.minecraft} · {report.loader}</p>
                        {report.truncated && (
                            <p role="note" className="inspector-notice">
                                Informe parcial: la captura llegó a un límite y omitió algunas entradas. Los textos registrados se pueden revisar. Otra sesión puede encontrar más.
                            </p>
                        )}
                        <h3>2. Elegí los textos de misiones</h3>
                        <p>Desmarcá lo que ya esté en tu idioma o quieras conservar, como nombres de mods. JarLoc no decide esto automáticamente.</p>
                        {candidates.length ? (
                            <>
                                <label>
                                    Buscar en los textos
                                    <input
                                        type="search"
                                        value={search}
                                        onChange={event => setSearch(event.target.value)}
                                        placeholder="Una palabra de la misión…"
                                    />
                                </label>
                                <div className="inspector-selection-toolbar">
                                    <strong aria-live="polite">{selected.length} de {candidates.length} seleccionados</strong>
                                    <div>
                                        <button type="button" disabled={busy} onClick={() => changeSelection(candidates)}>Seleccionar todos</button>
                                        <button type="button" disabled={busy} onClick={() => changeSelection([])}>Desmarcar todos</button>
                                    </div>
                                </div>
                                <p className="inspector-context">Mostrando {visible.length} de {candidates.length}. La búsqueda no cambia la selección.</p>
                                <ul className="inspector-candidates" aria-label="Textos de misiones para traducir">
                                    {visible.map(text => (
                                        <li key={text}>
                                            <label>
                                                <input
                                                    type="checkbox"
                                                    checked={selected.includes(text)}
                                                    disabled={busy}
                                                    onChange={event => changeSelection(event.target.checked ? [...selected, text] : selected.filter(value => value !== text))}
                                                />
                                                <span>{text}</span>
                                            </label>
                                        </li>
                                    ))}
                                </ul>
                                {!visible.length && <p>No hay textos que coincidan con la búsqueda.</p>}
                            </>
                        ) : (
                            <p>No se registraron textos de misiones para traducir. Activá la captura y abrí las misiones dentro del juego.</p>
                        )}
                        {!!missingKeys.length && (
                            <details className="inspector-help">
                                <summary>Datos técnicos: {missingKeys.length} claves sin texto original</summary>
                                <p>Son identificadores que consultaron los mods. Algunos son opcionales y no indican un error visible. Necesitan el archivo de idioma original del mod; no se envían a traducir.</p>
                                <ul>{missingKeys.map((entry, index) => <li key={index}><code>{entry.key}</code> · {entry.hits} consultas</li>)}</ul>
                            </details>
                        )}
                        <h3>3. Traducí y guardá el resultado</h3>
                        <label>
                            Diccionario JarLoc actual (opcional)
                            <input
                                type="file"
                                accept=".json"
                                disabled={busy}
                                onChange={event => { void load(event.target.files[0], 'dictionary'); event.target.value = ''; }}
                            />
                        </label>
                        <p>
                            {existing
                                ? 'Se conservarán las traducciones actuales. Los conflictos se bloquean.'
                                : 'Sin el diccionario actual se descargan solo adiciones. No reemplaces con ellas un diccionario que ya contenga traducciones.'}
                        </p>
                        {!sameLocale && <p role="note">Seleccioná {report.locale} como idioma de destino antes de traducir este informe.</p>}
                        <button
                            className="inspector-primary"
                            type="button"
                            disabled={disabled || busy || !sameLocale || !Object.keys(selectedSource).length}
                            onClick={translate}
                        ><Sparkles size={14} strokeWidth={1.9} aria-hidden="true" />Traducir textos de misiones</button>
                        {busy && (
                            <button
                                type="button"
                                onClick={() => {
                                    generation.current++;
                                    activeStop.current?.();
                                    activeStop.current = null;
                                    setBusy(false);
                                    setTranslations(null);
                                    setMessage('Traducción cancelada. Podés cambiar la selección e intentar de nuevo.');
                                }}
                            >
                                Cancelar traducción del informe
                            </button>
                        )}
                        {translations && (
                            <button type="button" onClick={download}>
                                <Download size={14} strokeWidth={1.9} className="text-cyan-300" aria-hidden="true" />
                                {existing ? 'Descargar diccionario combinado' : 'Descargar adiciones de misiones'}
                            </button>
                        )}
                        <p>Para instalar: cerrá Minecraft, respaldá el diccionario actual y colocá el combinado en config/jarloc/jarloc-mapping.json. Reiniciá el juego.</p>
                    </>
                )}
                {message && <p role="status">{message}</p>}
                <div className="mt-4 flex justify-end">
                    <button type="button" onClick={close}>Cerrar inspector</button>
                </div>
            </dialog>
        </>
    );
}
