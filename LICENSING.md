# Licencias de JarLoc

Copyright (c) 2026 Fobouz.

El código propio de la aplicación web en `src/`, las herramientas propias en
`scripts/`, las pruebas propias en `tests/` y los archivos de configuración
propios de la raíz se ofrecen bajo Mozilla Public License 2.0 (MPL-2.0), salvo
los componentes que indiquen otra licencia. El texto íntegro está en [LICENSE](LICENSE).

This Source Code Form is subject to the terms of the Mozilla Public
License, v. 2.0. If a copy of the MPL was not distributed with this
file, You can obtain one at https://mozilla.org/MPL/2.0/.

## Excepciones y materiales de terceros

- `jarloc-client-mod/` y los clientes compilados en `public/jarloc/` conservan
  su declaración MIT existente. Esta decisión no los convierte a MPL ni
  revoca permisos ya concedidos. Su texto MIT acompaña los JAR en
  `public/jarloc/LICENSE.txt` y las fuentes en `jarloc-client-mod/LICENSE`.
- Las dependencias npm, ASM, CheerpJ y las herramientas externas mantienen
  sus propias licencias y condiciones. La licencia raíz no las sustituye.
  ASM conserva su aviso en `public/asm/LICENSE.txt`.
  Los avisos de los paquetes npm de ejecución están en
  `THIRD_PARTY_NOTICES.txt`, con versiones y procedencia en
  `licenses/npm-runtime.json`.
- Mods, modpacks, libros, traducciones de terceros, muestras, benchmarks y
  capturas conservan los derechos de sus respectivos titulares. Su presencia
  en el repositorio no concede automáticamente permisos de redistribución.
- La licencia del código no concede por sí sola derechos sobre nombres,
  marcas ni logos. Tampoco concede acceso a claves o cuentas de proveedores.

## Qué exige publicar una versión

Al distribuir el código cubierto y sus modificaciones, hay que mantener los
avisos y ofrecerlo bajo MPL 2.0. Al distribuir una compilación, hay que indicar
cómo obtener el código fuente correspondiente. Esto incluye el JavaScript
minificado que se entrega a los navegadores: publicar únicamente la web no
evita esta obligación.

El candidato actual es local y el repositorio sigue privado. Antes de publicar
hay que habilitar una forma accesible de obtener el código de esa versión,
completar los avisos de terceros y revisar los materiales redistribuidos.
Este documento no afirma que esa revisión esté terminada.

## Explicación sencilla

- Cualquiera puede usar JarLoc, modificarlo y cobrar por una versión o servicio.
- Quien distribuya cambios en los archivos cubiertos debe ofrecer el código
  de esos archivos bajo MPL; no tiene que enviar un pull request a Fobouz.
- Archivos nuevos independientes que no contengan código MPL pueden tener
  otra licencia. Copiar código MPL a otro archivo no elimina sus obligaciones.
- Los cambios usados solo en privado no tienen que publicarse. Un servidor
  que no entrega el código a sus usuarios no queda obligado solo por prestar
  un servicio; el código de la web que sí llega al navegador se distribuye.
- Fobouz conserva sus derechos sobre sus aportes. Otros colaboradores
  conservan los suyos; la licencia no transfiere la propiedad del proyecto.
- MPL no prohíbe las copias comerciales ni garantiza que todos los forks
  contribuyan al repositorio original.

La explicación es orientativa; prevalece el texto de la licencia.

Fuentes: [texto oficial](https://www.mozilla.org/en-US/MPL/2.0/) y
[preguntas frecuentes de Mozilla](https://www.mozilla.org/en-US/MPL/2.0/FAQ/).
