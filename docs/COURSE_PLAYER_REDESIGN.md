# Rediseño del reproductor del estudiante

## Auditoría

- `scripts.html` compone el curso, las actividades, el botón de completar y la navegación secuencial. La finalización sigue confirmándose con el servidor antes de habilitar «Siguiente».
- `course_focus.html` añade progreso, temario, posición restaurada y saldo de monedas. Las recompensas siguen viniendo de `/api/learning/me`.
- `html_viewer.html` mantiene el iframe original, su relación de aspecto, el sandbox y el modo inmersivo al cambiar de lección.
- `resource_viewer.html` gestiona documentos, imágenes, video, fallos, reintentos y tiempos de espera.
- `tutor_lite.html` aporta ayuda contextual con contenido guardado del curso y, cuando está habilitado, respuestas de IA.
- Foros y evaluaciones se cargan con los servicios existentes y conservan sus reglas de desbloqueo y calificación.

## Cambios

- Una barra superior compacta sustituye las navegaciones repetidas. El encabezado muestra curso, módulo, pasos y porcentaje real.
- El temario usa módulos desplegables, estados reales e iconos SVG locales de Lucide. Se abre como panel en móvil.
- El contenido ocupa el ancho disponible y se eliminaron las tarjetas de resumen duplicadas. Se conservan materiales de apoyo y notas locales.
- La navegación inferior refleja el estado real. En móvil, «Siguiente» permanece dentro del ancho visible.
- El tutor se abre como panel lateral junto al material en escritorio y como panel adaptable sobre el contenido en móvil, dejando visibles los controles inferiores.
- Las cargas de documentos, foros y evaluaciones muestran indicadores contextualizados. Los errores de foro y evaluación ofrecen reintento.
- La confirmación de un paso guardado es compacta; la acreditación de monedas se muestra brevemente solo tras detectar un aumento real del saldo.

## Verificación y límites

- Pruebas del visor en 1366 y 390 px: navegación, iframe conservado, modo inmersivo, pantalla completa, recursos Office e imagen, errores, reintentos, temario, tutor y botón «Siguiente» bloqueado cuando corresponde.
- Pruebas locales de persistencia: avance, evaluación, certificado y recompensas sin duplicación.
- Compilación, iconos, interfaz general de estudiante y administración comprobadas.
- Las capturas se hicieron con datos sintéticos. No se inició sesión como estudiante real ni se verificaron materiales Genially externos o Railway en producción.
- El cambio queda en una rama de revisión; no se despliega a producción.
