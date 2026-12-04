import { useState, useEffect, useRef } from 'react';

export const useCheerpJ = (log, enabled = true) => {
    const [isReady, setIsReady] = useState(false);
    const [error, setError] = useState(null);
    const initialized = useRef(false);

    useEffect(() => {
        if (!enabled) return;
        const init = async () => {
            if (initialized.current) return;
            initialized.current = true;

            try {
                log("Inicializando CheerpJ (Java Environment)...", 'info');
                if (!window.cheerpjInit) {
                    throw new Error("CheerpJ loader not found. Check index.html");
                }


                await window.cheerpjInit();

                log("CheerpJ inicializado correctamente.", 'success');
                setIsReady(true);
            } catch (e) {
                console.error("Failed to initialize CheerpJ:", e);
                setError(e);
                log(`Error inicializando CheerpJ: ${e.message}`, 'error');
            }
        };

        init();
    }, [log, enabled]);

    return { isReady, error };
};
