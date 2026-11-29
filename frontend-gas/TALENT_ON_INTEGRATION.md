# Contrato pendiente de Talent-On

La portada usa TalentOnAccessService.requestIdentityVerification(dni) y verifyIdentity(challengeId, code).
Actualmente ambos rechazan la operación; no se realizan solicitudes, no se guarda el DNI ni se crean sesiones.

Para conectar el servicio se requiere el contrato real del proveedor y un adaptador de backend:
- Consultar condición APTO y matrícula vigente/asignable en servidor.
- Enviar un desafío de verificación al contacto ya registrado; nunca aceptar un contacto introducido como sustituto.
- Retornar solo un identificador opaco de desafío, no datos del postulante.
- Verificar código, caducidad, uso único y límites de intentos antes de emitir una sesión.
- Usar errores genéricos y límites de solicitudes para evitar enumerar DNI.
- No registrar DNI/códigos en logs ni poner credenciales en frontend.
- Vincular la sesión verificada al mecanismo de autenticación existente del LMS.

No hay endpoints o credenciales supuestos. La acreditación académica no controla remuneraciones.
