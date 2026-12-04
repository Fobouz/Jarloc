export function explainRateLimit(status, message) {
    return Number(status) === 429
        ? `${message} — Error 429: El proveedor alcanzó un límite de solicitudes o está saturado. Esperá o elegí otro proveedor con cuota disponible. Tus archivos originales se conservan.`
        : message;
}
