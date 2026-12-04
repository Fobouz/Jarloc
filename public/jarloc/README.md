# Cliente incluido para la instalación en Prism

Copyright (c) 2026 Fobouz. Los cuatro clientes se distribuyen bajo MIT;
el texto completo acompaña las descargas en [LICENSE.txt](LICENSE.txt).
Los JAR conservan sus hashes ya comprobados: esta incorporación añade
un aviso externo y no modifica los binarios.

`Jarloc-forge-1.0.0.jar` se recompiló desde `jarloc-client-mod/forge` de este repositorio con Java 17 y Gradle 8.8 el 16 de octubre de 2026. Corrige las colisiones de traducciones dinámicas y las entradas obsoletas tras recargar recursos retirando las memoizaciones por clave; cada consulta usa el texto resuelto actual. Los metadatos del mod declaran licencia MIT.

SHA-256: `688c3e15ebdc1b8f2148754dca1ef50fabcc17ad9c1d3d7bd03dfb7cb29cdc38`.

Esta revisión incorpora el inspector opcional de candidatos de misiones y claves ausentes, desactivado por defecto, para Forge 1.20.1 y el límite independiente de claves ausentes. La prueba con este JAR en AstroCraft y la regresión de saturación se documentan en `docs/inspector-guard-ui-2026-10-16.md`. Las pruebas anteriores del inspector están en `docs/game-text-inspector-2026-10-16.md`.

La revisión previa, SHA-256 `5572c61450f665bf6ff2c6310efcb370229c435661909820dd3ddae3a9526367`, se comprobó dentro de Minecraft 1.20.1 / Forge 47.4.20 con FTB Quests 2001.4.22, en una instancia aislada: dos fallbacks diferentes para una misma clave, búsqueda fallida seguida de otro texto traducible, recarga real F3+T y guardado/reapertura del mundo. Ver `docs/forge-cache-validation-2026-10-15.md` para el alcance y las limitaciones.

El binario anterior (SHA-256 `af6ca0f1f6f24b50aca780ce6486beecb3554a4e602ef351c32e56ec11e6779f`) se había comprobado en Forge 47.4.10 / FTB Quests 2001.4.22 y en Island Adventure con Forge 47.4.20 / FTB Quests 2001.4.18. Esas comprobaciones históricas no equivalen a repetir los packs completos con este nuevo binario.

Para reconstruir: `gradle -p jarloc-client-mod :forge:build -PjarlocLoader=forge` usando Gradle 8.8. Al actualizar el cliente, comprobarlo dentro del juego y actualizar el hash en `src/core/prism/install.js` junto con este archivo.

## Fabric 1.20.1

`Jarloc-fabric-1.20.1-1.0.0.jar` se recompiló el 16 de octubre de 2026 con Java 17 y Gradle 8.8 desde el módulo `fabric`. Incorpora el inspector local opcional. SHA-256: `b62fd578c84a599222655f42ddeeaffb08ffec6627974b62f67f73524ef8763f`.

El inspector previo a la protección contra saturación se probó en Moonbeam Minecraft 1.0.6 con Fabric Loader 0.14.24 y FTB Quests 2001.1.7: captura y exportación de candidatos de misiones, clave ausente de control y recarga F3+T. Se conservaron las definiciones, el progreso, el diccionario y los otros 114 JAR. Esas pruebas dentro del juego corresponden al hash documentado en `docs/fabric-inspector-2026-10-16.md`. Este JAR incorpora además el límite de claves ausentes y pasó la prueba Java de 30.000 consultas. Después se comprobó este binario dentro de Moonbeam: misiones, progreso y exportación del inspector, con los archivos originales conservados. Ver `docs/fabric-roundtrip-2026-10-16.md` y `docs/inspector-guard-ui-2026-10-16.md`.

Para reconstruir: `gradle -p jarloc-client-mod :fabric:build '-PjarlocLoader=fabric'` con Java 17. No usar el cliente Forge en una instancia Fabric.

## Fabric 1.21.1

`Jarloc-fabric-1.21.1-1.0.0.jar` se recompiló el 16 de octubre de 2026 con Java 21 y Gradle 8.8. Incorpora el inspector local opcional. Los parámetros exactos de esta revisión están en `docs/fabric-inspector-2026-10-16.md`. SHA-256: `8451b465117c5d6843db1e3b88db24b054903669281b2e44390a2b8eabae248a`.

Una revisión anterior se comprobó con Fabric Loader 0.16.10 y FTB Quests 2101.1.36 en Aviotic Idiocy 1.0.6 ampliado para probar el libro: descripción de misión, tarea, recompensa de diez hamburguesas, libro y recetas, guardado y reingreso. Las pruebas nativas del inspector previo al límite de claves están en `docs/fabric-inspector-2026-10-16.md`. Este JAR incorpora ese límite y pasó la prueba Java de 30.000 consultas. Después se comprobó este binario en Aviotic con captura real, instalación de una frase de control y reinicio, conservando objetivos, recompensas y progreso. La traducción por API desde la interfaz quedó pendiente por HTTP 429. Ver `docs/fabric-roundtrip-2026-10-16.md` y `docs/inspector-guard-ui-2026-10-16.md`. El instalador guiado requiere Loader >=0.16.10 y esa versión de FTB Quests. Los detalles históricos están en `docs/fabric-validation-2026-10-15.md`.

## NeoForge 1.21.1

`Jarloc-neoforge-1.21.1-1.0.0.jar` se recompiló el 16 de octubre de 2026 con Java 21, Gradle 8.8 y ModDevGradle 2.0.148 contra NeoForge 21.1.200. Incorpora el inspector opcional y limita las claves ausentes para que no ocupen el presupuesto de las misiones. SHA-256: `59adaeb49d4c691e078b87007cf9c4d525ff6cb4d681d55c861701ef8992d455`.

La revisión anterior se comprobó con Stellar Roots 2, NeoForge 21.1.200 y FTB Quests 2101.1.36: tres misiones originales completadas, cuatro filetes y once puntos de XP reclamados, progreso e inventario conservados al reiniciar. Se probó una muestra controlada de exportación Patchouli de Industrial Foregoing con receta y enlace intactos. Los detalles históricos y la corrección sobre la libreta de Ars están en `docs/neoforge-validation-2026-10-15.md`. La validación del inspector actual se documenta en `docs/neoforge-inspector-2026-10-16.md`.

El instalador admite únicamente esa combinación NeoForge/FTB comprobada. No usar el cliente Forge ni el Fabric en esa instancia. Para reconstruir: `gradle -p jarloc-client-mod :neoforge:build -PjarlocLoader=neoforge -Pjava_version=21` con Java 21.
