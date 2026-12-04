import JSZip from 'jszip';
import JSON5 from 'json5';
import { parseFTBJSON5 } from '../parsers/ftbJSON5.js';
import { parseFabricMetadata } from '../parsers/fabricMetadata.js';
import { parseToml } from '../parsers/tomlParser.js';
import { readSNBTStrings } from '../parsers/snbtStrings.js';
import { isFTBSourceLanguage } from '../exporters/ftbLanguage.js';
import { parseModLanguageJSON } from '../parsers/modLanguageJSON.js';
import { extractPatchouliStrings } from '../processors/patchouliProcessor.js';
import { guideMEPath, extractGuideMEStrings } from '../processors/guideME.js';

// Static inspection only. A mod ID is not an item registry, and an archive is
// not proof that its content is loaded by Minecraft.
export async function inspectModpackContent(input, { isCurrent = () => true } = {}) {
    const report = { schema: 1, scope: 'selected-files', archives: 0, disabledMods: [], mods: [], content: [], issues: [], references: [], indexedDownloads: 0 };
    report.selection = Array.from(input).map(file => file.webkitRelativePath || file.name);
    const active = new Set(['minecraft']);
    const disabled = new Set();
    const references = [];
    const add = (system, status, path, message) => report.content.push({ system, status, path, message });
    const issue = (path, message) => report.issues.push({ path, message });
    const check = () => { if (!isCurrent()) throw new Error('Análisis reemplazado por otra selección.'); };

    async function inspectEntries(entries, label = '', inactive = false, depth = 0) {
        for (const entry of entries) {
            check();
            const path = entry.path.replaceAll('\\', '/');
            const location = label ? `${label}!/${path}` : path;
            if (/(^|\/)saves\/|(^|\/)\.?jarloc-backups\//i.test(path)) continue;
            if (/\.jar(?:\.disabled)?$/i.test(path)) {
                if (depth >= 2) { issue(location, 'Archivo anidado sin inspeccionar: límite de profundidad.'); continue; }
                const off = inactive || /\.disabled$/i.test(path);
                if (off) report.disabledMods.push(location);
                try {
                    const zip = await JSZip.loadAsync(await entry.bytes());
                    report.archives++;
                    await inspectEntries(zipEntries(zip), location, off, depth + 1);
                } catch (error) { issue(location, `No se pudo inspeccionar el mod: ${error.message}`); }
                continue;
            }
            if (/\/(?:fabric\.mod\.json|META-INF\/(?:neoforge\.)?mods\.toml)$/.test(`/${path}`)) {
                try {
                    const source = await entry.text();
                    const metadata = path.endsWith('fabric.mod.json') ? parseFabricMetadata(source) : parseToml(source);
                    const mods = path.endsWith('fabric.mod.json') ? [{ modId: metadata.id, version: metadata.version }, ...(metadata.provides || []).map(modId => ({ modId }))] : metadata.mods || [];
                    for (const mod of mods) if (typeof mod.modId === 'string') {
                        (inactive ? disabled : active).add(mod.modId);
                        report.mods.push({ id: mod.modId, version: String(mod.version || ''), disabled: inactive, path: location });
                    }
                } catch (error) { issue(location, `Metadatos de mod no legibles: ${error.message}`); }
            }
            if (inactive) continue;
            if (/(^|\/)modrinth\.index\.json$/.test(path)) {
                try {
                    const index = JSON.parse(await entry.text());
                    report.indexedDownloads += (index.files || []).filter(file => /\.jar(?:\.disabled)?$/i.test(file.path || '')).length;
                } catch { issue(location, 'Índice MRPACK no legible.'); }
            }
            if (/(^|\/)assets\/[^/]+\/lang\/en_us\.(json|lang)$/.test(path)) {
                try {
                    if (path.endsWith('.json')) await parseModLanguageJSON(await entry.text(), path, repair => issue(location, `Fuente con reparación conocida: ${repair.reason}`));
                    add('language', 'supported', location, 'Textos de interfaz: disponibles para el flujo de traducción de mods.');
                } catch (error) { issue(location, `Idioma no procesable: ${error.message}`); }
            }
            if (/\/patchouli_books\/.*\/en_us\/.*\.json$/.test(`/${path}`) && !path.endsWith('/book.json')) {
                try {
                    const texts = extractPatchouliStrings(JSON.parse(await entry.text()));
                    if (Object.keys(texts).length) add('patchouli', 'supported', location, 'Recurso Patchouli detectable; su uso y visualización deben comprobarse en el juego.');
                } catch (error) { issue(location, `Libro no procesable: ${error.message}`); }
            }
            if (/\/(?:guides|guideme)\/.*\.(?:md|mdx)$/i.test(`/${path}`)) {
                if (guideMEPath(path)) {
                    try {
                        const count = Object.keys(extractGuideMEStrings(await entry.text())).length;
                        add('guideme', count ? 'supported' : 'unsupported', location, count ? 'GuideME: párrafos, enlaces y tablas. Se conservan títulos, metadatos, código y etiquetas; comprobar dentro del juego.' : 'Página sin texto extraíble con el soporte parcial actual.');
                    } catch (error) { issue(location, `Página GuideME no procesable: ${error.message}`); }
                } else if (!/\/_([a-z]{2,3}_[a-z0-9]+)\//.test(path)) add('guideme', 'unsupported', location, 'Ruta o formato de guía aún sin soporte.');
            }
            if (/(^|\/)(?:kubejs|scripts)\/.*\.(?:js|zs)$/.test(path)) {
                add('scripts', 'unsupported', location, 'Los textos generados por este script no se extraen automáticamente.');
            }
            if (/\/ftbquests\/quests\//.test(`/${path}`) && /\.(snbt|json5)$/.test(path)) {
                const sourceLanguage = isFTBSourceLanguage(path);
                const chapter = /\/(?:chapters\/[^/]+|chapter_groups)\.snbt$/.test(path);
                if (path.endsWith('.json5')) {
                    try {
                        const source = await entry.text();
                        if (sourceLanguage) {
                            parseFTBJSON5(source);
                            add('ftb', 'supported', location, 'Idioma FTB JSON5: se exporta a la carpeta del idioma destino conservando la estructura. Instalación manual para FTB Quests 26.1+.');
                        } else if (!/\/lang\//.test(path)) {
                            const document = JSON5.parse(source);
                            add('ftb', 'technical', location, 'Datos de misiones JSON5: se conservan y no se incluyen en la traducción.');
                            const visit = value => {
                                if (!value || typeof value !== 'object') return;
                                for (const [key, child] of Object.entries(value)) {
                                    if (['id', 'item'].includes(key) && typeof child === 'string' && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(child)) references.push({ item: child, path: location });
                                    else if (child && typeof child === 'object') visit(child);
                                }
                            };
                            visit(document);
                        }
                    } catch (error) { issue(location, `FTB JSON5 no procesable: ${error.message}`); }
                }
                if (!path.endsWith('.snbt')) continue;
                try {
                    const fields = readSNBTStrings(await entry.text());
                    if (sourceLanguage || chapter) add('ftb', 'supported', location, 'Textos de FTB Quests detectados; la instalación depende de la versión del mod y del cargador.');
                    if (/\/lang\//.test(path)) continue;
                    for (const field of fields) {
                        if (!['id', 'item'].includes(field.field)) continue;
                        if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(field.text)) continue;
                        references.push({ item: field.text, path: location });
                    }
                } catch (error) { issue(location, `No se pudieron revisar las referencias de misiones: ${error.message}`); }
            }
        }
    }

    for (const file of Array.from(input)) {
        check();
        const path = (file.webkitRelativePath || file.name).replaceAll('\\', '/');
        if (!file.webkitRelativePath && /\.(zip|mrpack)$/i.test(path)) {
            try {
                const zip = await JSZip.loadAsync(await file.arrayBuffer());
                report.archives++;
                await inspectEntries(zipEntries(zip), path);
            } catch (error) { issue(path, `Archivo no legible: ${error.message}`); }
        } else await inspectEntries([{ path, bytes: () => file.arrayBuffer(), text: () => file.text() }]);
    }
    check();
    if (report.content.some(row => row.system === 'ftb') && !active.has('ftbquests')) issue('ftbquests', 'Hay archivos de misiones, pero no se identificó FTB Quests activo en la selección. Revisá la instalación y las dependencias en el launcher.');
    if (report.content.some(row => row.status === 'technical' && row.system === 'ftb') && !report.content.some(row => row.status === 'supported' && row.system === 'ftb')) issue('ftbquests/lang/en_us', 'Se encontraron datos JSON5, pero no tablas de idioma en_us procesables. Seleccioná también config/ftbquests/quests/lang/en_us para extraer sus textos.');
    if (active.has('guideme') && !report.content.some(row => row.system === 'guideme')) add('guideme', 'unsupported', 'guideme', 'GuideME está presente, pero no se encontraron páginas con una ruta compatible en la selección.');
    const seen = new Map();
    for (const reference of references) {
        const namespace = reference.item.split(':')[0];
        const key = `${reference.path}:${reference.item}`;
        if (seen.has(key)) { seen.get(key).occurrences++; continue; }
        let row;
        if (reference.item === 'ftbquests:missing_item') row = { ...reference, occurrences: 1, status: 'missing-placeholder', message: 'FTB Quests guardó un marcador de objeto ausente. Revisar en el juego; la traducción no lo repara.' };
        else if (!active.has(namespace)) row = { ...reference, occurrences: 1, status: disabled.has(namespace) ? 'disabled-mod' : 'unverified', message: disabled.has(namespace) ? 'El mod con este identificador está desactivado en la selección.' : 'No se identificó un mod activo con este identificador. Puede proceder de un mod anidado, un script o contenido no seleccionado.' };
        if (row) { seen.set(key, row); report.references.push(row); }
    }
    report.summary = {
        supported: report.content.filter(row => row.status === 'supported').length,
        unsupported: report.content.filter(row => row.status === 'unsupported').length,
        technical: report.content.filter(row => row.status === 'technical').length,
        review: report.references.length + report.issues.length
    };
    return report;
}

function zipEntries(zip) {
    return Object.values(zip.files).filter(entry => !entry.dir).map(entry => ({
        path: entry.name, bytes: () => entry.async('uint8array'), text: () => entry.async('string')
    }));
}
