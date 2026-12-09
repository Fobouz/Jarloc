import { useState } from 'react';
import { Database, Trash2 } from 'lucide-react';
import { memoryStore } from '../core/storage/translationMemory.js';

export default function TranslationMemoryControls({ enabled, onChange, busy }) {
    const [message, setMessage] = useState('');
    const [clearing, setClearing] = useState(false);
    const clear = async () => {
        setClearing(true);
        try {
            await memoryStore.clear();
            setMessage('Memoria vaciada. El progreso guardado se conserva.');
        } catch {
            setMessage('No se pudo vaciar la memoria. Volvé a intentarlo.');
        } finally {
            setClearing(false);
        }
    };

    return (
        <details className="translation-memory-controls">
            <summary><Database size={14} strokeWidth={1.9} className="text-purple-300" aria-hidden="true" />Memoria de traducciones</summary>
            <label>
                <input
                    type="checkbox"
                    checked={enabled}
                    disabled={busy || clearing}
                    onChange={event => onChange(event.target.checked)}
                />
                Reutilizar traducciones anteriores compatibles
            </label>
            <p>Se guardan en este navegador. Solo se reutilizan textos que coinciden en contenido, idioma, recurso y formato, después de validar sus variables. El progreso para retomar trabajos se guarda por separado.</p>
            <button type="button" disabled={busy || clearing} onClick={clear}>
                <Trash2 size={13} strokeWidth={1.85} className="text-rose-300" aria-hidden="true" />
                Vaciar memoria de traducciones
            </button>
            {message && <p role="status">{message}</p>}
        </details>
    );
}
