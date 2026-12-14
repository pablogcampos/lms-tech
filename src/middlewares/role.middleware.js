const AppError = require('../utils/AppError');
const rbac = require('../services/rbac.service');

const authorizeRoles = (...allowedRoles) => (req, res, next) => {
  if (!req.user || !req.user.roles || !req.user.roles.length) {
    return next(new AppError('El usuario no tiene un rol asignado', 403));
  }

  if (!allowedRoles.some((role) => rbac.hasRole(req.user, role))) {
    return next(new AppError('No tienes permisos para realizar esta accion', 403));
  }

  return next();
};
const authorizePermission = (permission) => (req, res, next) => {
  if (!req.user || !rbac.hasPermission(req.user, permission)) return next(new AppError('No tienes permisos para realizar esta acción', 403));
  return next();
};

module.exports = {
  authorizeRoles,
  authorizePermission,
};
