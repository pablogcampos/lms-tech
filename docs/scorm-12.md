# SCORM 1.2 en Techcenter+ Learning

## Alcance implementado

El editor ofrece **Paquete SCORM** como tipo adicional de paso. El ZIP se transmite en fragmentos de 6 MiB, se valida con `imsmanifest.xml` y se procesa en segundo plano. Se conserva la versión anterior hasta que el reemplazo está listo. Solo un paquete validado permite publicar el paso.

El reproductor usa `scorm-again` 3.7.2 para la API síncrona SCORM 1.2. El contenido se ejecuta en un iframe con origen opaco (`sandbox="allow-scripts"`), sin acceso a la sesión ni al almacenamiento local del LMS. El adaptador se inyecta en la respuesta HTML, sin modificar el ZIP. Los archivos se sirven mediante un token de sesión limitado a dos horas. El commit confirma la escritura antes de responder a la API.

Cada intento real guarda CMI, estado, nota y tiempo. El paso académico se marca completado solo después de un commit que satisface el criterio configurado. La vista previa usa el mismo contenido y adaptador, pero no crea intentos ni progreso. El botón normal de completar rechaza pasos SCORM.

## Puesta en marcha

1. Aplicar `migrations/021_scorm_12.sql` en la base Supabase tras respaldo. Es una migración aditiva salvo la sustitución del `CHECK` de tipos de contenido para incorporar `SCORM`.
2. Confirmar que el bucket privado `lms-scorm` existe y que la clave del servidor tiene acceso. No abrir acceso público al bucket.
3. Configurar espacio temporal en Railway para dos copias del ZIP durante la unión de fragmentos: al menos 1 GiB para el límite inicial de 500 MiB, más margen para otros trabajos. El almacenamiento temporal debe ser persistente o la aplicación debe ejecutarse en una sola réplica; los fragmentos se pierden si se reemplaza la instancia antes de finalizar.
4. Confirmar en Supabase que el límite global por objeto permite el archivo interno más grande. El valor inicial de `SCORM_MAX_ENTRY_MB` es 64; el paquete piloto tiene archivos internos menores de 6 MiB.
5. Configurar opcionalmente `SCORM_MAX_ZIP_MB`, `SCORM_MAX_UNPACKED_MB` y `SCORM_MAX_ENTRY_MB`. Reiniciar el servidor después de cambiarlos.
6. Subir el ZIP, esperar el estado **Listo**, abrir la vista previa y publicar el paso.

## Validación local realizada

- ZIP piloto: 132,285,389 bytes comprimidos, 144,917,102 bytes descomprimidos, 463 archivos, SCORM 1.2, SCO `resource_1`, inicio `genially.html`.
- El contenido declara 8 preguntas y finalización por 100 % de preguntas contestadas.
- Importación completa local y carga fragmentada con un ZIP de prueba.
- Vista previa visual del Genially real en Edge: portada, animaciones y 193/194 imágenes cargadas. La imagen restante es una miniatura de un servicio externo bloqueada por la política de aislamiento.
- Reproductor estudiantil visible en escritorio y móvil; modo inmersivo conserva el iframe.
- `LMSSetValue` y `LMSCommit` síncronos devolvieron éxito; estado completado persistió. Se verificaron reanudación, datos suspendidos, dos intentos, tiempo sin duplicación en commits repetidos, aislamiento de vista previa, separación de dos estudiantes y rechazo de completar manualmente. La reapertura de un intento aprobado ya no degrada su resultado cuando Genially vuelve a emitir «incomplete».
- Pasaron las pruebas existentes de flujo académico local, recursos, vista previa de cursos y UI de aprendizaje.

## Límites pendientes de comprobar o ampliar

- No se respondió visualmente el cuestionario completo de ocho preguntas. Su calificación y finalización reales dentro de Genially deben verificarse antes de producción.
- No se ejecutó la migración ni la carga del paquete en Supabase/Railway; los límites reales de red, memoria, almacenamiento y tiempo de procesamiento siguen sin verificar.
- El importador lanza el primer SCO de la organización predeterminada. Los paquetes con varios SCO requieren navegación y persistencia adicional por recurso.
- Los fragmentos temporales resisten reintentos y reinicios mientras la instancia conserve su disco; no son compartidos entre réplicas ni sobreviven a un despliegue que reemplace el disco. Para alta disponibilidad se requiere almacenamiento temporal compartido.
- Un archivo interno mayor que `SCORM_MAX_ENTRY_MB` se rechaza para limitar memoria del servidor. Para videos mayores se requiere carga y proxy por streaming.
- El tiempo se acumula por sesión; escrituras simultáneas desde varias pestañas del mismo intento deben serializarse en base de datos antes de habilitar esa modalidad.
- El contenido estático puede referenciar recursos externos; la política actual los bloquea salvo el propio LMS. Esas referencias necesitan revisión específica del paquete.

## Reversión

Revertir el commit de esta rama deshabilita el reproductor y los controles sin eliminar los paquetes ni los resultados. Conservar `scorm_packages`, `scorm_attempts`, `scorm_sessions` y el bucket hasta hacer una copia y resolver los intentos históricos. No borrar los archivos de versiones usadas por estudiantes.
