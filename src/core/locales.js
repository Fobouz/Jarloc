export const localeFor = lang => {
    if (typeof lang !== 'string') throw new Error('Idioma de destino no válido');
    const value = lang.toLowerCase();
    const locale = ({ es: 'es_es', en: 'en_us', pt: 'pt_pt', fr: 'fr_fr', de: 'de_de', it: 'it_it', ru: 'ru_ru', zh: 'zh_cn' })[value] || value;
    if (!/^[a-z]{2,3}_[a-z0-9]{2,}$/.test(locale)) throw new Error('Idioma de destino no válido');
    return locale;
};
