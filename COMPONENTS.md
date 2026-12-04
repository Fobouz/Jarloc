# Componentes y procedencia del candidato

## Aplicación web

Código propio: MPL-2.0, Fobouz. El código fuente correspondiente debe ofrecerse
a los destinatarios del JavaScript compilado. La copia de revisión no publica
el repositorio privado ni su historial.

`licenses/npm-runtime.json` enumera las dependencias npm de ejecución, sus
versiones, integridad del registro y hashes de avisos. Los textos se conservan
en `THIRD_PARTY_NOTICES.txt`. El conjunto es conservador: no todos esos módulos
necesariamente terminan en el bundle.

No es un inventario de todas las herramientas de desarrollo ni de todas las
dependencias Gradle. Estas herramientas se obtienen por sus gestores, bajo sus
propias licencias; no se redistribuyen aquí sus instalaciones ni sus cachés.

## Clientes Minecraft

Los cuatro JAR de `public/jarloc/` son clientes propios y conservan MIT. Sus
fuentes se incluyen en `jarloc-client-mod/`; los avisos completos están en
`public/jarloc/LICENSE.txt` y `jarloc-client-mod/LICENSE`.

La inspección ZIP del 23 de octubre de 2026 encontró únicamente clases bajo
`com/fobouz/jarloc`, metadata y recursos. No encontró JAR anidados ni clases de
Gson, Minecraft, Fabric, Forge, NeoForge o Mixin empaquetadas dentro. Esto no es
una auditoría de procedencia línea por línea del código.

Se conservan los binarios y hashes probados. La licencia se entrega al lado
de las descargas; no se modificaron los JAR para insertar avisos nuevos.
Las dependencias del juego se obtienen por separado y mantienen sus licencias.

## Motor experimental

ASM 9.7 tiene licencia BSD-3-Clause. Su manifiesto conserva origen Maven
Central, tamaño y SHA-256; su aviso está en `public/asm/LICENSE.txt`.
La beta no incluye sus JAR ni carga CheerpJ. La oferta de fuentes conserva
el código experimental y una herramienta para descargar ASM verificando hashes.

CheerpJ es un servicio/runtime de Leaning Technologies, no un componente propio
relicenciado bajo MPL. El build habitual mantiene su carga remota y requiere
revisar sus condiciones y créditos antes de publicarlo; esta preparación no
autoriza autoalojar ni redistribuir ese runtime.

Fuentes: https://asm.ow2.io/license.html y https://cheerpj.com/docs/licensing.

## Activos

Fobouz confirmó el 23 de octubre de 2026 que el logo actual es propio o cuenta
con permiso para publicarlo con la aplicación. Esta confirmación no extiende
MPL al logo ni concede permisos de marca a terceros. No se infiere la identidad
del diseñador ni una licencia que no haya sido proporcionada.

Los SVG iniciales de React/Vite no usados por la aplicación se excluyen de la
copia pública de revisión. No se eliminan del repositorio privado.

## Exclusiones

No se incluyen claves, archivos de entorno, historial Git, mundos de prueba,
modpacks, fixtures o benchmarks de terceros, capturas con cuentas, documentos
personales, ni configuración privada de agentes. El escaneo por patrones es
una barrera adicional; no garantiza detectar todos los secretos posibles.
