# JarLoc

Herramienta web para traducir recursos de mods, libros compatibles (**Patchouli** y **GuideME**) y misiones **FTB Quests** de Minecraft. Construida con React/Vite, procesamiento local en el navegador y soporte **BYOK** (*Bring Your Own Key*) para Gemini, Groq, DeepSeek, OpenRouter (modelos gratuitos) y endpoints locales (Hy-MT2 experimental).

**Estado: beta pública (`1.2`).** Conserva la estructura necesaria para que el juego funcione, pero no garantiza traducciones perfectas ni compatibilidad con todos los formatos de todos los modpacks. Hacé siempre una copia de seguridad y probá primero en una instancia aislada.

## Ejecutar y probar localmente

Requisitos: **Node.js 24** y **npm**.

```bash
npm ci
npm test
npm run lint
npm run build:beta
npm run verify:beta
npm run preview
```

- `npm run build:beta` genera el artefacto público de beta en `dist-beta/` (sin cargar CheerpJ ni incluir los JAR de ASM).
- `npm run verify:beta` valida el artefacto generado, las licencias/avisos de ejecución, los hashes de los clientes y verifica ausencia de secretos o rutas personales.
- `npm test` ejecuta la suite pública de pruebas unitarias e integración; `npm run lint` ejecuta ESLint; `.github/workflows/validate.yml` corre la validación automática completa en CI.
- El servidor `npm run dev` sirve para editar el frontend; para revisar los activos públicos de la beta y la descarga de clientes usá `npm run build:beta` + `npm run preview`.

## Cómo funciona la traducción

1. Conservá una copia de respaldo de tu modpack y seleccioná los `.jar`, `.zip` o JSON independientes que querés traducir.
2. Elegí idioma destino y proveedor de IA. Las claves nuevas quedan solo en memoria durante la sesión; recordarlas en `localStorage` es opcional por proveedor. Los límites de cuota y eventuales cargos dependen del proveedor elegido.
3. Revisá el resumen, descargá el resultado y probalo en una instancia aislada.
4. Para misiones **FTB Quests**, usá el instalador guiado (pensado para Prism Launcher): comprueba dependencias del cliente, realiza respaldos y muestra los archivos que prepara.

Los archivos se procesan en tu navegador y únicamente los textos seleccionados se envían al proveedor de IA elegido. Leé [PRIVACY.md](PRIVACY.md) antes de traducir material privado. **Hy-MT2** requiere un servidor local configurado por el usuario y sigue siendo experimental.

## Compatibilidad comprobada (alcance acotado)

| Cliente / Loader | Minecraft | Dependencias de misiones ensayadas |
|---|---|---|
| Forge | 1.20.1 | Forge 47.4.10 / 47.4.20; FTB Quests 2001.4.18 / 2001.4.22 |
| Fabric | 1.20.1 | Loader 0.14.24; FTB Quests 2001.1.7 |
| Fabric | 1.21.1 | Loader 0.16.10; FTB Quests 2101.1.36 |
| NeoForge | 1.21.1 | NeoForge 21.1.200; FTB Quests 2101.1.36 |

Son muestras concretas ensayadas, no una certificación universal de todo modpack, misión o versión de Minecraft. No intercambies JAR clientes entre cargadores. Priorizá un navegador de escritorio basado en **Chromium** (Chrome / Edge).

## Clientes de Minecraft (`jarloc-client-mod/`)

Las fuentes de los clientes opcionales están en `jarloc-client-mod/` (requieren Gradle 8.8 y Java 17 para 1.20.1 o Java 21 para 1.21.1):

```text
gradle -p jarloc-client-mod :forge:build -PjarlocLoader=forge
gradle -p jarloc-client-mod :fabric:build -PjarlocLoader=fabric
gradle -p jarloc-client-mod :fabric:build -PjarlocLoader=fabric -Pminecraft_version=1.21.1 -Pyarn_mappings=1.21.1+build.3 -Ploader_version=0.16.10 -Pfabric_version=0.102.1+1.21.1 -Pjava_version=21
gradle -p jarloc-client-mod :neoforge:build -PjarlocLoader=neoforge -Pjava_version=21
```

Los hashes publicados están fijados en `src/core/prism/install.js` y documentados en `public/jarloc/README.md`.

## Licencias, privacidad y seguridad

- Aplicación web propia: **[MPL-2.0](LICENSE)** (ver alcance y excepciones en [LICENSING.md](LICENSING.md)).
- Clientes de Minecraft (`jarloc-client-mod/` y `public/jarloc/`): **MIT**.
- Componentes y avisos de terceros: [COMPONENTS.md](COMPONENTS.md), `THIRD_PARTY_NOTICES.txt`, `licenses/npm-runtime.json` y `public/asm/LICENSE.txt` (ASM 9.7 bajo BSD-3-Clause).
- Seguridad de dependencias: [SECURITY_REVIEW.md](SECURITY_REVIEW.md).
- Privacidad: [PRIVACY.md](PRIVACY.md).

JarLoc no está afiliado a Mojang ni a Microsoft. Al reportar errores, revisá y quitá claves API o datos personales antes de compartir registros, e indicá navegador, versión de Minecraft, loader y pasos para reproducir.

[Apoyar el proyecto en Ko-fi](https://ko-fi.com/fouboz).

---

## English quick start

JarLoc (`1.2` beta) is a browser-based tool for translating Minecraft mod language files, supported books (**Patchouli**, **GuideME**), and **FTB Quests** using BYOK AI providers (Gemini, Groq, DeepSeek, free OpenRouter models, or a user-hosted experimental Hy-MT2 server). Always back up your modpack and test in an isolated instance.

- **Setup & verify (Node.js 24):** `npm ci && npm test && npm run lint && npm run build:beta && npm run verify:beta && npm run preview`
- **Privacy:** Files are processed locally in your browser; only selected strings are sent to your chosen AI provider. API keys remain session-only by default unless you opt in to browser storage. See [PRIVACY.md](PRIVACY.md).
- **Licenses:** Web app code is under **MPL-2.0** ([LICENSING.md](LICENSING.md)); Minecraft client mods are **MIT**; third-party notices are in `THIRD_PARTY_NOTICES.txt`, `licenses/npm-runtime.json`, and [COMPONENTS.md](COMPONENTS.md).
