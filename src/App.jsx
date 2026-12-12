import { buildFTBLanguageFiles } from './core/exporters/ftbLanguage.js';
import { normalizeLegacyQuestPath } from './core/processors/modpackProcessor.js';
import { localeFor } from './core/locales.js';
import { parseModLanguageJSON } from './core/parsers/modLanguageJSON.js';
import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  Download,
  FolderSync,
  SlidersHorizontal,
  ShieldAlert,
  Sparkles,
  AlertCircle,
  AlertTriangle,
  Info,
  FileCode2,
  BookOpen,
  ListChecks,
  ShieldCheck
} from 'lucide-react';
import { createDiagnosticEvent } from './core/diagnostics/session.js';
import { version as APP_VERSION } from '../package.json';
import JSZip from 'jszip';
import Header from './components/Header';
import BetaInfo from './components/BetaInfo.jsx';
import HyMT2Summary from './components/HyMT2Summary';
import FileUploader from './components/FileUploader';
import Editor from './components/Editor';
import ExportOptions from './components/ExportOptions';
import PrismPreparation from './components/PrismPreparation';
import ContentAnalysis from './components/ContentAnalysis';
import TranslationMemoryControls from './components/TranslationMemoryControls.jsx';
import GameTextInspector from './components/GameTextInspector.jsx';
import { ftbMemoryFormat } from './core/translation/memoryContext.js';
import { getProviderRateProfile } from './core/translation/rateLimiter.js';
import { LOCAL_PROVIDERS, resolveTranslationRoutes } from './core/translation/modelRouter.js';
import LogConsole from './components/LogConsole';
import BatchProgress from './components/BatchProgress';
import TranslationProgress from './components/TranslationProgress';
import Sidebar from './components/Sidebar';
import Background from './components/layout/Background';
import Card from './components/ui/Card';
import Button from './components/ui/Button';

import { useAIConnection } from './hooks/useAIConnection';
import { useFileHandler } from './hooks/useFileHandler';
import { useTranslation } from './hooks/useTranslation';
import { useBatchProcessing } from './hooks/useBatchProcessing';
import { parseLang, stringifyLang } from './core/parsers/langParser';
import { extractPatchouliStrings, applyPatchouliTranslations } from './core/processors/patchouliProcessor';
import { extractJavaStrings, injectJavaTranslations } from './core/processors/javaInjector';
import { guideMEPath, extractGuideMEStrings, applyGuideMETranslations } from './core/processors/guideME.js';
import { translatedResourcePath } from './core/exporters/resourcePaths';
import { generateMappingJson } from './core/exporters/mappingExporter';
import { createPrismResourcePack, RESOURCE_FORMATS } from './core/exporters/prismResourcePack.js';
import { saveMassProgress } from './core/storage/massAutosave.js';
import { parseToml, stringifyToml } from './core/parsers/tomlParser';
import { parseYaml, stringifyYaml } from './core/parsers/yamlParser';
import { extractTranslatableStrings, applyTranslationsToConfig } from './core/processors/configProcessor';
import { useCheerpJ } from './hooks/useCheerpJ';
import { parseStandaloneJSON, standaloneOutputName } from './core/parsers/standaloneJSON';
import { validateTranslationShape } from './core/translation/integrity';
import { decodeText } from './utils/encoding';
import { downloadBlob } from './utils/download.js';
import './App.css';

const ASM_ENABLED = import.meta.env.MODE !== 'public-beta';

function App() {
  const [logs, setLogs] = useState([]);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const secretsRef = useRef([]);
  const diagnosticContextRef = useRef({});
  const eventCountRef = useRef(0);
  const importRef = useRef(null);
  const optionsRef = useRef(null);
  const manualVersionSource = useRef(null);
  const inspectorGeneration = useRef(0);
  const [isInspecting, setIsInspecting] = useState(false);
  const log = useCallback((msg, type = 'info') => {
    eventCountRef.current++;
    const event = createDiagnosticEvent(msg, type, secretsRef.current, diagnosticContextRef.current);
    setLogs(prev => [...prev, event].slice(-2000));
  }, []);
  useEffect(() => {
    const onError = event => { if (event.message) log(`[Interfaz] ${event.message}`, 'error'); };
    const onRejection = event => log(`[Interfaz] ${event.reason?.message || 'Promesa sin gestionar'}`, 'error');
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => { window.removeEventListener('error', onError); window.removeEventListener('unhandledrejection', onRejection); };
  }, [log]);

  useEffect(() => {
    const closeOnOutsidePointer = event => {
      const details = optionsRef.current;
      if (details?.open && event.target instanceof Node && !details.contains(event.target)) {
        details.open = false;
      }
    };
    const closeOnEscape = event => {
      const details = optionsRef.current;
      if (event.key === 'Escape' && details?.open && !details.querySelector('dialog[open]')) {
        details.open = false;
      }
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, []);

  // Initialize CheerpJ
  const { isReady: isJavaReady } = useCheerpJ(log, ASM_ENABLED);

  const [targetLang, setTargetLang] = useState('es_es');
  const [memoryEnabled, setMemoryEnabled] = useState(() => {
    try { return localStorage.getItem('jarloc-memory-enabled') !== 'false'; } catch { return true; }
  });
  const changeMemoryEnabled = enabled => {
    setMemoryEnabled(enabled);
    try { localStorage.setItem('jarloc-memory-enabled', String(enabled)); } catch { /* Session preference still applies. */ }
  };
  const [exportMode, setExportMode] = useState('legacy'); // 'legacy' | 'runtime'

  // Hooks
  const ai = useAIConnection(log);
  secretsRef.current = Object.values(ai.apiKeys).filter(Boolean);
  const fileHandler = useFileHandler(log);
  const json5Quests = Object.keys(fileHandler.langFileMap || {}).some(path => /\.json5$/i.test(path));
  useEffect(() => { if (fileHandler.isStandaloneJSON) setExportMode('legacy'); }, [fileHandler.isStandaloneJSON]);
  useEffect(() => { if (json5Quests) setExportMode('legacy'); }, [json5Quests]);

  const translation = useTranslation(
    fileHandler.files,
    fileHandler.currentPath,
    fileHandler.fileContent,
    targetLang,
    ai.selectedModel,
    ai.providerRef,
    ai.apiKeysRef,
    ai.selectedModelRef,
    log,
    {
      provider: ai.provider,
      url: ai.localUrl,
      model: ai.selectedModel,
      apiKey: ai.apiKeys.hymt2,
      questSource: fileHandler.questSource,
      questMemoryFormat: ftbMemoryFormat(fileHandler.langFileMap),
      getArchive: fileHandler.getArchive,
      memoryEnabled,
      autoRateLimit: fileHandler.autoRateLimit,
      routableConnectionsRef: ai.routableConnectionsRef,
      modelFailoverEnabled: ai.modelFailoverEnabled,
      modelFailoverEnabledRef: ai.modelFailoverEnabledRef,
      crossProviderRoutingEnabled: ai.crossProviderRoutingEnabled,
      crossProviderRoutingEnabledRef: ai.crossProviderRoutingEnabledRef,
      strictLocalMode: ai.strictLocalMode,
      strictLocalModeRef: ai.strictLocalModeRef
    }
  );

  const batch = useBatchProcessing(
    translation.processSingleFileTranslation,
    ai.selectedModel,
    targetLang,
    ai.localUrl,
    ai.selectedModelRef,
    fileHandler.basePacks,
    log,
    fileHandler.translationDelay, // Pass configurable delay for chunks
    translation.engineKey,
    fileHandler.hardcodedMode
  );
  const localReports = Object.values(translation.hyMT2Reports);
  const translateInspector = async (source, locale) => {
    if (!ai.selectedModel) throw new Error('Conectá un proveedor y seleccioná un modelo.');
    if (localeFor(targetLang) !== locale) throw new Error('El idioma de destino no coincide con el informe.');
    const mine = ++inspectorGeneration.current;
    const isLatest = translation.startTranslationOperation();
    const sourceFiles = fileHandler.files;
    setIsInspecting(true);
    translation.setIsTranslating(true);
    translation.setTranslationStatus('translating');
    try {
      const content = JSON.stringify(source);
      const result = await translation.processSingleFileTranslation(content, ai.selectedModel, targetLang, ai.localUrl, false, null, fileHandler.translationDelay, 'jarloc-inspector/quests.json', { path: 'jarloc-inspector/quests.json', content, memoryFormat: 'ftb-inspector-v1' });
      if (!isLatest() || !translation.isCurrentContext(sourceFiles, targetLang)) throw new Error('El contexto cambió; se descartó el resultado del informe.');
      return result;
    } finally {
      if (inspectorGeneration.current === mine) setIsInspecting(false);
      if (isLatest()) { translation.setIsTranslating(false); translation.setTranslationStatus('idle'); }
    }
  };
  useEffect(() => {
    if (batch.batchMode || fileHandler.files.length !== 1 || fileHandler.isStandaloneJSON) return;
    let active = true;
    const source = fileHandler.files[0];
    fileHandler.getArchive(source).then(async archive => {
      const metadata = archive.file('pack.mcmeta');
      const format = metadata ? JSON.parse(await metadata.async('string')).pack?.pack_format : null;
      const detected = Object.keys(RESOURCE_FORMATS).find(version => RESOURCE_FORMATS[version] === format);
      if (active && manualVersionSource.current !== source) batch.setMinecraftVersion(detected || (metadata ? '' : '1.20.1'));
    }).catch(() => {});
    return () => { active = false; };
    // Selection owns detection; a manual version choice must not trigger it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileHandler.files]);
  const visibleFileStatuses = Object.fromEntries(fileHandler.filesInJar.map(path => {
    const status = fileHandler.fileStatuses[path];
    return [path, translation.translationsMap[path] && status !== 'error' ? 'translated' : status === 'translated' ? 'pending' : status || 'pending'];
  }));
  const activityStatus = batch.batchMode ? batch.batchStatus : translation.translationStatus;
  const latestNotice = ['error', 'warning'].includes(logs.at(-1)?.type) ? logs.at(-1) : null;
  const activeBatchEntry = batch.batchMode ? batch.batchFiles.find(entry => entry.status === 'translating') : null;
  const completedBatchCount = batch.batchMode ? batch.batchFiles.filter(entry => entry.status === 'done' || (entry.status === 'warning' && !entry.retryable)).length : 0;
  const routePlan = resolveTranslationRoutes({
    activeProvider: ai.provider,
    selectedModel: ai.selectedModel,
    localUrl: ai.localUrl,
    routableConnections: ai.routableConnections,
    modelFailoverEnabled: ai.modelFailoverEnabled,
    crossProviderRoutingEnabled: ai.crossProviderRoutingEnabled,
    strictLocalMode: ai.strictLocalMode
  });
  const externalConnectedCount = ai.routableConnections.filter(entry => entry.provider !== 'local').length;
  const activeRouteSummary = routePlan.blockedReason
    ? 'Bloqueado por modo solo local · elegí Local o Hy-MT2'
    : LOCAL_PROVIDERS.has(ai.provider)
      ? (ai.selectedModel
        ? `Solo local (${ai.provider === 'hymt2' ? 'Hy-MT2' : 'Local'}${routePlan.routes.length >= 2 ? ` · ${routePlan.routes.length} modelos` : ''})`
        : 'Solo local · conectá un servidor local')
      : routePlan.allowedProviders.length >= 2
        ? `Enrutamiento multiprovedor autorizado (${routePlan.allowedProviders.join(', ')})`
        : ai.selectedModel
          ? (routePlan.routes.length >= 2
            ? `Solo ${ai.provider} (${routePlan.routes.length} modelos)`
            : `Solo ${ai.provider}`)
          : 'Conectá un proveedor para traducir';
  diagnosticContextRef.current = {
    provider: ai.provider, model: ai.selectedModel, language: targetLang,
    currentFile: batch.batchMode ? (activeBatchEntry?.name || null) : fileHandler.currentPath, batch: batch.batchMode,
    status: activityStatus, exportMode, progress: batch.batchMode ? { current: completedBatchCount, total: batch.batchFiles.length } : translation.chunkProgress,
    latency: ai.provider === 'hymt2' ? localReports.reduce((sum, report) => sum + report.elapsedMs, 0) : null,
    tokens: ai.provider === 'hymt2' ? localReports.reduce((sum, report) => sum + report.promptTokens + report.completionTokens, 0) : null,
    reports: { files: localReports.length, fallback: localReports.reduce((sum, report) => sum + report.fallback, 0) },
    fieldMetadata: { appVersion: APP_VERSION, bufferLimit: 2000, discardedEntries: Math.max(0, eventCountRef.current - logs.length), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }
  };

  const handleDownload = async () => {
    if (!translation.translation && Object.keys(translation.translationsMap).length === 0) return;
    if (translation.isTranslating) {
      log('Exportación bloqueada: la traducción todavía está en curso.', 'warning');
      return;
    }
    if (Object.values(fileHandler.fileStatuses).includes('error')) {
      log('Exportación bloqueada: quedan recursos con errores de traducción.', 'error');
      return;
    }

    try {
      log("Generando archivo para descarga...", 'info');
      if (fileHandler.isStandaloneJSON) {
        const sourceFiles = fileHandler.files;
        const locale = targetLang;
        const result = parseStandaloneJSON(translation.translationsMap[fileHandler.currentPath] || translation.translation);
        const original = parseStandaloneJSON(decodeText(await sourceFiles[0].arrayBuffer()));
        validateTranslationShape(original, result);
        if (!translation.isCurrentContext(sourceFiles, locale)) throw new Error('El archivo o idioma cambió durante la exportación.');
        downloadBlob(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json;charset=utf-8' }), standaloneOutputName(sourceFiles[0].name, locale));
        log('JSON de idioma descargado; claves y estructura verificadas.', 'success');
        return;
      }
      const zip = new JSZip();

      // --- RUNTIME MODE ---
      if (exportMode === 'runtime') {
        if (json5Quests) throw new Error('Las misiones JSON5 usan archivos de idioma de FTB Quests. Elegí la descarga de archivos de misiones.');
        if (Object.keys(translation.translationsMap).some(path => guideMEPath(path))) throw new Error('Las páginas GuideME se exportan como recursos. Elegí la descarga normal o Preparar traducción para Prism.');
        const questSources = fileHandler.isModpack && fileHandler.questSource ? { [fileHandler.questSource.path]: fileHandler.questSource.content } : {};
        const mapping = generateMappingJson(translation.translationsMap, targetLang, {}, questSources);
        zip.file("jarloc-mapping.json", JSON.stringify(mapping, null, 2));

        const blob = await zip.generateAsync({ type: "blob" });
        downloadBlob(blob, `jarloc-runtime-mapping_${targetLang}.zip`);
        log("Archivo de traducciones para el mod JarLoc descargado (experimental).", 'success');
        return;
      }

      // --- LEGACY MODE ---
      if (fileHandler.files[0] && fileHandler.files[0].name.endsWith('.jar') && !fileHandler.isModpack) {
        const originalJar = await fileHandler.files[0].arrayBuffer();
        const loadedZip = await zip.loadAsync(originalJar);

        for (const [path, transContent] of Object.entries(translation.translationsMap)) {
          if (!transContent) continue;

          let parsedTrans = JSON.parse(transContent);
          let contentToInject = '';

          if (guideMEPath(path)) {
            loadedZip.file(translatedResourcePath(path, targetLang), applyGuideMETranslations(await loadedZip.file(path).async('string'), parsedTrans));
            continue;
          } else if (path.includes('patchouli_books/') && path.endsWith('.json')) {
            const originalContent = await loadedZip.file(path).async('string');
            contentToInject = JSON.stringify(applyPatchouliTranslations(JSON.parse(originalContent), parsedTrans), null, 2);
            loadedZip.file(translatedResourcePath(path, targetLang), contentToInject);
            continue;
          } else if (path.endsWith('.json') || path.endsWith('.mcmeta')) {
            if (path.includes('/lang/') && path.endsWith('.json')) {
              const langCode = localeFor(targetLang);
              const dir = path.substring(0, path.lastIndexOf('/') + 1);
              const newPath = dir + langCode + ".json";
              contentToInject = JSON.stringify(parsedTrans, null, 2);
              loadedZip.file(newPath, contentToInject);
              log(`Creado nuevo archivo de idioma: ${newPath}`, 'success');
              continue;
            } else {
              contentToInject = JSON.stringify(parsedTrans, null, 2);
            }
          } else if (path.endsWith('.lang')) {
            if (path.includes('/lang/')) {
              const langCode = localeFor(targetLang);
              const dir = path.substring(0, path.lastIndexOf('/') + 1);
              const newPath = dir + langCode + ".lang";
              contentToInject = stringifyLang(parsedTrans);
              loadedZip.file(newPath, contentToInject);
              log(`Creado nuevo archivo de idioma: ${newPath}`, 'success');
              continue;
            }
          } else if (path.endsWith('.toml')) {
            const originalContent = await loadedZip.file(path).async('string');
            const originalParsed = parseToml(originalContent);
            const merged = applyTranslationsToConfig(originalParsed, parsedTrans);
            contentToInject = stringifyToml(merged);
          } else if (path.endsWith('.yaml') || path.endsWith('.yml')) {
            const originalContent = await loadedZip.file(path).async('string');
            const originalParsed = parseYaml(originalContent);
            const merged = applyTranslationsToConfig(originalParsed, parsedTrans);
            contentToInject = stringifyYaml(merged);
          } else if (path.endsWith('.class')) {
            // Static import used for injectJavaTranslations
            const originalBuffer = await loadedZip.file(path).async('uint8array');
            try {
              const modifiedBuffer = await injectJavaTranslations(originalBuffer, parsedTrans, path.split('/').pop(), log);
              loadedZip.file(path, modifiedBuffer);
            } catch (err) {
              log(`Error inyectando en ${path}: ${err.message}`, 'error');
              throw err;
            }
            continue;
          }

          if (contentToInject) {
            loadedZip.file(path, contentToInject);
          }
        }

        const blob = await loadedZip.generateAsync({ type: "blob" });
        downloadBlob(blob, fileHandler.files[0].name.replace('.jar', `_${targetLang}.jar`));
        log("JAR modificado descargado.", 'success');

      } else if (fileHandler.isModpack) {
        const miniZip = new JSZip();
        const langCode = localeFor(targetLang);

        // Sistema MODERNO: generar archivos en config/ftbquests/quests/lang/es_es/
        if (fileHandler.langFileMap) {
          const translatedJson = JSON.parse(translation.translation);
          const files = buildFTBLanguageFiles(translatedJson, fileHandler.langFileMap, targetLang);
          for (const [path, content] of Object.entries(files)) miniZip.file(path, new TextEncoder().encode(content));
          log('Archivos de idioma FTB preparados para ' + langCode + '.', 'success');

        } else {
          // Sistema LEGACY: exportar como kubejs
          if (fileHandler.modpackOverrides) {
            const seenOverrides = new Set();
            for (const [path, file] of Object.entries(fileHandler.modpackOverrides.files)) {
              if (!file.dir) {
                const targetPath = normalizeLegacyQuestPath(path);
                if (seenOverrides.has(targetPath.toLowerCase())) throw new Error('Conflicto de ruta al normalizar misión legacy: ' + targetPath);
                seenOverrides.add(targetPath.toLowerCase());
                const content = await file.async('string');
                miniZip.file(targetPath, content);
              }
            }
          }
          miniZip.file(`kubejs/assets/kubejs/lang/${langCode}.json`, translation.translation);
        }

        const blob = await miniZip.generateAsync({ type: "blob" });
        downloadBlob(blob, fileHandler.langFileMap ? `ftbquests_lang_${langCode}.zip` : "kubejs_assets.zip");
        log(fileHandler.langFileMap ? "📦 Archivos de idioma FTB Quests descargados." : "Assets de KubeJS descargados.", 'success');

      } else {
        // Export every validated cached resource, not only the selected file.
        const format = RESOURCE_FORMATS[batch.minecraftVersion];
        if (!format) throw new Error('Seleccioná una versión de Minecraft compatible para el paquete.');
        zip.file('pack.mcmeta', JSON.stringify({ pack: { pack_format: format, description: 'Translated to ' + targetLang + ' by JarLoc' } }, null, 2));
        const entries = Object.keys(translation.translationsMap).length
          ? Object.entries(translation.translationsMap)
          : [[fileHandler.currentPath || 'assets/translated_mod/lang/en_us.json', translation.translation]];
        let sourceZip = null;
        for (const [sourcePath, translatedContent] of entries) {
          if (!translatedContent) continue;
          if (sourcePath.endsWith('.class')) throw new Error('Los textos del código requieren descargar un mod traducido o usar el mod JarLoc (experimental).');
          const path = translatedResourcePath(sourcePath, targetLang);
          let output = translatedContent;
          const translated = JSON.parse(translatedContent);
          if (path.endsWith('.lang')) output = stringifyLang(translated);
          else if (guideMEPath(sourcePath) || path.includes('patchouli_books/') || /\.(toml|ya?ml)$/.test(path)) {
            if (!sourceZip) sourceZip = await new JSZip().loadAsync(fileHandler.files[0]);
            const originalContent = await sourceZip.file(sourcePath).async('string');
            if (guideMEPath(sourcePath)) output = applyGuideMETranslations(originalContent, translated);
            else if (path.includes('patchouli_books/')) output = JSON.stringify(applyPatchouliTranslations(JSON.parse(originalContent), translated), null, 2);
            else if (path.endsWith('.toml')) output = stringifyToml(applyTranslationsToConfig(parseToml(originalContent), translated));
            else output = stringifyYaml(applyTranslationsToConfig(parseYaml(originalContent), translated));
          }
          zip.file(path, output);
        }

        const blob = await zip.generateAsync({ type: "blob" });
        downloadBlob(blob, `translated_resources.zip`);
        log("Paquete de traducción descargado. Colocá el ZIP en resourcepacks y activalo en Minecraft.", 'success');
      }

    } catch (e) {
      console.error(e);
      log(`Error generando descarga: ${e.message}`, 'error');
    }
  };

  // 🚨 EMERGENCY DOWNLOAD - Save all in-memory translations
  const handleEmergencyDownload = () => {
    const translationsMap = translation.translationsMap;
    const keys = Object.keys(translationsMap);

    if (keys.length === 0) {
      log('No hay traducciones en memoria para exportar.', 'warning');
      return;
    }

    try {
      const dataStr = JSON.stringify(translationsMap, null, 2);
      const blob = new Blob([dataStr], { type: 'application/json' });
      downloadBlob(blob, `EMERGENCY_BACKUP_${keys.length}_files.json`);
      log(`✅ Backup de emergencia descargado: ${keys.length} archivos guardados.`, 'success');
    } catch (e) {
      console.error("Emergency download error:", e);
      log(`Error en descarga de emergencia: ${e.message}`, 'error');
    }
  };

  const onTranslate = () => {
    if (batch.batchMode) {
      batch.handleBatchTranslate();
    } else {
      translation.handleTranslate(ai.localUrl);
    }
  };

  const onTranslateAll = async () => {
    if (batch.batchMode || !fileHandler.filesInJar.length) return;
    if (fileHandler.isStandaloneJSON) return translation.handleTranslate(ai.localUrl);
    const isLatest = translation.startTranslationOperation();
    const isCurrent = () => isLatest() && translation.isCurrentContext(fileHandler.files, targetLang);
    const isActive = () => isCurrent() && translation.getTranslationStatus() !== 'stopped';

    // Set translating state
    translation.setIsTranslating(true);
    translation.handleResumeTranslation();
    translation.startTimer(fileHandler.filesInJar.length);

    const startTime = Date.now();
    let translatedCount = 0;
    let skippedCount = 0;
    let errorCount = 0;
    const accumulated = { ...translation.translationsMap };
    const persist = () => {
      if (!isCurrent() || !Object.keys(accumulated).length) return;
      try { saveMassProgress(localStorage, accumulated); }
      catch (error) { log(`No se pudo guardar el progreso masivo: ${error.message}`, 'warning'); }
    };

    log(`Iniciando traducción masiva de ${fileHandler.filesInJar.length} archivos internos...`, 'info');
    log(`⏱️ Ritmo de peticiones: ${fileHandler.autoRateLimit ? getProviderRateProfile(ai.provider, ai.selectedModel).label : `${(fileHandler.translationDelay / 1000).toFixed(1)}s manual`}`, 'info');

    try {
      const z = fileHandler.isModpack ? null : await fileHandler.getArchive();
      for (let i = 0; i < fileHandler.filesInJar.length; i++) {
        // Check if stopped
        if (!isActive()) {
          log('Traducción detenida por el usuario.', 'warning');
          break;
        }

        const path = fileHandler.filesInJar[i];
        await fileHandler.handleSelectFile(path);
        if (!isActive()) break;
        try {
          if (!isActive()) break;
          let text = '';
          let buffer = null;
          let shouldSkip = false;

          if (fileHandler.isModpack) {
            text = fileHandler.fileContent;
          } else if (path.endsWith('.class')) {
            // Static import used for extractJavaStrings
            buffer = await z.file(path).async('uint8array');
            if (buffer) {
              const strings = await extractJavaStrings(buffer, path.split('/').pop(), log);
              if (!isActive()) break;
              // ✨ NEW: Skip if no translatable strings found
              if (Object.keys(strings).length === 0) {
                log(`⏭️ Saltando ${path} (sin strings traducibles)`, 'warning');
                fileHandler.setFileStatuses(prev => ({ ...prev, [path]: 'skipped' }));
                skippedCount++;
                shouldSkip = true;
              } else {
                text = JSON.stringify(strings);
              }
            } else { throw new Error("Buffer vacío"); }
          } else if (path.endsWith('.lang')) {
            // Static imports used for decodeText and parseLang
            // parseLang imported statically
            buffer = await z.file(path).async('uint8array');
            if (!isActive()) break;
            const parsed = parseLang(decodeText(buffer));
            // Skip empty lang files too
            if (Object.keys(parsed).length === 0) {
              log(`⏭️ Saltando ${path} (archivo vacío)`, 'warning');
              fileHandler.setFileStatuses(prev => ({ ...prev, [path]: 'skipped' }));
              skippedCount++;
              shouldSkip = true;
            } else {
              text = JSON.stringify(parsed);
            }
          } else {
            text = await z.file(path).async('string');
            if (!isActive()) break;
            if (path.endsWith('.toml')) {
              // parseToml imported statically
              // extractTranslatableStrings imported statically
              text = JSON.stringify(extractTranslatableStrings(parseToml(text)));
            } else if (path.endsWith('.yaml') || path.endsWith('.yml')) {
              // parseYaml imported statically
              // extractTranslatableStrings imported statically
              text = JSON.stringify(extractTranslatableStrings(parseYaml(text)));
            } else if (guideMEPath(path)) {
              text = JSON.stringify(extractGuideMEStrings(text));
            } else if (path.includes('patchouli_books/')) {
              // extractPatchouliStrings imported statically
              text = JSON.stringify(extractPatchouliStrings(JSON.parse(text)));
            } else if (path.includes('/lang/') && path.endsWith('.json')) {
              text = JSON.stringify(await parseModLanguageJSON(text, path, repair => log(`[Fuente] ${repair.path}: ${repair.reason}`, 'warning')));
            }
            // Skip empty JSON/config files
            const parsed = JSON.parse(text);
            if (Object.keys(parsed).length === 0) {
              log(`⏭️ Saltando ${path} (sin contenido traducible)`, 'warning');
              fileHandler.setFileStatuses(prev => ({ ...prev, [path]: 'skipped' }));
              skippedCount++;
              shouldSkip = true;
            }
          }

          // Skip if flagged
          if (shouldSkip) { translation.completeTimerUnit(); continue; }

          if (!isActive()) break;
          log(`[${i + 1}/${fileHandler.filesInJar.length}] Traduciendo ${path}...`, 'info');
          const result = await translation.processSingleFileTranslation(text, ai.selectedModel, targetLang, ai.localUrl, false, null, fileHandler.translationDelay, path);
          if (!isActive()) break;
          if (guideMEPath(path)) applyGuideMETranslations(await z.file(path).async('string'), result);
          if (!isActive()) break;
          accumulated[path] = JSON.stringify(result, null, 2);
          translation.setTranslationsMap(prev => ({ ...prev, [path]: accumulated[path] }));

          // Mark as translated
          fileHandler.setFileStatuses(prev => ({ ...prev, [path]: 'translated' }));
          translatedCount++;
          translation.completeTimerUnit();
          log(`✔ Traducido ${path}`, 'success');

          // ✨ NEW: Auto-save every 50 files
          if (translatedCount > 0 && translatedCount % 50 === 0) {
            try {
              saveMassProgress(localStorage, accumulated);
              log(`💾 Auto-guardado: ${translatedCount} archivos procesados`, 'info');
            } catch (e) {
              console.warn('Auto-save failed:', e);
            }
          }
          // Pacing entre archivos gestionado por rateLimiter

        } catch (e) {
          if (!isActive()) break;
          console.error(e);
          // Mark as error
          fileHandler.setFileStatuses(prev => ({ ...prev, [path]: 'error' }));
          errorCount++;
          translation.completeTimerUnit();
          log(`✖ Error traduciendo ${path}: ${e.message}`, 'error');
        }
      }

      // Summary
      if (!isActive()) return;
      const elapsed = ((Date.now() - startTime) / 1000 / 60).toFixed(1);
      log(`\n📊 Resumen: ✅ ${translatedCount} traducidos | ⏭️ ${skippedCount} saltados | ❌ ${errorCount} errores | ⏱️ ${elapsed} min`, 'success');
      log("Traducción masiva completada.", 'success');
    } finally {
      persist();
      if (isCurrent()) {
        translation.finishTimer();
        translation.setIsTranslating(false);
        translation.setTranslationStatus('idle');
      }
    }
  };

  return (
    <>
      <Background />
      <div className={`workspace-shell relative z-10 ${diagnosticsOpen ? 'diagnostics-expanded' : ''}`}>
        {/* Header */}
        <Header
          provider={ai.provider}
          setProvider={ai.setProvider}
          apiKeys={ai.apiKeys}
          onApiKeyChange={ai.handleApiKeyChange}
          rememberKey={ai.rememberKey}
          onRememberKeyChange={ai.setRememberKey}
          legacyKey={ai.legacyKey}
          credentialNotice={ai.credentialNotice}
          onClearKey={ai.clearApiKey}
          modelsList={ai.modelsList}
          selectedModel={ai.selectedModel}
          setSelectedModel={ai.setSelectedModel}
          onConnect={ai.handleConnect}
          connectionStatus={ai.connectionStatus}
          connectedProviders={ai.connectedProviders}
          targetLang={targetLang}
          setTargetLang={setTargetLang}
          localUrl={ai.localUrl}
          setLocalUrl={ai.setLocalUrl}
          isJavaReady={isJavaReady}
          javaEnabled={ASM_ENABLED}
        />

        <div className="workspace-toolbar section-strip glass-panel">
          <div className="section-strip-head">
            <div className="section-strip-lead">
              <img
                src={fileHandler.isModpack ? '/assets/icon-quests.png' : '/assets/icon-json.png'}
                alt=""
                aria-hidden="true"
                width={28}
                height={28}
                draggable={false}
                className="section-strip-icon"
              />
              <div className="section-strip-text">
                <strong>
                  {batch.batchMode
                    ? `${batch.batchFiles.length} archivos en lote`
                    : fileHandler.files[0]?.name || 'Tu espacio de traducción'}
                </strong>
                <span className="section-strip-subtitle">
                  {activeRouteSummary}{' '}
                  ·{' '}
                  {translation.isTranslating || activityStatus === 'running'
                    ? 'Traduciendo'
                    : activityStatus === 'paused'
                      ? 'En pausa'
                      : 'Listo'}
                </span>
              </div>
            </div>
            <div className="workspace-actions">
              {(batch.batchMode || fileHandler.filesInJar.length > 0) && (
                <>
                  <input
                    ref={importRef}
                    className="sr-only"
                    type="file"
                    accept=".jar,.zip,.mrpack,.json"
                    multiple
                    onChange={event => fileHandler.handleFile(event, batch.setBatchMode, batch.setBatchFiles)}
                  />
                  <button type="button" onClick={() => importRef.current?.click()}>
                    <FolderSync size={14} strokeWidth={1.75} aria-hidden="true" />
                    Cambiar archivos
                  </button>
                </>
              )}
              {(translation.translation || Object.keys(translation.translationsMap).length > 0) && (
                <Button variant="secondary" onClick={handleDownload} className="!py-1.5 !px-3.5 text-xs">
                  <Download size={14} strokeWidth={1.75} aria-hidden="true" />
                  Descargar Traducción ({Object.keys(translation.translationsMap).length || 1})
                </Button>
              )}
            {!batch.batchMode && !json5Quests && fileHandler.isModpack && fileHandler.questSource && Object.keys(translation.translationsMap).length > 0 && <PrismPreparation
              key={`${targetLang}:${fileHandler.questSource.path}:${translation.translationsRevision}`}
              getMapping={() => generateMappingJson(translation.translationsMap, targetLang, {}, { [fileHandler.questSource.path]: fileHandler.questSource.content })}
              disabled={translation.isTranslating || Object.values(fileHandler.fileStatuses).includes('error')}
              log={log}
            />}
            {!batch.batchMode && !fileHandler.isModpack && !fileHandler.isStandaloneJSON && Object.keys(translation.translationsMap).length > 0 && <PrismPreparation
              key={`${targetLang}:${fileHandler.files[0]?.name || ''}:${translation.translationsRevision}`}
              getResources={minecraft => createPrismResourcePack(fileHandler.files[0], translation.translationsMap, targetLang, minecraft)}
              lang={targetLang}
              disabled={translation.isTranslating || Object.values(fileHandler.fileStatuses).includes('error')}
              log={log}
            />}
            {batch.batchMode && batch.batchFiles.length > 0 && batch.batchFiles.every(file => ['done', 'warning'].includes(file.status) && file.resourcePack && file.result) && <PrismPreparation
              key={JSON.stringify([targetLang, batch.batchFiles.map(file => [file.name, file.status])])}
              getResources={batch.preparePrismResources}
              lang={targetLang}
              disabled={batch.batchStatus !== 'idle'}
              log={log}
            />}
            <details ref={optionsRef} className="workspace-options"><summary><SlidersHorizontal size={14} strokeWidth={1.75} aria-hidden="true" />Opciones avanzadas</summary><div className="workspace-options-content">
              <TranslationMemoryControls enabled={memoryEnabled} onChange={changeMemoryEnabled} busy={translation.isTranslating || batch.batchStatus === 'running' || batch.batchStatus === 'paused'} />
              <GameTextInspector targetLang={targetLang} disabled={translation.isTranslating || batch.batchStatus === 'running' || batch.batchStatus === 'paused'} onTranslate={translateInspector} onStop={translation.handleStopTranslation} />
              <ExportOptions batchMode={batch.batchMode} standalone={fileHandler.isStandaloneJSON} modpack={fileHandler.isModpack} modernQuests={Boolean(fileHandler.langFileMap)} json5Quests={json5Quests} fileName={fileHandler.files[0]?.name} mode={exportMode} onChange={setExportMode} />
              {!batch.batchMode && !fileHandler.isStandaloneJSON && !fileHandler.isModpack && !fileHandler.files[0]?.name.endsWith('.jar') && fileHandler.files.length === 1 && <label>Versión de Minecraft del paquete individual<select aria-label="Versión de Minecraft del paquete individual" value={batch.minecraftVersion} onChange={event => { manualVersionSource.current = fileHandler.files[0]; batch.setMinecraftVersion(event.target.value); }}><option value="" disabled>Elegí la versión de destino</option>{Object.keys(RESOURCE_FORMATS).map(version => <option key={version} value={version}>{version}</option>)}</select></label>}
              {ASM_ENABLED && <label className="flex gap-2 items-center"><input id="hardcodedMode" type="checkbox" checked={fileHandler.hardcodedMode} onChange={event => fileHandler.setHardcodedMode(event.target.checked)} />Buscar textos dentro del código (experimental)</label>}
              <p className="text-xs text-[var(--color-text-muted)]" role="status">
                Destinos habilitados:{' '}
                <strong className="text-[var(--color-text-main)]">
                  {routePlan.blockedReason
                    ? 'ninguno (modo solo local bloquea APIs externas)'
                    : routePlan.allowedProviders.length
                      ? routePlan.allowedProviders.join(', ')
                      : 'sin proveedor conectado'}
                </strong>
              </p>
              <label className="flex gap-2 items-center"><input aria-label="Modo estrictamente local" type="checkbox" checked={ai.strictLocalMode} onChange={event => ai.setStrictLocalMode(event.target.checked)} />Modo estrictamente local (bloquear APIs externas)</label>
              <label className="flex gap-2 items-center"><input aria-label="Rotar modelos del mismo proveedor" type="checkbox" checked={ai.modelFailoverEnabled} onChange={event => ai.setModelFailoverEnabled(event.target.checked)} />Rotar modelos del mismo proveedor ante fallos o límites</label>
              <label className="flex gap-2 items-center"><input aria-label="Cambio inteligente entre proveedores" type="checkbox" checked={ai.crossProviderRoutingEnabled} disabled={ai.strictLocalMode || LOCAL_PROVIDERS.has(ai.provider)} onChange={event => ai.setCrossProviderRoutingEnabled(event.target.checked)} />Autorizar cambio entre proveedores conectados ({LOCAL_PROVIDERS.has(ai.provider) || ai.strictLocalMode ? 'desactivado en modo local' : externalConnectedCount >= 2 ? `${ai.routableConnections.length} conectados` : 'conectá 2+ proveedores'})</label>
              {ai.routableConnections.length > 0 && <div className="flex flex-wrap gap-1.5 text-xs">{ai.routableConnections.map(route => <button key={route.provider} type="button" className="route-chip" onClick={() => ai.disconnectProvider(route.provider)} title={`Desconectar ${route.provider}`}>{route.provider}: {route.model} ×</button>)}</div>}
              <label className="flex gap-2 items-center"><input aria-label="Ritmo automático según proveedor" type="checkbox" checked={fileHandler.autoRateLimit} onChange={event => fileHandler.setAutoRateLimit(event.target.checked)} />Ritmo automático ({getProviderRateProfile(ai.provider, ai.selectedModel).label})</label>
              <label>Espera entre archivos: {fileHandler.autoRateLimit ? 'automática' : `${(fileHandler.translationDelay / 1000).toFixed(1)} s`}<input aria-label="Espera entre archivos" type="range" min="0" max="10000" step="250" value={fileHandler.translationDelay} onChange={event => { fileHandler.setAutoRateLimit(false); fileHandler.setTranslationDelay(Number(event.target.value)); }} /></label>
              {Object.keys(translation.translationsMap).length > 0 && <Button variant="danger" onClick={handleEmergencyDownload} className="w-full"><ShieldAlert size={15} strokeWidth={1.75} aria-hidden="true" />Emergencia ({Object.keys(translation.translationsMap).length})</Button>}
            </div></details>
            </div>
          </div>
        </div>
        {!diagnosticsOpen && latestNotice && <div className={`workspace-notice notice-${latestNotice.type}`} role="status">{latestNotice.type === 'error' ? <AlertCircle size={15} strokeWidth={1.9} className="shrink-0" aria-hidden="true" /> : <AlertTriangle size={15} strokeWidth={1.9} className="shrink-0" aria-hidden="true" />}<span>{latestNotice.msg}</span></div>}
        <ContentAnalysis report={fileHandler.contentReport} status={fileHandler.contentAnalysisStatus} onAnalyze={fileHandler.analyzeContent} />
        {/* Main Content */}
        {ai.provider === 'hymt2' && <HyMT2Summary reports={translation.hyMT2Reports} />}
        <main className="workspace-main">
          {/* Left Sidebar - File Tree */}
          {!batch.batchMode && fileHandler.filesInJar.length > 0 && (
            <aside className="workspace-files">
              <Sidebar
                jarName={fileHandler.files[0]?.name}
                filesInJar={fileHandler.filesInJar}
                fileStatuses={visibleFileStatuses}
                currentPath={fileHandler.currentPath}
                onSelectFile={fileHandler.handleSelectFile}
                isTranslating={translation.isTranslating}
              />
            </aside>
          )}

          {/* Center - Main Editor Area */}
          <div className="workspace-content">
            {json5Quests && <p className="workspace-notice" role="note"><Info size={15} strokeWidth={1.9} className="shrink-0" aria-hidden="true" />Misiones JSON5: descargá los archivos de idioma y copiá su carpeta config a la instancia con Minecraft cerrado.</p>}
            {guideMEPath(fileHandler.currentPath || '') && <p className="workspace-notice" role="note"><Info size={15} strokeWidth={1.9} className="shrink-0" aria-hidden="true" />GuideME: se traducen párrafos, enlaces y tablas. Los títulos, recetas y códigos se conservan para mantener la navegación.</p>}
            {/* Translation Progress (shown when translating or has progress) */}
            {(translation.isTranslating || translation.timing.status !== 'idle' || Object.values(visibleFileStatuses).some(s => s === 'translated' || s === 'skipped' || s === 'error')) && !batch.batchMode && !isInspecting && (
              <TranslationProgress
                isTranslating={translation.isTranslating}
                currentFile={fileHandler.currentPath}
                fileStatuses={visibleFileStatuses}
                totalFiles={fileHandler.filesInJar.length}
                timing={translation.timing}
                onEmergencyDownload={handleEmergencyDownload}
              />
            )}

            {/* Editor / Batch Progress */}
            <Card className="workspace-editor-card flex-1 flex flex-col p-0 overflow-hidden min-h-0">
              {batch.batchMode ? (
                <BatchProgress
                  files={batch.batchFiles}
                  status={batch.batchStatus}
                  onPause={batch.handlePauseBatch}
                  onResume={batch.handleResumeBatch}
                  onStop={batch.handleStopBatch}
                  onClear={batch.handleClearBatch}
                  onTranslate={batch.handleBatchTranslate}
                  onDownloadAll={batch.handleDownloadAll}
                  onReexportCached={batch.handleReexportCached}
                  onExportProgress={batch.handleExportProgress}
                  onImportProgress={batch.handleImportProgress}
                  reuseExisting={batch.reuseExisting}
                  onReuseExisting={batch.setReuseExisting}
                  minecraftVersion={batch.minecraftVersion}
                  onMinecraftVersion={batch.setMinecraftVersion}
                />
              ) : fileHandler.filesInJar.length > 0 ? (
                <Editor
                  filesInJar={fileHandler.filesInJar}
                  currentPath={fileHandler.currentPath}
                  onSelectFile={fileHandler.handleSelectFile}
                  fileContent={fileHandler.fileContent}
                  translation={translation.translation}
                  onTranslate={onTranslate}
                  onTranslateAll={onTranslateAll}
                  isTranslating={translation.isTranslating}
                  onDownload={handleDownload}
                  translationStatus={translation.translationStatus}
                  onPause={translation.handlePauseTranslation}
                  onResume={translation.handleResumeTranslation}
                  onStop={translation.handleStopTranslation}
                  fileStatuses={visibleFileStatuses}
                  chunkProgress={translation.chunkProgress}
                  canTranslate={Boolean(ai.selectedModel)}
                />
              ) : (
                <div className="workspace-empty">
                  <span className="workspace-eyebrow"><Sparkles size={11} strokeWidth={2} aria-hidden="true" />TRADUCÍ TU PRÓXIMO MOD</span>
                  <h2>Del archivo original a tu idioma.</h2>
                  <p>Importá un mod o un paquete. Elegí el proveedor, traducí y exportá desde un mismo lugar.</p>
                  <FileUploader
                    files={batch.batchMode ? batch.batchFiles : fileHandler.files}
                    onFileChange={(e) => fileHandler.handleFile(e, batch.setBatchMode, batch.setBatchFiles)}
                    onFolderChange={(fileList) => fileHandler.handleFolder(fileList)}
                    title="Subí un mod, un modpack o un JSON de idioma"
                    subtitle="JAR, ZIP, MRPACK o JSON. Para misiones JSON5, seleccioná la carpeta del modpack o un ZIP."
                  />
                  <div className="workspace-capabilities" aria-label="Formatos compatibles">
                    <div className="capability-pill">
                      <FileCode2 size={20} strokeWidth={1.75} className="text-purple-400 shrink-0" aria-hidden="true" />
                      <div>
                        <strong>Mods y packs</strong>
                        <span>JAR, ZIP y JSON</span>
                      </div>
                    </div>
                    <div className="capability-pill">
                      <BookOpen size={20} strokeWidth={1.75} className="text-indigo-300 shrink-0" aria-hidden="true" />
                      <div>
                        <strong>Libros y guías</strong>
                        <span>Patchouli y GuideME</span>
                      </div>
                    </div>
                    <div className="capability-pill">
                      <ListChecks size={20} strokeWidth={1.75} className="text-cyan-300 shrink-0" aria-hidden="true" />
                      <div>
                        <strong>Misiones FTB</strong>
                        <span>SNBT y JSON5</span>
                      </div>
                    </div>
                    <div className="capability-pill">
                      <ShieldCheck size={20} strokeWidth={1.75} className="text-cyan-400 shrink-0" aria-hidden="true" />
                      <div>
                        <strong>Listo para Prism</strong>
                        <span>Respaldo guiado</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </Card>
          </div>

        </main>
        <LogConsole logs={logs} context={diagnosticContextRef.current} onClear={() => { eventCountRef.current = 0; setLogs([]); }} onOpenChange={setDiagnosticsOpen} />
        <BetaInfo version={APP_VERSION} onClearKeys={ai.clearAllApiKeys} asmEnabled={ASM_ENABLED} />
      </div>
    </>
  );
}

export default App;
