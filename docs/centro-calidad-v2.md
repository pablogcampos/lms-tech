# Centro de Calidad V2 — entrega de desarrollo

Rama: `feature/centro-calidad-v2`. El LMS, las migraciones académicas y el despliegue permanecen intactos.

## Alcance

- Interfaz propia de Calidad, registro de incidencias, feedbacks, monitoreos y planes de acción.
- Matrices publicadas con versiones inmutables; el monitoreo conserva una copia de los criterios y la calificación.
- Evidencias privadas, historial, relaciones entre registros, Excel, indicadores y ficha operativa del asesor.
- Perfiles adicionales exclusivos del módulo: Jefe de Calidad, Monitor de Calidad y Formador. Monitor se limita a su campaña; Formador solo ve necesidades formativas.
- El flujo original de alertas de Mantra continúa en sus rutas y tablas existentes.

## Puesta en marcha en un entorno de pruebas

1. Crear una copia de seguridad de la base de datos del entorno de pruebas.
2. Aplicar `migrations/20261217_quality_v2.sql` **antes** de activar esta versión del código. La migración agrega únicamente objetos `quality_v2_*`.
3. Compilar y desplegar el código de esta rama en ese entorno de pruebas.
4. Iniciar sesión con un administrador del LMS, entrar a Calidad y configurar los perfiles desde la sección Configuración.
5. Verificar un registro de cada tipo, permisos por campaña, evidencia, exportación e indicadores.

La migración se aplicó y verificó en producción el 17 de diciembre de 2026 con `scripts/quality-v2-migrate.cjs`, antes de publicar el código. Se ejecutó de nuevo para comprobar que es repetible. El comando de predespliegue existente no se modificó.

## Reversión

Volver al commit anterior del código de la rama de despliegue. No eliminar las tablas V2 automáticamente: contienen datos nuevos y la eliminación sería destructiva. La interfaz anterior seguirá usando las tablas `quality_*` existentes. Si una migración debe revertirse, decidirlo con copia de seguridad y revisión de datos del entorno afectado.

## Limitaciones

- No hay relación autorizada y estable entre `quality_advisors` y usuarios académicos. La ficha no muestra progreso ni calificaciones del LMS.
- Las recomendaciones de cursos no asignan formación ni modifican cursos, evaluaciones o progreso.
- No se implementa confirmación de recepción desde el portal del estudiante ni firma del asesor, porque exigiría cambios fuera de Calidad.
- El historial antiguo de alertas se conserva en su modelo original; V2 lo consulta de forma limitada en la ficha, sin reescribirlo.
- Los indicadores con más de 1000 registros en el universo consultado muestran `—` para cálculos en memoria que requieren agregación futura en SQL. Los conteos paginados siguen disponibles.
