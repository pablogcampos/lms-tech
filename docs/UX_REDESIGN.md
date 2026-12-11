# Rediseño UI/UX de Techcenter+ Learning

## Auditoría

- El frontend es HTML, CSS y JavaScript sin framework; `scripts/build-frontend.js` compone los fragmentos de `frontend-gas/` en `public/index.html`. Bootstrap, Font Awesome y SweetAlert ya forman parte del cliente.
- `scripts.html` conserva el enrutamiento por rol y las acciones de negocio. `student_workspace.html` pinta el espacio del estudiante con `DashboardService.general()` y `/api/learning/me`; `learning_operations.html` añade jornadas, entregables, monedas y pagos. Los perfiles administrativos comparten la estructura lateral y las tablas, pero mantienen vistas propias.
- Las capas `design_baselayer`, `design_study`, `design_techcenter` y `student_workspace` tenían colores, radios, tipografías y alturas contradictorios. El inicio del estudiante priorizaba una imagen de portada y mostraba etapas fijas incluso sin jornadas configuradas. La navegación activa ocupaba un bloque naranja amplio y no se contraía en escritorio.
- Las vistas de curso, evaluación, foro y asistente dependen del mismo enrutador y servicios; se preservaron los selectores y funciones que usan esos flujos. El visor inmersivo mantiene sus dimensiones específicas.

## Implementación

1. `design_learning.html` centraliza tokens, tipografía, componentes y estilos de estudiante y personal. Se carga al final para sustituir únicamente la presentación. Usa la paleta corporativa solicitada y estados de foco visibles.
2. La navegación del estudiante se agrupa en aprendizaje, progreso y soporte. El menú puede contraerse en escritorio; el botón declara su estado accesible.
3. El inicio muestra nombre real, curso para continuar, avance, cursos completados, evaluaciones y entregables pendientes, monedas y ruta. Solo se usan datos entregados por los servicios existentes. Las jornadas siguen `plan.dates`; sin jornadas, la ruta muestra los cursos asignados.
4. Tarjetas, formularios, tablas, evaluaciones y chat comparten medidas, bordes y estados. La disposición se adapta a móvil, tableta y escritorio, con preferencia de movimiento reducido.
5. Se retiró una dependencia visual obsoleta del panel de jornadas, sin cambiar API, permisos, notas, pagos ni reglas de progreso.

## Validación y límites

- `npm run build`, `npm run test:ui` y las pruebas existentes del visor y aprendizaje. La prueba de interfaz usa Playwright en 390, 768 y 1366 px, comprueba valores del servicio simulado, ruta de longitud variable, ausencia de desbordamiento horizontal y errores de script.
- Se revisaron capturas sintéticas de escritorio y móvil. No se ha validado con una sesión autenticada ni con todos los cursos y perfiles de producción; falta revisión visual con datos reales por rol antes de desplegar.
- Las etapas, evaluaciones y pagos conservan las reglas existentes. Mostrar fecha límite de cada paso o un botón de continuación a nivel de lección requeriría datos adicionales del backend; no se inventaron.
- No se despliega automáticamente a producción.
