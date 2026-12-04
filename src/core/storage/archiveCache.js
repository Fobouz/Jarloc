import JSZip from 'jszip';

// One source archive per selection. Exporters that mutate a JAR must load a
// separate copy; readers share this promise, including concurrent selections.
export function createArchiveCache(load = file => JSZip.loadAsync(file)) {
    let entry = null;
    return {
        clear() { entry = null; },
        get(file) {
            if (!file) return Promise.reject(new Error('No hay archivo seleccionado.'));
            if (entry?.file === file) return entry.promise;
            const next = { file };
            next.promise = Promise.resolve().then(() => load(file)).catch(error => {
                if (entry === next) entry = null;
                throw error;
            });
            entry = next;
            return next.promise;
        }
    };
}
