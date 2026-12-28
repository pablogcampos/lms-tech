# Reserva de Ambientes

## Acceso y operación

- Portal sin cuenta: `/reservar-ambiente`. Tras una reserva, el colaborador recibe un código, un archivo de calendario y un enlace individual de cancelación. Debe guardar o copiar el enlace en ese momento.
- Panel privado: **Reserva de Ambientes** en el menú de Techcenter+. Requiere sesión y el permiso `rooms.manage`; la migración lo asigna a Administrador y crea el rol `GestorAmbientes` para otorgarlo a la Jefatura de Capacitación y Calidad.
- Los ambientes iniciales son Sala de capacitación y Sala de directorio. Su capacidad queda sin definir. El horario inicial 09:00–18:00, los días hábiles y las demás reglas se pueden modificar desde Configuración; deben revisarse antes de abrir el portal.
- La hora de referencia para fechas y horarios es **America/Lima**. Las reservas ordinarias se confirman automáticamente. Las solicitudes fuera de horario, cuando se habilitan, y las reservas de ambientes configurados con aprobación quedan pendientes.
- El calendario permite revisar ambos ambientes y filtrar por fecha, ambiente, estado y área. Desde el panel se crean reservas y bloqueos, series semanales, incidencias con foto, y se exporta el historial a Excel. El estado *Finalizada* se asigna por un proceso periódico tras concluir el horario; no certifica la condición física del ambiente.
- No hay servicio de correo operativo configurado para este módulo. El portal lo indica y ofrece copiar los datos y el enlace de cancelación; no afirma haber enviado correos.

## Arquitectura y seguridad

- Rutas públicas y privadas bajo `/api/rooms`, aisladas en `src/rooms/`. El portal está en `frontend-gas/rooms/` y el panel en `frontend-gas/components_room_admin.html` y `frontend-gas/room_admin.html`.
- Las tablas `room_*` son aditivas y privadas. La API pública no devuelve nombres, correos, motivos ni identificadores internos. Los tokens de cancelación son aleatorios, de un solo propósito y se almacenan solo como hash. El enlace guarda el token en el fragmento URL, que no se envía al servidor durante la navegación; la API lo recibe en el cuerpo de la solicitud. Las solicitudes públicas tienen límite de frecuencia por IP y por correo; las imágenes se limitan a 5 MB y se comprueba su tipo.
- Las reservas confirmadas y los bloqueos activos ocupan intervalos de 5 minutos en `room_occupancy`. Su clave primaria hace que dos escrituras simultáneas del mismo horario no puedan confirmarse. La creación y actualización se realizan dentro de transacciones. Las solicitudes pendientes no ocupan el horario: al aprobarlas se vuelve a exigir disponibilidad.
- `room_history` conserva operaciones administrativas y cambios de estado. Las fotos de incidencias se almacenan en PostgreSQL y solo se descargan con el permiso de gestión.

## Activación y reversión

La migración `migrations/025_room_reservations.sql` **no forma parte del predeploy de Railway** y no se ejecuta automáticamente. El prompt exige autorización antes de aplicarla a producción. Tras esa autorización, configurar `SUPABASE_DB_URL` y `SUPABASE_URL` del mismo proyecto, y ejecutar `ROOMS_MIGRATION_APPROVED=1 node scripts/rooms-migrate.cjs --apply`. El script verifica la coincidencia de proyecto y TLS, ejecuta la migración en una transacción y comprueba ambos ambientes.

Orden de activación: revisar las reglas iniciales, aprobar y aplicar la migración, publicar el código, comprobar `/reservar-ambiente` y el panel con una cuenta autorizada. No publicar el enlace antes de tener la base de datos preparada.

Para revertir la exposición, retirar la ruta pública y el acceso de menú, conservando las tablas y el historial. Tras exportar o respaldar datos y con una autorización específica, se puede retirar el esquema `room_*`, el permiso `rooms.manage` y el rol dedicado si ya no están en uso. No hay reversión destructiva automática.

## Pruebas locales

Ejecutar `node scripts/build-frontend.js`, `node scripts/test-room-reservations.cjs`, `node scripts/test-room-http.cjs` y `node scripts/test-room-browser.cjs`. Las pruebas usan PostgreSQL local en memoria y Edge sin tocar producción. Para regresión del LMS y Centro de Calidad: `node scripts/test-learning-http.cjs`, `node scripts/test-quality.cjs` y `node scripts/test-quality-migration.cjs`.
