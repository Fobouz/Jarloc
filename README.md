<div align="center">
  <img src=".github/assets/logo-cube.png" alt="JarLoc Core" width="88" height="88" />
  <h1>JarLoc Core</h1>
  <p>
    <strong>Traductor web para mods, libros y misiones de Minecraft.</strong><br />
    Procesamiento de archivos en el navegador · BYOK (Gemini, Groq, DeepSeek, OpenRouter gratis y servidores locales) · Open Source (MPL-2.0 / MIT)
  </p>
  <p>
    <a href="https://jarloc.vercel.app/"><strong>Probar beta en Vercel</strong></a> ·
    <a href="https://github.com/Fobouz/Jarloc/issues">Reportar un problema</a> ·
    <a href="PRIVACY.md">Privacidad</a> ·
    <a href="#english-quick-start">English quick start</a>
  </p>
</div>

<p align="center">
  <img src=".github/assets/preview-home.png" alt="Interfaz principal de JarLoc Core" width="100%" />
</p>

> **Estado: beta pública (`1.2`).** JarLoc conserva la estructura técnica necesaria para que Minecraft cargue tus traducciones, pero no garantiza traducciones perfectas ni compatibilidad con todos los formatos de todos los modpacks. Hacé siempre una copia de seguridad y probá primero en una instancia aislada.

<details>
<summary><strong>Ver vista del editor y traducción en curso</strong></summary>
<br />
<img src=".github/assets/preview-editor.png" alt="Editor lado a lado y progreso de traducción en JarLoc Core" width="100%" />
</details>

---

## Qué incluye JarLoc

- **Procesamiento de archivos en el navegador (BYOK):** los archivos se procesan en el navegador, sin backend ni cuentas. Si elegís un proveedor externo (**Gemini**, **Groq**, **DeepSeek** u **OpenRouter** restringido en código a modelos gratuitos), solo se le envían los textos seleccionados para traducir; también admite servidores locales como **Hy-MT2** experimental.
- **Formatos del ecosistema Minecraft:**
  - **Mods y packs:** `.jar`, `.zip`, `.mrpack` y archivos de idioma `.json` / `.lang` independientes.
  - **Libros y guías:** **Patchouli** y **GuideME** (conservando títulos técnicos, recetas y marcado).
  - **Misiones:** **FTB Quests** (SNBT clásico y tablas de idioma **JSON5** nativas).
- **Protección estricta de integridad:** valida claves, tipos, saltos de línea, variables (`%s`, `%1$s`, `{0}`), códigos de formato (`§`) y macros antes de aceptar una traducción; bloquea JSON con claves duplicadas.
- **Lotes resilientes y enrutamiento multi-API:** ritmo adaptativo por proveedor, rotación inteligente cuando conectás 2 o más APIs, failover automático ante `429`/`503` o salidas dañadas, pausa/reanudación y progreso guardado en **IndexedDB** (con copia JSON portátil).
- **Memoria de traducciones:** reutiliza textos compatibles entre versiones de un mismo mod tras comprobar texto origen, idioma, recurso, formato y variables.
- **Inspección de modpacks (solo lectura):** revisá qué recursos reconoce JarLoc en una carpeta instalada o `.mrpack` sin modificar archivos ni iniciar traducciones.
- **Instalación guiada para Prism Launcher:** comprueba el cargador y las versiones compatibles, crea copias de seguridad automáticas e instala el paquete de recursos o los archivos de misiones.

---

## Cómo funciona

1. **Respaldá tu modpack** y cargá uno o varios `.jar`, `.zip`, `.mrpack`, `.json` o la carpeta instalada.
2. **Conectá tu proveedor de IA** y elegí el idioma de destino. Las claves nuevas permanecen solo en memoria durante la sesión; recordarlas en `localStorage` es opcional por proveedor. Los límites de cuota y posibles cargos dependen del proveedor elegido.
3. **Traducí y revisá el resultado** archivo por archivo o en lote, con consola de diagnóstico local y exportación redactada.
4. **Exportá o instalá en Prism:** descargá el resource pack / mod / misiones o usá el asistente **Preparar traducción para Prism** para instalar con respaldo.

> Leé [PRIVACY.md](PRIVACY.md) antes de traducir material privado. **Hy-MT2** y el **inspector de textos en juego** son funciones experimentales; Hy-MT2 requiere un servidor local ejecutado por el usuario.

---

## Compatibilidad comprobada (alcance acotado)

| Cliente / Loader | Minecraft | Dependencias de misiones ensayadas |
|---|---|---|
| **Forge** | `1.20.1` | Forge `47.4.10` / `47.4.20` · FTB Quests `2001.4.18` / `2001.4.22` |
| **Fabric** | `1.20.1` | Loader `0.14.24` · FTB Quests `2001.1.7` |
| **Fabric** | `1.21.1` | Loader `0.16.10` · FTB Quests `2101.1.36` |
| **NeoForge** | `1.21.1` | NeoForge `21.1.200` · FTB Quests `2101.1.36` |

Son muestras concretas ensayadas, no una certificación universal de todo modpack, misión o versión de Minecraft. No intercambies JAR clientes entre cargadores. Priorizá un navegador de escritorio basado en **Chromium** (Chrome / Edge).

---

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

- `npm run build:beta` genera el artefacto público de beta en `dist-beta/` (sin CheerpJ ni JARs de ASM).
- `npm run verify:beta` valida el artefacto generado, los avisos de licencias, los hashes de los clientes y verifica ausencia de secretos o rutas personales.
- `npm test` corre la suite pública de pruebas unitarias e integración; `npm run lint` ejecuta ESLint; `.github/workflows/validate.yml` corre toda la validación en CI.
- `npm run dev` sirve para desarrollar el frontend; para revisar el artefacto público exacto y las descargas de clientes usá `npm run build:beta` + `npm run preview`.

---

## Clientes de Minecraft (`jarloc-client-mod/`)

Las fuentes de los clientes opcionales están en `jarloc-client-mod/` (requieren Gradle 8.8 y Java 17 para `1.20.1` o Java 21 para `1.21.1`):

```text
gradle -p jarloc-client-mod :forge:build -PjarlocLoader=forge
gradle -p jarloc-client-mod :fabric:build -PjarlocLoader=fabric
gradle -p jarloc-client-mod :fabric:build -PjarlocLoader=fabric -Pminecraft_version=1.21.1 -Pyarn_mappings=1.21.1+build.3 -Ploader_version=0.16.10 -Pfabric_version=0.102.1+1.21.1 -Pjava_version=21
gradle -p jarloc-client-mod :neoforge:build -PjarlocLoader=neoforge -Pjava_version=21
```

Los hashes publicados están fijados en `src/core/prism/install.js` y documentados en `public/jarloc/README.md`.

---

## Licencias, privacidad y seguridad

- **Aplicación web propia:** [MPL-2.0](LICENSE) (ver alcance y excepciones en [LICENSING.md](LICENSING.md)).
- **Clientes de Minecraft** (`jarloc-client-mod/` y `public/jarloc/`): **MIT**.
- **Componentes y avisos de terceros:** [COMPONENTS.md](COMPONENTS.md), `THIRD_PARTY_NOTICES.txt`, `licenses/npm-runtime.json` y `public/asm/LICENSE.txt` (ASM 9.7 bajo BSD-3-Clause).
- **Seguridad y privacidad:** [SECURITY_REVIEW.md](SECURITY_REVIEW.md) · [PRIVACY.md](PRIVACY.md).

JarLoc no está afiliado a Mojang ni a Microsoft. Al reportar errores en [Issues](https://github.com/Fobouz/Jarloc/issues), revisá y quitá claves API o datos personales antes de compartir registros, e indicá navegador, versión de Minecraft, cargador y pasos para reproducir.

[Apoyar el proyecto en Ko-fi](https://ko-fi.com/fouboz).

---

## English quick start

**JarLoc Core** (`1.2` public beta — [live demo](https://jarloc.vercel.app/)) is a browser-based tool for translating Minecraft mod language files, supported books (**Patchouli**, **GuideME**), and **FTB Quests** (SNBT / JSON5) using BYOK AI providers (**Gemini**, **Groq**, **DeepSeek**, free **OpenRouter** models, or a user-hosted experimental **Hy-MT2** server). Always back up your modpack and test in an isolated instance.

- **Key capabilities:** In-browser file processing, strict placeholder/format integrity checks, multi-API smart routing & failover, persistent IndexedDB batch checkpoints, translation memory, read-only modpack content inspection, and guided Prism Launcher installation with backups.
- **Run & verify locally (Node.js 24):** `npm ci && npm test && npm run lint && npm run build:beta && npm run verify:beta && npm run preview`
- **Privacy:** Files are processed in your browser; if you use an external provider, only the selected texts to translate are sent to it. API keys remain session-only by default unless you opt in to browser storage. See [PRIVACY.md](PRIVACY.md).
- **Licenses:** Web app code is under **MPL-2.0** ([LICENSING.md](LICENSING.md)); Minecraft client mods are **MIT**; third-party notices live in `THIRD_PARTY_NOTICES.txt`, `licenses/npm-runtime.json`, and [COMPONENTS.md](COMPONENTS.md).
