import { localeFor } from '../locales.js';
import { guideMEPath, translatedGuideMEPath } from '../processors/guideME.js';

export const translatedResourcePath = (path, targetLang) => {
    if (guideMEPath(path)) return translatedGuideMEPath(path, targetLang);
    const locale = localeFor(targetLang);
    if (path.includes('/lang/') && /\.(json|lang)$/.test(path)) {
        return path.replace(/[^/]+\.(json|lang)$/, `${locale}.$1`);
    }
    return path.replace(/(patchouli_books\/[^/]+\/)[a-z]{2}_[a-z]{2}\//i, `$1${locale}/`);
};
