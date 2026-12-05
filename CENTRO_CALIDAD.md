# Centro de Calidad — implementación y despliegue

## Diagnóstico y decisiones

El LMS utiliza Node 22/Express, JWT y bcrypt para credenciales; Supabase/PostgreSQL en producción y un adaptador local para pruebas del LMS. El frontend actual se compila desde fragmentos HTML mediante scripts/build-frontend.js. Railway construye el Dockerfile y comprueba /api/health. La producción revisada no tiene volumen persistente.

El módulo reutiliza Express, las cuentas internas y Supabase. Su página independiente /centro-calidad evita interferir con el reproductor, los cursos o el ingreso de postulantes. El enlace se incorpora inmediatamente antes de Ayuda en candidate_welcome.html.

Se requiere una sesión específica de Calidad, obtenida verificando usuario y contraseña con el servicio existente. Tiene audiencia JWT quality y duración de cuatro horas. No acepta tokens normales del LMS, tokens de DNI ni usuarios Estudiante/Postulante. Los Administradores del LMS acceden directamente; el resto necesita una asignación explícita en quality_members. La migración añade perfiles internos Calidad, Supervisor y Asesor sin cambiar los roles existentes.

## Funcionalidades

- Pantalla única de nueva alerta: captura pegada, archivos o arrastre; varias evidencias, ampliación, reemplazo, eliminación, recorte y ocultación opaca antes del envío al servidor.
- Asesor con búsqueda, campaña/supervisor automáticos y SLA por campaña. Fechas completas en Lima, cálculo también en servidor, respuesta humana y bloqueo cuando aún no vence el SLA.
- Vista previa fiel al mensaje, plantilla versionada, mensaje histórico inmutable, guardar/copiar y recuperación si el navegador niega acceso al portapapeles. Copia PNG o descarga; WhatsApp se abre sin automatizar envíos.
- Bandeja e historial con filtros, ordenamiento, paginación de 50 y Excel con permisos equivalentes a la consulta.
- Seguimiento Pendiente → En gestión → Regularizado → Cerrado. Solo Calidad/Administrador valida cierres. Se conservan respuesta original, exceso original, responsable, acciones, fechas separadas e historial.
- Dashboard con diez indicadores y gráficos interactivos, agrupación por identificador para distinguir homónimos, filtros temporales y criterio configurable de reincidencia. Se muestran incidencias registradas; no tasas globales de cumplimiento.
- Catálogos, activación/inactivación, importación XLSX/CSV con vista previa, duplicados, errores descargables y plantilla CSV. Configuración de usuarios internos, permisos, SLA, conservación y versiones de mensajes.
- Solo está habilitado Incumplimiento de SLA. Los otros tipos se muestran como futuros. OCR e integración con Mantra quedan fuera de esta versión.

## Modelo y almacenamiento privado

Migración aditiva: migrations/20261204_quality_center.sql.

Tablas quality_campaigns, quality_supervisors, quality_advisors, quality_members, quality_templates, quality_settings, quality_types, quality_alerts, quality_events, quality_evidence y quality_access_log. Incluye claves foráneas, índices, restricciones de tiempos/SLA, códigos secuenciales e índices únicos de idempotencia y episodio (campaña + lead + asignación).

Las evidencias se guardan como bytea en una tabla PostgreSQL separada, privada y con RLS. No se escriben en el disco efímero de Railway ni se generan enlaces públicos. La API devuelve los bytes solo después de verificar permisos sobre la alerta y registra el acceso. El frontend usa URLs blob temporales. Se decodifican y normalizan con sharp a PNG, eliminando metadatos; se rechazan archivos corruptos, animados y formatos no permitidos. Límites: cinco archivos de 5 MB, 16 megapíxeles por imagen, 8 MB por PNG procesado y 16 MB procesados por operación.

El RPC quality_create_alert guarda alerta, evidencias e historial en una sola transacción. Los reintentos reutilizan el resultado original; una misma clave con datos distintos produce conflicto. Un episodio ya registrado devuelve su alerta original. quality_followup usa una versión esperada para evitar sobrescribir cambios concurrentes.

Solo service_role tiene acceso directo. Supervisores consultan su equipo histórico; asesores solo sus propias alertas. Los snapshots de nombres y relaciones se conservan aunque cambie el personal. No existen endpoints de eliminación.

Para grandes volúmenes de capturas, planificar capacidad/backups de PostgreSQL o migrar el contenido de quality_evidence a un bucket privado mediante su identificador, sin cambiar el contrato del frontend. Las exportaciones y agregaciones limitan a 10 000 registros por consulta, solicitando acotar fechas cuando se supera; nunca truncan silenciosamente. Configuración conserva la política de retención, pero no elimina datos automáticamente: debe definirse y autorizarse el procedimiento corporativo antes de purgar evidencias.

## Archivos y dependencias

Creados:

- src/quality/domain.js: SLA, mensajes, estados, métricas y validación.
- src/quality/service.js: permisos por registro, catálogos, persistencia, evidencias e importación/exportación.
- src/quality/routes.js y zip-limit.js: sesión privada, API, límites de archivos y validación de XLSX.
- frontend-gas/quality/index.html, app.css, app.js: interfaz independiente.
- migrations/20261204_quality_center.sql: esquema y transacciones.
- scripts/test-quality.cjs, quality-test-db.cjs, quality-browser.cjs: pruebas PostgreSQL/HTTP/navegador.

Modificados: src/server.js, scripts/build-frontend.js, frontend-gas/candidate_welcome.html, package.json, package-lock.json y .gitignore.

Producción: sharp, exceljs y yauzl. Desarrollo: PGlite (PostgreSQL embebido) y Playwright. Se actualizaron dependencias compatibles del lockfile y se fijaron versiones transitivas corregidas de uuid y qs; npm audit terminó sin vulnerabilidades.

## Validación por fases

1. Esquema aplicado dos veces sin destrucción; privilegios RLS y rechazo de tokens ajenos/DNI.
2. SLA 60/61 segundos, milisegundos, medianoche, fechas inválidas, imágenes reales/corruptas, formato del mensaje, rollback completo, idempotencia y episodios duplicados.
3. Acceso a registros/evidencias/exportaciones por equipo; seguimiento, cierre y conflicto de versiones; evidencia disponible tras reiniciar PostgreSQL.
4. Datos reales filtrados, homónimos, CSV/XLSX, errores y permisos de administración.
5. Navegador Edge/Chromium: login, pegado nativo desde el portapapeles, ocultación de imagen, vista previa igual al texto guardado, copia/reintento fallido sin duplicar, descarga Excel, configuración y vista móvil sin desbordamiento.

Las pruebas crean datos exclusivamente en un directorio temporal y lo eliminan al terminar. No se cargaron datos ficticios en producción.

Comandos:

```sh
npm ci
npm run build
npm run test:quality
QUALITY_BROWSER_TEST=1 npm run test:quality
npm run test:learning
node scripts/test-manual-dni.cjs
node scripts/test-resource-previews.cjs
npm audit --omit=dev
```

En PowerShell: $env:QUALITY_BROWSER_TEST='1'; npm run test:quality. La prueba detecta Edge en Windows. En otros entornos: npx playwright install chromium, o configurar QUALITY_BROWSER_PATH. Las verificaciones existentes de cursos, evaluación, progreso/certificados, archivos, DNI y roles se ejecutaron correctamente.

## Despliegue en Railway

Actualización de publicación autorizada: Railway ejecuta ahora `node scripts/quality-migrate.cjs` como pre-deploy. Usa la variable existente SUPABASE_DB_URL únicamente dentro de Railway, exige conexión cifrada y comprueba primero el SQL y los permisos en un esquema aislado que se revierte íntegramente. No introduce usuarios ni incidencias de muestra. Después aplica la migración aditiva bajo transacción y bloqueo, verifica RLS y permisos, recarga el esquema de PostgREST y comprueba acceso REST a las once tablas. Un error detiene el nuevo despliegue.

Dependencia adicional: pg. La prueba `node scripts/test-quality-migration.cjs` verifica aislamiento, rollback, repetición segura, permisos y ausencia de registros de muestra. SUPABASE_DB_URL debe corresponder al mismo proyecto que SUPABASE_URL; sus credenciales necesitan crear tablas, funciones y asignar permisos. Las claves permanecen en las variables de Railway.

La migración es aditiva y no reemplaza datos existentes del LMS. El pre-deploy verifica que SUPABASE_DB_URL y SUPABASE_URL correspondan al mismo proyecto antes de ejecutar SQL.

1. Crear un entorno de validación con una base Supabase separada y el esquema actual del LMS. Aplicar migrations/20261204_quality_center.sql con el administrador de la base.
2. Mantener DATA_MODE=supabase, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY y JWT_SECRET del entorno; no se requieren credenciales adicionales ni un volumen de Railway. Usar las claves del entorno de pruebas, nunca las de producción en pruebas.
3. Desplegar feature/centro-calidad en ese entorno con el Dockerfile existente. Comprobar /api/health, /centro-calidad, inicio de sesión de un administrador interno, subida y consulta de una evidencia tras un redespliegue.
4. Validar con Calidad la política de conservación y los accesos. Crear campañas, supervisores, asesores y miembros desde Configuración. No importar datos reales hasta autorizar el entorno.
5. Tras aprobación expresa, respaldar Supabase, aplicar la migración aditiva en producción y fusionar el PR a main para activar el despliegue automático de Railway. Verificar el commit activo, la salud y el flujo con una cuenta autorizada.
6. Si se necesita revertir la aplicación, volver al commit anterior; conservar las tablas y evidencias. La migración no elimina ni modifica registros actuales del LMS.

La persistencia y los privilegios están probados con PostgreSQL embebido. La conexión a la base Supabase real, sus límites de transporte y el redespliegue de Railway deben verificarse en el entorno autorizado antes de habilitar producción. Portapapeles depende de HTTPS y permisos del navegador; siempre existe alternativa de copia manual/descarga.

## Alertas inteligentes — 5 de diciembre de 2026

Se reutilizan Express, Supabase, el acceso del administrador del LMS, RLS, los catálogos, el SLA por campaña y el guardado transaccional de evidencias. No se modifica el historial ni la lógica de cursos. El flujo de Nueva alerta es pegar, revisar y guardar/copiar; queda inmediatamente listo para la siguiente incidencia.

Componentes nuevos en `frontend-gas/quality/`: `mantra.js` (extractor configurable y coincidencias), `ocr.js` (adaptador OCR local), `smart-alert.js` (estado, validación y registro continuo) y `smart.css` (dos columnas, menú plegable, barra fija y vista móvil). Se modificaron `app.js`, `index.html`, los servicios/rutas de Calidad, el build y la CSP específica de Calidad. El motor usa un Web Worker: no envía capturas ni texto reconocido a servicios externos. Tesseract, WASM y el idioma se sirven desde el mismo LMS.

- Pegado global de imágenes sin interceptar texto, selección y arrastre; cinco archivos PNG/JPEG/WEBP de 5 MB, miniaturas, recorte, ocultamiento opaco, reemplazo, eliminación y reintento.
- Reconoce campos expresamente etiquetados, incluyendo fechas completas/separadas y primera respuesta humana. No deduce asignación a partir de mensajes del cliente ni falta de respuesta a partir de capturas parciales. Conflictos, fechas inválidas y datos incompletos requieren revisión.
- Nombres normalizados, identificadores únicos y sugerencias aproximadas. Solo la coincidencia exacta inequívoca se selecciona automáticamente; campaña y supervisor provienen de la base oficial.
- Detección registrada al recibir la primera captura, fechas de Lima, estados accesibles con texto/color y conservación de correcciones confirmadas. El analista confirma datos y evidencias antes de registrar. Una respuesta humana existente impide tratar el lead como no respondido; se conserva la modalidad previa de respuesta humana tardía, con su etiqueta correspondiente.
- Preconsulta `POST /api/quality/alerts/check`, fecha/estado/enlace al original y protección transaccional existente en el servidor. La misma asignación sigue siendo el mismo episodio incluso si cambió de estado o asesor; una asignación diferente permite un caso nuevo.
- Mensaje de WhatsApp existente, asteriscos, saltos, firma y observación editable; nunca se copia HTML. Se conservan MM:SS y HH:MM:SS del motor vigente para no confundir un SLA de 60 segundos con una hora.
- Ctrl+Enter, Escape, confirmación de limpieza, formulario en memoria ante errores y última alerta accesible. Una copia fallida conserva el registro y permite reintentar sin un segundo POST.

Dependencias nuevas de producción: `tesseract.js@7.0.0` (Apache-2.0), `@tesseract.js-data/spa@1.0.0` (MIT), con `tesseract.js-core` transitivo. No se necesitan claves, variables nuevas ni servicios de pago. El build copia los recursos OCR desde los paquetes fijados por el lockfile. Referencia técnica: https://github.com/naptha/tesseract.js/blob/master/docs/local-installation.md.

Base de datos: `20261205_quality_intake.sql` añade únicamente `quality_alerts.intake_metrics` y actualiza el RPC existente para guardar métricas junto con la alerta/evidencias. Las filas históricas conservan un objeto vacío. Métricas: duración del registro, duración OCR incluyendo carga/cola, campos autocompletados/corregidos, errores de reconocimiento y modo OCR/manual. Son contadores del cliente, no un benchmark certificado; solo se persisten al guardar una alerta. Las duplicidades encontradas también quedan en `quality_access_log`, sin texto OCR ni datos nuevos del cliente. No se persiste el texto reconocido completo. Estos datos permiten incorporar promedios y porcentajes al dashboard usando únicamente las alertas con medición; la meta de 15–25 segundos no se declara alcanzada.

Pruebas: `node scripts/test-mantra.cjs`, `node scripts/test-quality-migration.cjs`, `QUALITY_BROWSER_TEST=1 node scripts/test-quality.cjs` (23 comprobaciones con PostgreSQL y Edge, OCR real autoalojado, CSP, portapapeles real, imágenes sintéticas, edición, corrección conservada, duplicados, errores OCR/almacenamiento/copias, registro consecutivo, exportación, 1366×768 y 390×844), y regresión de aprendizaje, DNI y previsualización de recursos. Los archivos temporales y datos sintéticos no se publican. La auditoría npm identifica seis avisos moderados en la cadena heredada de ExcelJS/glob, con las mismas versiones anteriores al cambio; no pertenecen a Tesseract. No se aplicó la degradación incompatible de ExcelJS sugerida por npm.

Limitaciones: no se proporcionaron capturas reales anonimizadas de Mantra; el reconocimiento se valida con evidencia sintética representativa y requiere calibración con los diseños reales. Etiquetas ausentes, campos recortados, baja resolución o texto no inequívoco dejan campos pendientes para el analista. La carga inicial del modelo requiere red con el LMS y consume recursos del navegador; falla o espera prolongada permiten continuar manualmente. El adaptador OCR puede sustituirse por un proveedor multimodal solo con autorización futura. Las correcciones y archivos no guardados viven únicamente en memoria y se pierden al cerrar la pestaña (se advierte antes de salir).

Despliegue: `npm ci`, `npm run build`; publicar el commit en `main`. El pre-deploy de Railway ejecuta ambas migraciones dentro de la validación transaccional existente, aplica la adición y verifica también `intake_metrics` por REST antes de activar la versión. Validar `/api/health`, `/centro-calidad`, recursos OCR y logs del despliegue. Se conserva el mismo admin y contraseña del LMS. Para revertir la aplicación, volver al commit anterior y mantener la columna adicional y las evidencias.
