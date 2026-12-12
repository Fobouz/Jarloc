# Privacidad y almacenamiento de JarLoc

Aviso técnico de preparación de beta, actualizado el 11 de diciembre de 2026. Titular del proyecto: Fobouz. Canal público de reportes y ayuda: https://github.com/Fobouz/Jarloc/issues. Este documento no sustituye los avisos del alojamiento y de los proveedores externos.

## Archivos y solicitudes

JarLoc lee y prepara los archivos seleccionados en el navegador. Por defecto, al solicitar una traducción envía los textos extraídos y las instrucciones necesarias únicamente al proveedor elegido (pudiendo rotar entre modelos compatibles de ese mismo proveedor si uno falla o se satura). Solo puede enviar textos a más de un proveedor externo si el usuario autoriza explícitamente el cambio entre proveedores en Opciones avanzadas. Al elegir Local LLM o Hy-MT2, o al activar el modo estrictamente local, no se emiten peticiones de traducción a APIs externas. Esos textos pueden contener información privada si la incluyen los archivos originales; cuando se usa un proveedor externo, este aplica sus políticas de tratamiento y retención, cuotas y posibles cargos. JarLoc no garantiza una API gratuita ni que un tercero borre sus registros cuando se borren los datos locales.

El servidor de alojamiento recibe las peticiones habituales de apertura y descarga de la web. El build habitual carga CheerpJ desde Leaning Technologies para su motor experimental; el candidato `public-beta` no carga ese motor. Un servidor local, como Hy-MT2, es un servicio ejecutado por el usuario; necesita su propia configuración. No se instala ni se aloja automáticamente.

## Claves

Una clave nueva permanece en memoria durante la página abierta. Solo se guarda en `localStorage` al conectar con «Recordar clave en este navegador al conectar» marcado. Las claves guardadas automáticamente por versiones anteriores se mantienen para evitar su eliminación silenciosa, con una advertencia visible; se pueden dejar de recordar o borrar. Este almacenamiento no es una caja fuerte: scripts con acceso al mismo origen y personas con acceso al perfil del navegador pueden leerlo.

Desmarcar Recordar borra la copia persistida y permite seguir usando la clave de esta sesión. «Borrar clave» limpia la clave del proveedor seleccionado y desconecta su selección de modelos. «Borrar todas las claves de JarLoc», en Privacidad, elimina las claves reconocidas de los cuatro proveedores y el token local de esta sesión. No borra la memoria ni los checkpoints. Los fallos de almacenamiento o borrado se informan; no se presenta un fallo como un borrado completado.

Estas acciones no revocan la clave en el proveedor, no invalidan otras sesiones abiertas ni cancelan una petición ya transmitida. Para revocar una clave debe usarse el panel de su proveedor. El token opcional de Hy-MT2 no se persiste.

## Traducciones y recuperación

La memoria de traducciones y los checkpoints de progreso usan almacenamiento local del navegador por separado. Pueden incluir textos originales y traducidos, idioma, formato e información de los recursos necesarios para recuperar el trabajo. Vaciar la memoria desde Opciones avanzadas no borra el progreso guardado. Borrar todos los datos del sitio desde el navegador elimina también claves, preferencias y trabajos pendientes de ese origen; exportá antes lo que quieras conservar.

Al preparar una instalación para Prism se accede a la carpeta autorizada por el usuario. El instalador valida compatibilidad y realiza las operaciones y respaldos que muestra su flujo. Las descargas o archivos instalados no se eliminan al borrar los datos del sitio.

## Informes

Los diagnósticos se generan en el navegador y solo se descargan cuando el usuario lo pide. Se aplican filtros a los secretos conocidos, pero cualquier informe debe revisarse antes de compartirlo. No incluyas claves API, archivos personales ni modpacks completos en un reporte público. El inspector del cliente captura de forma voluntaria candidatos de misiones y claves ausentes; no lee el chat. Su informe solo se envía a un proveedor al seleccionar textos y solicitar su traducción en JarLoc.
