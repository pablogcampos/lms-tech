const jwt = require('jsonwebtoken');

const usuariosService = require('../services/usuarios.service');
const AppError = require('../utils/AppError');
const rbac = require('../services/rbac.service');

const requireAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError('Token de autenticacion requerido', 401);
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.localPreview && !require('../services/local-preview.service').allowed(req)) {
      throw new AppError('La sesión de prueba solo está disponible localmente', 403);
    }
    const usuario = await usuariosService.getUsuarioWithPasswordById(decoded.id);
    if (usuario.Estado !== 'Activo') throw new AppError('La cuenta no está activa', 403);

    Object.assign(usuario, await rbac.accessFor(usuario));
    if(decoded.dniAccess){
      const student=usuario.roles.find((role)=>role.nombre==='Estudiante');
      if(!usuario.dni_access_enabled||usuario.dni_access_version!==decoded.dniAccess||!student)
        throw new AppError('El acceso por DNI fue revocado. Contacta al administrador.',401);
      const grants=await require('../services/supabase.service').from('lms_rol_permisos').select('permiso').eq('rol_id',student.id);
      if(grants.error)throw new AppError('No se pudo comprobar el acceso por DNI',503);
      usuario.rol=student;
      usuario.roles=[student];
      usuario.permissions=(grants.data||[]).map((item)=>item.permiso);
      usuario.scopes=[];
    }
    if (req.headers['x-lms-context'] === 'aprendizaje' && rbac.hasRole(usuario, 'Estudiante')) {
      usuario.rol = usuario.roles.find((role) => role.nombre === 'Estudiante');
    }
    req.user = usuario;
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return next(new AppError('Token invalido o expirado', 401));
    }

    return next(error);
  }
};

module.exports = {
  requireAuth,
};
