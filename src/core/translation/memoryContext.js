export const ftbMemoryFormat = mapping => Object.keys(mapping || {}).some(path => /\.json5$/i.test(path)) ? 'ftb-json5-v1' : mapping ? 'ftb-snbt-lang-v1' : 'ftb-inline-v1';

export function memoryContext(resource, format) {
    if (!resource || resource === 'archivo' || resource.endsWith('.class')) return null; // Require a real resource identity; ASM remains experimental.
    const kind = format || (resource.includes('/patchouli_books/') ? 'patchouli-v1' : resource.includes('/guides/') && resource.endsWith('.md') ? 'guideme-v1' : resource.split('.').at(-1));
    const sourceLocale = resource.match(/\/lang\/([a-z]{2,3}_[a-z0-9]+)\./)?.[1] || resource.match(/\/patchouli_books\/[^/]+\/([a-z]{2,3}_[a-z0-9]+)\//)?.[1] || 'unspecified';
    return { resource, format: kind, sourceLocale };
}
