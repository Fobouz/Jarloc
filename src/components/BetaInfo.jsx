import { useRef, useState } from 'react';
import { ShieldCheck, Trash2 } from 'lucide-react';

export default function BetaInfo({ version, onClearKeys, asmEnabled = true }) {
    const dialog = useRef(null);
    const [notice, setNotice] = useState('');

    return (
        <>
            <footer className="beta-footer">
                <span className="inline-flex items-center gap-1.5">
                    <img
                        src="/assets/favicon.png"
                        alt=""
                        aria-hidden="true"
                        width={15}
                        height={15}
                        draggable={false}
                        className="object-contain shrink-0"
                    />
                    JarLoc {version} · Beta
                </span>
                <button type="button" onClick={() => dialog.current.showModal()}>
                    <ShieldCheck size={13} strokeWidth={1.75} className="text-cyan-300" aria-hidden="true" />
                    Privacidad, compatibilidad y ayuda
                </button>
            </footer>
            <dialog ref={dialog} className="prism-dialog beta-info" aria-label="Privacidad, compatibilidad y ayuda">
                <div className="dialog-hero-header">
                    <img
                        src="/assets/logo-cube.png"
                        alt=""
                        aria-hidden="true"
                        width={40}
                        height={40}
                        draggable={false}
                        className="object-contain shrink-0"
                    />
                    <div>
                        <span className="inspector-eyebrow">JARLOC {version} · PRIVACIDAD Y ALCANCE</span>
                        <h2>Antes de traducir</h2>
                    </div>
                </div>
                <p>JarLoc busca ahorrar trabajo con traducciones automáticas. Revisá el resultado y conservá una copia del modpack antes de instalarlo.</p>
                <h3>Qué se envía y qué queda aquí</h3>
                <p>JarLoc abre y prepara los archivos en tu navegador. Por defecto, al traducir envía los textos y las instrucciones necesarias únicamente al proveedor de IA que elegiste (pudiendo rotar entre modelos compatibles de ese mismo proveedor si uno falla o se satura). Solo enviará textos a más de un proveedor externo si activás explícitamente el cambio entre proveedores en Opciones avanzadas. Si elegís Local LLM, Hy-MT2 o activás el modo estrictamente local, ningún texto de traducción se envía a APIs externas. Si tus archivos contienen información privada y usás un proveedor externo, esa información se enviará bajo sus políticas y posibles cargos.</p>
                <p>La memoria de traducciones y el progreso para retomar trabajos se guardan en este navegador, por separado. En Opciones avanzadas podés desactivar la reutilización o vaciar la memoria; vaciarla conserva el progreso guardado. Para quitar todos los datos locales, usá la opción de borrar datos de este sitio de tu navegador: perderás las claves guardadas y los trabajos pendientes.</p>
                <p>Una clave nueva no se guarda salvo que marques Recordar y conectes. Las claves de versiones anteriores se señalan como ya guardadas. Quien controle este navegador puede leer una clave guardada; no es una caja fuerte. El token de Hy-MT2 solo permanece en la sesión. Borrar aquí una clave no la revoca en el proveedor ni cancela lo que ya se haya enviado.</p>
                <button
                    type="button"
                    onClick={() => setNotice(
                        onClearKeys()
                            ? 'Claves borradas de JarLoc en este navegador. No se revocaron en los proveedores.'
                            : 'Se quitaron las claves de esta sesión, pero no se pudo completar el borrado del navegador. Revisá los datos de este sitio.'
                    )}
                >
                    <Trash2 size={13} strokeWidth={1.75} className="text-rose-300" aria-hidden="true" />
                    Borrar todas las claves de JarLoc
                </button>
                {notice && <p role="status">{notice}</p>}
                <p>El alojamiento recibe las peticiones normales para abrir la web. Los proveedores locales requieren un servidor que vos ejecutes; JarLoc no lo instala ni lo aloja por vos.</p>
                {asmEnabled
                    ? <p>El motor experimental de Java carga recursos de CheerpJ desde Leaning Technologies.</p>
                    : <p>Esta beta no incluye el motor de Java ni modifica el código compilado de los mods. La traducción de recursos, libros compatibles y misiones no necesita ese motor.</p>}
                <h3>Qué está comprobado</h3>
                <p>Los textos de mods y los libros dependen de su formato. El análisis de contenido indica qué reconoce JarLoc. Las pruebas del cliente de misiones FTB cubren Forge 1.20.1, Fabric 1.20.1 y 1.21.1, y NeoForge 1.21.1, con dependencias concretas que comprueba el instalador. Esto no garantiza todos los mods, libros ni objetivos de un pack.</p>
                <p>El inspector y Hy-MT2 son experimentales.{asmEnabled && ' La búsqueda de textos dentro del código también es experimental.'} Los textos no traducidos pueden conservar su original. Si el proveedor responde 429, alcanzó un límite: esperá o elegí otro proveedor con cuota disponible. No se garantiza una API gratuita ni traducciones perfectas.</p>
                <h3>Cómo pedir ayuda</h3>
                <p>Indicá la versión de JarLoc, navegador, Minecraft, cargador y pasos para reproducir el problema. Desde Diagnóstico podés exportar un informe; revisalo antes de compartirlo. Nunca publiques claves API, datos personales ni un modpack completo sin permiso. Reportá errores o problemas en <a href="https://github.com/Fobouz/Jarloc/issues" target="_blank" rel="noopener noreferrer" className="text-cyan-300 underline underline-offset-2 hover:text-cyan-200">GitHub Issues</a>.</p>
                <p>JarLoc no está afiliado a Mojang ni Microsoft. Los mods, modelos y servicios de terceros mantienen sus propias licencias.</p>
                <div className="mt-4 flex justify-end">
                    <button type="button" onClick={() => dialog.current.close()}>Cerrar información</button>
                </div>
            </dialog>
        </>
    );
}
