import { useRef, useState } from 'react';
import JSZip from 'jszip';
import { FolderOpen, Download, ShieldCheck, CheckCircle2, Package } from 'lucide-react';
import Button from './ui/Button';
import { CLIENT, FABRIC_CLIENTS, NEOFORGE_CLIENT, QUEST_VERSIONS, inspectPrismInstance, installPrismTranslation, installPrismResourcePack, validatePrismMapping } from '../core/prism/install.js';

export default function PrismPreparation({ getMapping, getResources, lang = 'es_es', disabled, log }) {
    const resources = Boolean(getResources);
    const dialogRef = useRef(null);
    const pickerRun = useRef(0);
    const [choosing, setChoosing] = useState(false);
    const [plan, setPlan] = useState(null);
    const [mapping, setMapping] = useState(null);
    const [closed, setClosed] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [result, setResult] = useState(null);
    const [manualVersion, setManualVersion] = useState('1.20.1');
    const [manualLoader, setManualLoader] = useState('forge');
    const folderAccess = typeof window.showDirectoryPicker === 'function';

    const clientBytes = async (client = CLIENT) => {
        const response = await fetch(client.url);
        if (!response.ok) throw new Error('No se pudo cargar el mod JarLoc incluido.');
        return new Uint8Array(await response.arrayBuffer());
    };
    const cancelPicker = () => { pickerRun.current++; setChoosing(false); };
    const open = () => {
        cancelPicker();
        setPlan(null); setError(''); setResult(null); setClosed(false);
        try {
            if (!resources) {
                const next = getMapping();
                validatePrismMapping(next);
                setMapping(next);
            }
            dialogRef.current.showModal();
        } catch (failure) {
            log(failure.message, 'error');
        }
    };
    const choose = async () => {
        const run = ++pickerRun.current;
        setError(''); setChoosing(true); setPlan(null); setClosed(false);
        try {
            const root = await window.showDirectoryPicker({ id: 'jarloc-prism-instance', mode: 'readwrite' });
            if (run !== pickerRun.current) return;
            const next = await inspectPrismInstance(root, { quests: !resources, resources, lang });
            if (run === pickerRun.current) setPlan(next);
        } catch (failure) {
            if (run === pickerRun.current && failure.name !== 'AbortError') setError(failure.message);
        } finally {
            if (run === pickerRun.current) setChoosing(false);
        }
    };
    const install = async () => {
        setBusy(true); setError('');
        try {
            const installed = resources
                ? await installPrismResourcePack(plan, await getResources(plan.minecraft), { gameClosed: closed })
                : await installPrismTranslation(plan, mapping, await clientBytes(plan.clientBuild), { gameClosed: closed });
            setResult(installed);
            log(`Traducción instalada en ${installed.instance}. Copia de seguridad: ${installed.backupPath}.`, 'success');
        } catch (failure) {
            setError(failure.message);
        } finally {
            setBusy(false);
        }
    };
    const manual = async () => {
        cancelPicker();
        setBusy(true); setError('');
        try {
            if (resources) {
                const data = await getResources(manualVersion);
                const url = URL.createObjectURL(new Blob([data], { type: 'application/zip' }));
                const anchor = document.createElement('a'); anchor.href = url; anchor.download = `jarloc-recursos-${lang}.zip`; anchor.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                log('Paquete descargado. Guardá una copia del anterior, copialo a resourcepacks y activalo en Minecraft.', 'info');
                return;
            }
            const version = manualLoader === 'neoforge' ? '1.21.1' : manualLoader === 'fabric' ? manualVersion : '1.20.1';
            const client = manualLoader === 'neoforge' ? NEOFORGE_CLIENT : manualLoader === 'fabric' ? FABRIC_CLIENTS[version] : CLIENT;
            const versions = client.quests || QUEST_VERSIONS;
            const loaderDescription = manualLoader === 'neoforge' ? `NeoForge ${client.loaders.join(' o ')}` : manualLoader === 'fabric' ? `Fabric Loader ${client.minimumLoader} o posterior` : 'Forge 47';
            const data = await clientBytes(client);
            const { sha256 } = await import('../core/prism/install.js');
            if (await sha256(data) !== client.sha256) throw new Error('El mod incluido no coincide con la versión comprobada.');
            const zip = new JSZip();
            zip.file(`mods/${client.name}`, data);
            zip.file('config/jarloc/jarloc-mapping.json', validatePrismMapping(mapping));
            zip.file('LEEME.txt', `Instalación manual para Minecraft ${version}, ${loaderDescription} y FTB Quests ${versions.join(' o ')}.\nRequiere FTB Library, FTB Teams y Architectury.\nCerrá Minecraft. Desde Prism abrí la carpeta de la instancia y luego minecraft (o .minecraft).\nAntes de copiar, guardá una copia de config/jarloc/jarloc-mapping.json y del mod JarLoc anterior.\nCopiá las carpetas mods y config de este ZIP dentro de minecraft. Dejá un solo mod JarLoc.\nIniciá la instancia y elegí Español (España).\nEsta descarga no comprobó tu instancia ni creó una copia de seguridad.\n`);
            const url = URL.createObjectURL(await zip.generateAsync({ type: 'blob' }));
            const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'jarloc-para-prism.zip'; anchor.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            log('Archivos para instalación manual descargados. Seguí LEEME.txt para comprobar la versión y guardar los archivos anteriores.', 'info');
        } catch (failure) {
            setError(failure.message);
        } finally {
            setBusy(false);
        }
    };

    return (
        <>
            <Button variant="secondary" disabled={disabled} onClick={open} className="!py-1.5 !px-3 text-xs">
                <Package size={14} strokeWidth={1.75} className="text-cyan-300" aria-hidden="true" />
                Preparar traducción para Prism
            </Button>
            <dialog
                ref={dialogRef}
                aria-labelledby="prism-preparation-title"
                className="prism-dialog"
                onCancel={event => { if (busy) event.preventDefault(); else cancelPicker(); }}
            >
                <div className="dialog-hero-header">
                    <img
                        src={resources ? '/assets/icon-json.png' : '/assets/icon-quests.png'}
                        alt=""
                        aria-hidden="true"
                        width={40}
                        height={40}
                        draggable={false}
                        className="object-contain shrink-0"
                    />
                    <div>
                        <span className="inspector-eyebrow">PRISM LAUNCHER · INSTALACIÓN SEGURA</span>
                        <h2 id="prism-preparation-title">Preparar traducción para Prism</h2>
                    </div>
                </div>
                <p>
                    {resources
                        ? 'Textos de mods y libros · Paquete de recursos para Minecraft 1.20.1 o 1.21.1.'
                        : 'Misiones experimentales con Forge 1.20.1, Fabric 1.20.1 y 1.21.1, o NeoForge 1.21.1. Se comprueba el cargador y la versión de FTB Quests antes de instalar.'}
                </p>
                {!result && (
                    <>
                        <p>En Prism, seleccioná la instancia y pulsá «Carpeta». Elegí esa carpeta aquí: debe contener mmc-pack.json.</p>
                        {folderAccess && (
                            <Button disabled={busy || choosing} onClick={choose}>
                                <FolderOpen size={15} strokeWidth={1.9} aria-hidden="true" />
                                {choosing ? 'Comprobando…' : 'Elegir carpeta de la instancia'}
                            </Button>
                        )}
                        <section aria-label="Instalación manual">
                            <p>
                                {folderAccess
                                    ? 'Si el selector no se abre o preferís copiar los archivos, podés descargarlos para instalarlos manualmente.'
                                    : 'Este navegador no permite instalar directamente en una carpeta. Podés abrir JarLoc en Chrome o Edge, o descargar los archivos para instalarlos manualmente.'}
                            </p>
                            {resources && (
                                <>
                                    <label className="block text-xs text-[var(--color-text-secondary)]">
                                        Versión de Minecraft
                                        <select
                                            aria-label="Minecraft del paquete de recursos"
                                            value={manualVersion}
                                            onChange={event => setManualVersion(event.target.value)}
                                            disabled={busy}
                                        >
                                            <option>1.20.1</option>
                                            <option>1.21.1</option>
                                        </select>
                                    </label>
                                    <p>La descarga manual no comprueba la instancia ni crea una copia. Copiá el ZIP a resourcepacks y activalo en Minecraft.</p>
                                </>
                            )}
                            {!resources && (
                                <>
                                    <label className="block text-xs text-[var(--color-text-secondary)]">
                                        Cargador de mods
                                        <select
                                            aria-label="Cargador de la instalación manual"
                                            value={manualLoader}
                                            onChange={event => setManualLoader(event.target.value)}
                                            disabled={busy}
                                        >
                                            <option value="forge">Forge 47 · Minecraft 1.20.1</option>
                                            <option value="fabric">Fabric</option>
                                            <option value="neoforge">NeoForge 21.1.200 · Minecraft 1.21.1</option>
                                        </select>
                                    </label>
                                    {manualLoader === 'fabric' && (
                                        <label className="block text-xs text-[var(--color-text-secondary)]">
                                            Versión de Minecraft
                                            <select
                                                aria-label="Minecraft de las misiones Fabric"
                                                value={manualVersion}
                                                onChange={event => setManualVersion(event.target.value)}
                                                disabled={busy}
                                            >
                                                <option>1.20.1</option>
                                                <option>1.21.1</option>
                                            </select>
                                        </label>
                                    )}
                                </>
                            )}
                            <Button variant="secondary" disabled={busy} onClick={manual}>
                                <Download size={14} strokeWidth={1.9} aria-hidden="true" />
                                Descargar instalación manual
                            </Button>
                        </section>
                        {plan && (
                            <section aria-label="Instancia comprobada">
                                <strong className="text-emerald-300 inline-flex items-center gap-1.5">
                                    <ShieldCheck size={15} strokeWidth={2} aria-hidden="true" />
                                    {plan.name}
                                </strong>
                                <p>
                                    Minecraft {plan.minecraft}
                                    {!resources && ` · ${plan.neoforge ? 'NeoForge ' + plan.neoforge : plan.fabric ? 'Fabric ' + plan.fabric : 'Forge ' + plan.forge} · FTB Quests comprobado.`}
                                </p>
                                <p>
                                    {resources
                                        ? `Se instalará resourcepacks/${plan.resourceName}.`
                                        : `Se instalarán mods/${plan.clientName} y config/jarloc/jarloc-mapping.json.`}{' '}
                                    Los archivos anteriores se guardarán en {plan.game.name}/jarloc-backups. Las partidas se conservan.
                                </p>
                                {resources && plan.previousResource && (
                                    <p>El paquete de JarLoc anterior se reemplazará. Para instalar varios mods juntos, traducilos en un lote y prepará ese lote.</p>
                                )}
                                <label className="flex gap-2 items-center cursor-pointer text-sm">
                                    <input
                                        type="checkbox"
                                        checked={closed}
                                        disabled={busy}
                                        onChange={event => setClosed(event.target.checked)}
                                    />
                                    Minecraft está cerrado
                                </label>
                                <Button disabled={busy || !closed} onClick={install}>
                                    <ShieldCheck size={15} strokeWidth={1.9} aria-hidden="true" />
                                    {busy ? 'Instalando…' : 'Guardar copia e instalar'}
                                </Button>
                            </section>
                        )}
                    </>
                )}
                {error && <p role="alert" className="text-rose-300">{error}</p>}
                {result && (
                    <section role="status">
                        <strong className="text-emerald-300 inline-flex items-center gap-1.5">
                            <CheckCircle2 size={15} strokeWidth={2} aria-hidden="true" />
                            Traducción instalada en {result.instance}.
                        </strong>
                        <p>Copia de seguridad: {result.backupPath}</p>
                        <p>
                            {resources
                                ? `Iniciá la instancia. En Opciones → Paquetes de recursos, activá ${plan.resourceName} y elegí el idioma de la traducción.`
                                : 'Iniciá la instancia desde Prism y elegí Español (España) en Minecraft.'}
                        </p>
                    </section>
                )}
                <div className="mt-4 flex justify-end">
                    <Button variant="ghost" disabled={busy} onClick={() => { cancelPicker(); dialogRef.current.close(); }}>
                        Cerrar
                    </Button>
                </div>
            </dialog>
        </>
    );
}
