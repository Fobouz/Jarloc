
import manifest from './asmArtifacts.json' with { type: 'json' };

export const ASM_ARTIFACTS = manifest.artifacts;
export async function loadVerifiedASM(fetcher = fetch, cryptoApi = crypto) {
    return Promise.all(ASM_ARTIFACTS.map(async artifact => {
        const response = await fetcher(artifact.url);
        if (!response.ok) throw new Error(`Fallo descarga ASM ${artifact.file}: ${response.status}`);
        const data = new Uint8Array(await response.arrayBuffer());
        const digest = new Uint8Array(await cryptoApi.subtle.digest('SHA-256', data));
        const hash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
        if (hash !== artifact.sha256 || data.length !== artifact.size) throw new Error(`Integridad ASM incorrecta: ${artifact.file}`);
        return { artifact, data };
    }));
}


// Singleton promise to avoid multiple initializations
let asmLibraryPromise = null;

export const getASMLibrary = async (log) => {
    if (asmLibraryPromise) return asmLibraryPromise;

    asmLibraryPromise = (async () => {
        try {
            if (!window.cheerpjRunLibrary) throw new Error("CheerpJ no está inicializado (cheerpjRunLibrary missing).");

            log("Preparando entorno ASM...", 'info');

            log('Verificando librerías ASM locales...', 'info');
            const verified = await loadVerifiedASM();

            const addFile = window.cheerpOSAddStringFile || window.cheerpjAddStringFile;
            if (!addFile) throw new Error("Función de sistema de archivos CheerpJ no encontrada.");

            for (const { artifact, data } of verified) addFile('/str/' + artifact.file, data);
            const classpath = verified.map(({ artifact }) => '/str/' + artifact.file).join(':');
            log(`Cargando Classpath: ${classpath}`, 'info');

            const lib = await window.cheerpjRunLibrary(classpath);

            // Verify library loaded
            if (!lib.org || !lib.org.objectweb || !lib.org.objectweb.asm) {
                throw new Error("La librería ASM no se cargó correctamente.");
            }

            log("Librería ASM cargada y lista.", 'success');
            return lib;

        } catch (e) {
            asmLibraryPromise = null; // Reset on failure
            console.error(e);
            log(`Error cargando ASM: ${e.message}`, 'error');
            throw e;
        }
    })();

    return asmLibraryPromise;
};
