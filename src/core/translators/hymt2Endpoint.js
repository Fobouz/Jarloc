export function hyMT2BaseUrl(endpoint) {
    let url;
    try { url = new URL(endpoint); } catch { throw new Error('La URL de Hy-MT2 no es válida.'); }
    if (!['http:', 'https:'].includes(url.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Hy-MT2 solo admite un servidor local en localhost, 127.0.0.1 o ::1.');
    if (url.username || url.password || url.search || url.hash || !['', '/', '/v1', '/v1/'].includes(url.pathname)) throw new Error('La URL de Hy-MT2 no puede incluir credenciales, parámetros ni rutas distintas de /v1.');
    return `${url.origin}/v1`;
}
