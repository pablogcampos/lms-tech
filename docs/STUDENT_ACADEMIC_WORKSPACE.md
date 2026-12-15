# Espacio académico del estudiante

## Fuentes y cálculos

- `DashboardService.general()` entrega cursos asignados, avance por curso, cursos completados y `avanceGeneral`. El servidor calcula `avanceGeneral` como lecciones completadas / lecciones asignadas × 100; la vista lo denomina **Avance de lecciones**.
- **Cursos finalizados** en Mi ruta = `cursosCompletados / cursos asignados × 100`. Sin cursos, el valor es 0 %.
- `EstudianteService.evaluaciones()` entrega evaluaciones publicadas, estado y último intento. Las calificaciones se muestran solo si están disponibles y `mostrar_resultado` lo permite. Las acciones de inicio y reintento siguen usando `takeEvaluation`, que valida las reglas del servidor.
- `/api/learning/me` entrega entregables y sus envíos, retroalimentación, fechas de jornadas, asistencia, acreditación, saldo de monedas y resumen económico. **Jornadas acreditadas** = registros `academic === 'Acreditado'` para las fechas del plan / fechas del plan × 100.
- El resumen económico compacto muestra `validated` y `paid` como datos distintos del servidor, solo cuando `payment.configured` es verdadero. Ninguna vista convierte monedas a dinero.
- Las fechas de jornada configuradas como `YYYY-MM-DD` se muestran como fechas civiles, sin convertirlas desde UTC. Los plazos se interpretan en `America/Lima`.

## Límites de los datos actuales

- El plan guarda fechas de jornadas, pero no nombres personalizados, metas académicas por jornada ni relaciones entre cursos y fechas. Por eso Mi ruta presenta cursos y jornadas por separado, y Capacitación formal usa las fechas configuradas.
- Los entregables del espacio de aprendizaje no tienen curso asociado ni nota numérica. Se muestran con su estado y retroalimentación reales, sin atribuirles un curso o una calificación.
- El listado de evaluaciones trae el último intento, pero no las respuestas ni los comentarios individuales del formador. La sección de retroalimentación muestra únicamente los comentarios existentes de entregables.
- Los listados de cursos y evaluaciones no entregan un motivo de bloqueo por elemento. La interfaz no crea estados de bloqueo que el servidor no haya comunicado.
- Las tareas pueden enviarse después de su fecha límite según la regla actual del servidor. La interfaz avisa que la fecha venció, pero conserva el botón de entrega. El servidor sí impide iniciar evaluaciones vencidas.

No se modificaron datos académicos, reglas del servidor ni el reproductor de cursos. La validación de navegador usa datos de prueba; no se consultaron cuentas reales ni se desplegó a producción.
