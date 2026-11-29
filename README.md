# AN Academy - Backend LMS

Backend Node.js + Express para el LMS corporativo IA Learning Solutions. Puede ejecutarse conectado a Supabase o sin base de datos para revision visual local.

## 1. Instalar dependencias

```bash
npm install
```

## 2. Configurar variables de entorno

Crea `.env` usando `.env.example` como base:

```env
PORT=3001
DATA_MODE=offline
SUPABASE_URL=https://tu-proyecto.supabase.co
SUPABASE_KEY=tu_clave_de_supabase
JWT_SECRET=una_clave_larga_y_segura
JWT_EXPIRES_IN=8h
JWT_REMEMBER_EXPIRES_IN=30d
```

No uses la Service Role Key en el frontend.

`DATA_MODE=offline` es el modo predeterminado y evita cargar el cliente o realizar llamadas a Supabase. En su lugar usa una base de datos local simulada y persistente en `data/local-db.json`, creada automaticamente con un administrador y datos de demostracion. Para reactivar la integracion, configura `DATA_MODE=supabase` junto con las credenciales de Supabase.

## 3. Crear roles y usuario Admin

Ejecuta en Supabase SQL Editor:

```text
database/001_roles_usuarios_auth.sql
```

Ese script crea/actualiza:

- `roles`
- columnas de auth en `usuarios`
- roles por defecto
- usuario `Admin` con contrasena `Admin` hasheada con bcrypt

## 4. Ejecutar servidor

```bash
npm run dev
```

Servidor local:

```text
http://localhost:3001
```

## 5. Probar login Admin/Admin

```bash
curl -X POST http://localhost:3001/api/auth/login ^
  -H "Content-Type: application/json" ^
  -d "{\"usuario\":\"Admin\",\"password\":\"Admin\"}"
```

Respuesta esperada:

```json
{
  "ok": true,
  "token": "...",
  "usuario": {
    "id": 1,
    "usuario": "Admin",
    "nombre": "Administrador",
    "rol_nombre": "Administrador"
  }
}
```

## 6. Probar CRUD de usuarios

Usa el token del login:

```bash
curl http://localhost:3001/api/usuarios ^
  -H "Authorization: Bearer TU_TOKEN"
```

Crear usuario:

```bash
curl -X POST http://localhost:3001/api/usuarios ^
  -H "Content-Type: application/json" ^
  -H "Authorization: Bearer TU_TOKEN" ^
  -d "{\"DNI\":\"12345678\",\"Nombres\":\"Juan Perez\",\"Correo\":\"juan@empresa.com\",\"Cargo\":\"Asesor\",\"Campaña\":\"Ventas\",\"Supervisor\":\"Maria Lopez\",\"Estado\":\"Activo\",\"fecha_ingreso\":\"2026-06-04\",\"usuario\":\"jperez\",\"password\":\"1234\",\"rol_id\":4}"
```

## Endpoints implementados

Auth:

- `POST /api/auth/login`
- `GET /api/auth/me`

Roles:

- `GET /api/roles`
- `POST /api/roles`
- `PUT /api/roles/:id`
- `DELETE /api/roles/:id`

Usuarios:

- `GET /api/usuarios`
- `GET /api/usuarios/:id`
- `POST /api/usuarios`
- `PUT /api/usuarios/:id`
- `DELETE /api/usuarios/:id`

Dashboard inicial:

- `GET /api/dashboard/general`
- `GET /api/dashboard/capacitacion`
- `GET /api/dashboard/calidad`
- `GET /api/dashboard/desarrollo`
- `GET /api/dashboard/retencion`

## Frontend Google Apps Script

Los archivos estan en:

```text
frontend-gas/
```

Como Google Apps Script no maneja carpetas igual que un proyecto local, se simulo la estructura con nombres:

- `components_login.html`
- `components_sidebar.html`
- `components_navbar.html`
- `components_dashboard.html`
- `components_usuarios.html`
- `components_cursos.html`
- `services_api.html`
- `services_auth.html`
- `services_usuarios.html`
- `services_cursos.html`
- `services_dashboard.html`

Pega cada archivo en el editor de Apps Script con el mismo nombre.

Importante: `services_api.html` usa:

```js
const API_URL = 'http://localhost:3001';
```

Para usar Apps Script publicado en internet, cambia esa URL por una API publica como Render, Railway, VPS o un tunel tipo ngrok.

## Preparación para migrar a Supabase (25 de noviembre de 2026)

La aplicación sigue en modo local. No ejecutar los SQL antiguos individualmente para importar datos: contienen seeds y actualizaciones de administrador/plantillas. El generador elimina esos seeds y conserva los IDs, contraseñas cifradas, roles, contenido y resultados existentes.

### Preparación local (sin conexión ni subida)

Ejecutar `npm run migration:prepare`. Genera una carpeta privada en `migration-artifacts/`; `migration-artifacts/LATEST.txt` indica el último paquete. Sin URL de destino usa un dominio reservado .invalid y las herramientas rechazan su subida. Contiene:

- `migration.sql`: esquema + importación en una transacción; bloquea las tablas y aborta si ya contienen datos LMS. Ajusta secuencias para evitar IDs duplicados y conserva los IDs de roles. Mapea Premium a Pagado y campos antiguos de cursos/lecciones.
- `backup/`: JSON originales, sin modificar la base activa.
- `files/`: copia de objetos públicos y entregas privadas.
- `expected.json` y `manifest.json`: datos esperados, conteos y hashes SHA-256. Contienen información privada y hashes de contraseñas; están excluidos de Git. No compartirlos públicamente.

Los datos de planes, monedas, pagos, asistencia, entregas, soporte y chats se conservan en `lms_state` (JSONB por módulo). Las actualizaciones usan revisión y compare-and-swap en PostgreSQL, con reintento por conflicto, para no duplicar recompensas ni perder cambios. Las cuotas y caché del tutor usan el mismo mecanismo; se reserva la cuota antes de llamar a Gemini. No se alteran importes ni reglas de recompensa.

### Cuando se decida migrar

1. Usar un proyecto Supabase dedicado al LMS, nuevo o con el esquema preparado y sin datos. Configurar en el entorno del operador `MIGRATION_SUPABASE_URL` y `MIGRATION_SUPABASE_SERVICE_ROLE_KEY`. No poner claves en el frontend, comandos compartidos o Git. Ejecutar `npm run migration:check` (solo lectura). No usar una clave anon/publishable.
2. Probar primero en un proyecto de ensayo. Para el corte definitivo, detener el servidor local o impedir escrituras y generar otro paquete con `npm run migration:prepare`. El paquete debe corresponder exactamente al proyecto destino.
3. Ejecutar `migration.sql` en el SQL Editor de ese proyecto sin datos. El esquema no reemplaza ni mezcla bases preexistentes. Si falla, la transacción revierte la importación; corregir la causa y volver a generar el paquete.
4. Ejecutar `npm run migration:upload -- RUTA_DEL_PAQUETE`. Reanuda archivos idénticos, pero nunca sobrescribe un objeto diferente. El bucket `lms-recursos` conserva el comportamiento público actual de los materiales; `lms-entregas` es privado y solo ofrece enlaces temporales tras comprobar permisos en el backend.
5. Ejecutar `npm run migration:verify -- RUTA_DEL_PAQUETE`: compara registros/campos, estados, saldos y hashes de archivos; comprueba la RPC sin modificar el estado. Debe pasar con las escrituras detenidas.
6. Configurar el servidor con `DATA_MODE=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET` seguro y `NODE_ENV=production`. Se mantiene la autenticación JWT/bcrypt del LMS; no se reemplaza por Supabase Auth. Las tablas habilitan RLS y deniegan acceso directo a anon/authenticated: el backend aplica los permisos y usa la clave de servidor. Ver documentación oficial de [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) y [Storage](https://supabase.com/docs/guides/storage/security/access-control).
7. Reiniciar y comprobar con cuentas reales: login de administrador/estudiante, asignación, lección HTML, finalización repetida sin monedas duplicadas, evaluación y calificación, archivo privado, tutor/FAQ/cuota, certificados y pagos. Publicar el acceso solo después de estas pruebas.

### Acceso y reversión

El acceso local por DNI continúa limitado a localhost/offline. Nunca se habilita un acceso sin verificación en producción. Antes del corte, establecer mediante Administración credenciales válidas para quienes solo usaban la cuenta de prueba; cambiar la contraseña predeterminada del administrador. La portada incluye acceso al formulario existente de usuario/contraseña. Talent-On sigue siendo una integración pendiente independiente de esta migración.

Antes de aceptar escrituras en Supabase puede revertirse cambiando DATA_MODE a offline y reiniciando, porque la base local no fue modificada. Si ya hubo escrituras en Supabase, detenerlas y reconciliar/exportar los cambios antes de volver; no usar el JSON antiguo como si estuviera actualizado. Conservar el paquete y respaldo hasta cerrar la validación.

### Verificaciones de desarrollo

`npm run test:learning` y `node scripts/test-tutor-lite.cjs` comprueban la regresión local. `npm run test:migration -- RUTA_DEL_PAQUETE` ejecuta PostgreSQL aislado con PGlite, incluyendo restricciones/RLS, importación repetida bloqueada, concurrencia, monedas y cuotas. Para este último instalar `@electric-sql/pglite` en una carpeta temporal y definir `PGLITE_MODULE` con su ruta absoluta; no es una dependencia de producción. Las pruebas locales no sustituyen la prueba de conexión, Storage, autenticación y ejecución real en el destino.

## Migración activada — 25 de noviembre de 2026

Servidor local en `DATA_MODE=supabase`. Migrados 2 usuarios, 3 cursos, 7 módulos, 52 lecciones, 2 asignaciones, 2 registros de progreso, 1 plantilla y los estados de aprendizaje/tutor; 2 archivos en Storage. Verificados campos, saldos y hashes; APIs de administrador, estudiante, cursos asignados y cuota del tutor. El respaldo final y el registro de comprobaciones están en la carpeta indicada por `migration-artifacts/LATEST.txt`, excluida de Git. Las contraseñas existentes se conservaron. El acceso DNI de demostración no funciona en Supabase; gestionar credenciales desde Administración → Usuarios. La web sigue alojada localmente, la persistencia está en Supabase.

Después de activar, la sincronización existente del panel reconoció el curso ya completado (según progreso migrado), emitió un certificado y actualizó su asignación. Los estados de aprendizaje/tutor y saldos permanecieron intactos. Este cambio posterior al corte está documentado en `post-activation-changes.json` del respaldo.
