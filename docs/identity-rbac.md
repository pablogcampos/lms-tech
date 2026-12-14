# Identidades y permisos del LMS

## Modelo

- Una fila de `usuarios` representa una cuenta. `usuario_roles` admite varios roles para esa misma cuenta; `usuarios.rol_id` sigue siendo el rol principal para conservar compatibilidad con las funciones existentes.
- `perfiles_laborales` describe el puesto de trabajo y no concede permisos. Campaña y grupo describen la población académica. `lms_usuario_alcances` limita recursos por campaña, grupo y curso.
- `lms_permisos` y `lms_rol_permisos` forman la matriz RBAC. El servidor vuelve a cargar roles y permisos en cada solicitud y comprueba también la propiedad o asignación del curso.
- `lms_acceso_auditoria` registra cambios de roles, alcances, catálogos y permisos.
- Al importar un rol de gestión, la plataforma entrega una contraseña temporal una sola vez en un CSV y exige su cambio. El acceso por DNI que ya tenga la persona se conserva; esa sesión solo puede operar como Estudiante, aunque la cuenta tenga otros roles.

## Matriz inicial

| Rol | Acceso inicial | Restricciones |
| --- | --- | --- |
| Estudiante | Cursos y actividades propios | Sin operaciones administrativas |
| Trainer | Crear y editar cursos asignados; evaluaciones, foros, calificaciones y reportes de su alcance | Sin publicación, asignación de roles ni configuración global por defecto |
| Moderador | Lectura de usuarios, cursos, evaluaciones y reportes de su alcance; moderación de foros | Sin edición de contenidos ni calificaciones por defecto |
| Administrador | Todos los permisos de la matriz | El último administrador activo no se puede retirar ni desactivar |

Los roles heredados `Instructor` y `Analista` conservan sus asignaciones; la autorización los interpreta como Trainer y Moderador respectivamente. La matriz visual permite al administrador cambiar los permisos configurables.

## Preparación de producción

1. Respaldar la base de datos y revisar los DNI que ya tengan varias cuentas: la migración las conserva y bloquea nuevos duplicados, pero no las fusiona automáticamente.
2. El comando previo al despliegue de Railway aplica `migrations/20261214_lms_identity_rbac.sql` en una transacción antes de arrancar el código. Es una migración aditiva y repetible.
3. Verificar al menos una cuenta Administrador activa, los roles copiados, los catálogos y los alcances iniciales. Asignar explícitamente alcances a Trainer y Moderador según sus cursos, campañas o grupos.
4. Desplegar el servidor y el frontend juntos, y probar un acceso por rol antes de abrirlo a todos.

La migración se verificó localmente; antes de publicar, Railway debe confirmar su aplicación y la disponibilidad de las tablas por REST.

## Límites conocidos

- Las cuentas históricas duplicadas por DNI requieren consolidación manual para que una persona pueda usar una única cuenta multirrol; el proceso no altera su progreso, certificados ni credenciales.
- La importación valida toda la plantilla antes de escribir, pero si falla la base de datos durante la escritura puede quedar un lote parcialmente importado. Reintentar después de revisar los resultados.
- Las asignaciones de alcance se guardan por filas; una falla entre el borrado y la inserción podría dejar temporalmente menos acceso. Reabrir el usuario y guardar de nuevo sus alcances.
