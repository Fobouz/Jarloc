import React from 'react';
import { PackageCheck } from 'lucide-react';

export default function ExportOptions({ batchMode, standalone, modpack, modernQuests, json5Quests, fileName = '', mode, onChange }) {
    if (batchMode) {
        return (
            <section aria-label="Descarga del lote">
                <strong className="inline-flex items-center gap-1.5 text-[var(--color-text-main)]">
                    <PackageCheck size={14} strokeWidth={1.9} className="text-cyan-300" aria-hidden="true" />
                    Descarga del lote
                </strong>
                <p>Los idiomas y libros se combinan en un paquete de traducción para Minecraft. Si hay otros archivos, se incluyen por separado dentro del ZIP.</p>
            </section>
        );
    }
    if (standalone) {
        return (
            <section aria-label="Archivo de idioma">
                <strong className="inline-flex items-center gap-1.5 text-[var(--color-text-main)]">
                    <PackageCheck size={14} strokeWidth={1.9} className="text-cyan-300" aria-hidden="true" />
                    Archivo de idioma (.json)
                </strong>
                <p>Se descarga el archivo traducido. Su ubicación depende del mod.</p>
            </section>
        );
    }
    if (json5Quests) {
        return (
            <section aria-label="Misiones JSON5">
                <strong className="inline-flex items-center gap-1.5 text-[var(--color-text-main)]">
                    <PackageCheck size={14} strokeWidth={1.9} className="text-amber-300" aria-hidden="true" />
                    Idioma de misiones JSON5 (.zip)
                </strong>
                <p>Usa el idioma nativo de FTB Quests 26.1+. Con Minecraft cerrado, copiá la carpeta config del ZIP a la instancia y elegí el idioma correspondiente en el juego. En multijugador, estos archivos corresponden al servidor. Los objetivos y las recompensas se conservan en sus archivos originales.</p>
            </section>
        );
    }

    const label = modpack ? 'Archivos de misiones (.zip)' : fileName.endsWith('.jar') ? 'Mod traducido (.jar)' : fileName ? 'Paquete de traducción (.zip)' : 'Archivos de traducción';
    const description = modpack
        ? modernQuests ? 'Genera archivos de idioma para FTB Quests.' : 'Genera archivos de traducción para instalar con KubeJS.'
        : fileName.endsWith('.jar') ? 'Descarga una copia del mod con las traducciones incorporadas.'
            : fileName ? 'Colocá el ZIP en la carpeta resourcepacks y activalo en Minecraft.' : 'Elegí un archivo para ver qué tipo de descarga corresponde.';

    return (
        <fieldset className="export-options">
            <legend>
                <PackageCheck size={14} strokeWidth={1.9} className="text-cyan-300" aria-hidden="true" />
                Cómo descargar la traducción
            </legend>
            <div className="export-choices">
                <button type="button" aria-pressed={mode === 'legacy'} onClick={() => onChange('legacy')} className={mode === 'legacy' ? 'tab-active' : 'tab-inactive'}>
                    {label}
                </button>
                <button type="button" aria-pressed={mode === 'runtime'} onClick={() => onChange('runtime')} className={mode === 'runtime' ? 'tab-active' : 'tab-inactive'}>
                    Mod JarLoc (experimental)
                </button>
            </div>
            {mode === 'runtime' ? (
                <>
                    <p>Requiere instalar el mod JarLoc en Minecraft. Extraé jarloc-mapping.json del ZIP y copialo a la carpeta config/jarloc.</p>
                    <p className="export-notice">Las misiones requieren una versión compatible del mod JarLoc. El soporte sigue siendo experimental: probalo primero en una copia de tu partida.</p>
                </>
            ) : (
                <>
                    <p>{description}</p>
                    {modpack && <p className="export-notice">Misiones: compatibilidad pendiente de comprobar dentro del juego.</p>}
                </>
            )}
        </fieldset>
    );
}
