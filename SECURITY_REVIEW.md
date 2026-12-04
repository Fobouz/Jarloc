# Revisión de seguridad de dependencias — 23 de octubre de 2026

Estado: **alertas corregidas en el lockfile actual; publicación todavía pendiente**.

## Corrección realizada

Una auditoría en línea posterior a la actualización reportó **cero alertas**.
YAML pasó de 2.8.2 a 2.9.1; Vite de 7.2.4 a 7.3.7; PostCSS de 8.5.6 a 8.5.31.
Se usó `npm audit fix --ignore-scripts`, sin `--force`, y se elevaron los mínimos
compatibles de esos tres paquetes en package.json y el lockfile.

Npm cambió 42 paquetes instalados y añadió uno. El lockfile registra además
las variantes opcionales para otras plataformas; en total hay 92 entradas cuya
versión cambió o se añadió. No se actualizaron los clientes Java ni los JAR.

La regresión utiliza la biblioteca real: con 5.000 niveles de anidamiento,
YAML 2.8.2 lanza RangeError; 2.9.1 devuelve un diagnóstico RESOURCE_EXHAUSTION.
También se comprueban documentos ordinarios y el rechazo de YAML inválido.
La suite de 271 pruebas pasó en Node 24.19.0 y en el runtime Node 26 local.

El workflow incorpora `npm audit --audit-level=moderate`; no se ejecutó GitHub
Actions ni se publicó nada desde esta ronda. Los avisos de ejecución se
regeneraron para el lockfile corregido. Las copias locales anteriores con las
versiones alertadas quedan superadas y no deben usarse como candidato actual.

Cero alertas no equivale a una auditoría completa ni garantiza ausencia de
fallos. Quedan por cerrar el contacto público y las pruebas desde un dominio
remoto. Las pruebas de navegador y de la oferta de fuentes se documentan en
el informe de validación de esta corrección.

## Hallazgo inicial, antes de corregir

Una instalación independiente de la copia de fuentes pasó la compilación de
beta, la verificación de archivos y lint, pero `npm audit` reportó 17 entradas:
12 altas, 4 moderadas y 1 baja; ninguna crítica. Esto cuenta paquetes alertados,
no ataques observados ni vulnerabilidades demostradas en el flujo de JarLoc.

| Ámbito según lockfile | Paquetes alertados |
|---|---|
| Ejecución | yaml 2.8.2 — moderada |
| Desarrollo/compilación | @babel/core, @humanfs/node, ajv, baseline-browser-mapping, brace-expansion, browserslist, flatted, js-yaml, minimatch, nanoid, picomatch, postcss, rollup, source-map-js, vite, zod |

El lector propio `src/core/parsers/yamlParser.js` llama a `YAML.parse` y captura
excepciones; no se demostró una terminación del proceso de JarLoc. Aun así,
capturar una excepción no elimina los riesgos de procesar entradas patológicas.
El aviso de YAML afecta a versiones 2.x anteriores a 2.8.3 y describe agotamiento
de pila con colecciones profundamente anidadas:
https://github.com/advisories/GHSA-48c2-rrv3-qjmp.

Las otras 16 entradas están marcadas como dependencias de desarrollo en el
lockfile. No deben presentarse como 16 fallos del juego ni como 16 exploits del
bundle estático. Varias afectan a servidores de desarrollo, herramientas de
compilación o procesamiento de archivos no confiables. Por ejemplo:
https://github.com/advisories/GHSA-4w7w-66w2-5vf9.

## Alcance de la corrección y validación

1. Actualizar YAML a una versión corregida dentro de su línea compatible y
   comprobar lectura, escritura y errores en YAML normal y profundamente anidado.
2. Resolver las alertas de herramientas con actualizaciones compatibles,
   revisando el diff del lockfile; no aplicar `npm audit fix --force`.
3. Repetir auditoría, pruebas de extracción/exportación, claves/recuperación,
   builds y lint; regenerar avisos y la copia de fuentes para ese lockfile.
4. Revisar cualquier alerta restante por alcance real antes de autorizar el
   lanzamiento. Cero alertas tampoco equivale a una auditoría completa.

El listado anterior describe el alcance acordado para cerrar el hallazgo.
Las versiones, resultados y límites actuales se registran arriba; el hallazgo
original se conserva como historial. No se publicó nada.
