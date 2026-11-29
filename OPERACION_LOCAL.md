# Operación local de Techcenter+ Learning

## Administración / formación

En la portada, utiliza **Acceso de administradores y formadores**. Inicia sesión con una cuenta que tenga ese rol; el DNI local conserva el rol de estudiante. El centro de administración se abre automáticamente.

Flujo de creación: **Crear curso** → guardar datos → **Agregar módulo** → agregar pasos de texto, HTML, URL, video o archivo → configurar evaluaciones del módulo o evaluación final → publicar cada contenido y el curso → **Asignar estudiantes**. Categoría, campaña, estado y gratuidad se editan en los datos del curso. **Vista previa** permite revisar el contenido antes de asignarlo.

- Usuarios: crear estudiantes y gestionar cuentas.
- Administración LMS: crear y publicar cursos, módulos, contenidos y evaluaciones; asignar estudiantes. Los materiales subidos se guardan en `data/uploads`.
- Gestión de aprendizaje: seleccionar estudiante, configurar ruta, fechas, meta de monedas y condiciones; asignar entregables; revisar respuestas y archivos; aprobar o devolver trabajos; registrar asistencia, acreditación y referencias de pagos; responder solicitudes.
- Reportes: consultar datos registrados y exportar CSV.

## Estudiante

- Cursos: abrir contenidos asignados, registrar avance y responder evaluaciones.
- Evaluaciones: enviar entregables de texto con archivo opcional de hasta 20 MB; consultar devoluciones y reenviar trabajos devueltos.
- Monedas: 20 por microlección completada, 30 por evaluación aprobada y el importe académico indicado por el formador para cada trabajo aprobado. Cada actividad acredita una sola vez.
- Progreso: consultar jornadas y registros administrativos. La asistencia y acreditación las registra el formador; los pagos registrados no ejecutan transferencias.
- Certificados: emisión al completar los contenidos y actividades requeridos del curso; consulta mediante el visor existente.
- Ayuda: enviar solicitudes y consultar respuestas del formador.
- Asistente: conserva el historial. Sin `GROQ_API_KEY`, utiliza una guía local identificada explícitamente como no generativa.

No se crean cursos, saldos, pagos o fechas ficticias para llenar las pantallas. Los estudiantes sin asignaciones ven el estado vacío.

## Persistencia y límites

`data/local-db.json`: cuentas, cursos, evaluaciones, progreso y certificados.
`data/learning-workspace.json`: planes, entregables, monedas, jornadas, consultas y chat.
`data/learning-files`: adjuntos privados de entregables; requieren sesión y autorización para descargar.

Respaldar la carpeta `data` completa. La migración a Supabase está activa: los datos locales son únicamente el respaldo anterior al corte. Los datos actuales se guardan en PostgreSQL y Storage de Supabase. Talent-On, correo/Google y transferencias bancarias no están integrados por estos cambios. La excepción de DNI previamente configurada continúa limitada al entorno local.

## Verificación

`npm run test:learning` ejecuta pruebas aisladas, sin alterar datos de usuarios: flujo de cursos y certificados, cuestionarios y calificación, persistencia y validación de jornadas, revisión de entregables, recompensas idempotentes, archivos y permisos HTTP.

`npm run build` recompila la interfaz. No se ha completado la comprobación visual en navegador porque el acceso automatizado del navegador no está disponible en esta sesión.

## Activación manual de DNI

En Administración → Usuarios → Agregar DNI, escribe únicamente sus 8 dígitos y pulsa Activar acceso. Se crea automáticamente una cuenta de estudiante sin pedir nombre, correo ni contraseña. Si existe un único estudiante activo con ese DNI, se reutiliza; si hay cuentas ambiguas o no activas se pide revisarlas. Para revocar, usa Acceso por DNI en las acciones del usuario. Solo estudiantes activos; DNI único entre accesos habilitados. Este acceso permite entrar sin contraseña desde la portada, independientemente de Talent-On. Desactivar invalida sus sesiones por DNI; cambiar DNI, estado o rol desde el editor desactiva el permiso. No modifica cursos ni monedas. El servidor registra quién y cuándo cambió la habilitación; limita intentos por IP (20/15 minutos por proceso).

Prueba aislada: `node scripts/test-manual-dni.cjs`. Migración de esquema: `migrations/20261125_manual_dni_access.sql` (aplicada en Supabase).
