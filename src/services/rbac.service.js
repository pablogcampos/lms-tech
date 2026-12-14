const db = require('./supabase.service');
const AppError = require('../utils/AppError');

const ROLE_ALIASES = { Instructor: 'Trainer', Analista: 'Moderador' };
const roleName = (name) => ROLE_ALIASES[name] || name;
const fail = (error) => { if (error) throw new AppError('No se pudo consultar el control de acceso', 503, error.message); };

async function accessFor(user) {
  const [assignments, scopes] = await Promise.all([
    db.from('usuario_roles').select('rol_id').eq('usuario_id', user.id),
    db.from('lms_usuario_alcances').select('tipo,valor').eq('usuario_id', user.id),
  ]);
  [assignments, scopes].forEach((result) => fail(result.error));
  const ids = new Set((assignments.data || []).map((row) => Number(row.rol_id)));
  if (user.rol_id) ids.add(Number(user.rol_id));
  if(!ids.size)return {roles:[],permissions:[],scopes:scopes.data||[]};
  const [roles,grants]=await Promise.all([
    db.from('roles').select('id,nombre,descripcion').in('id',[...ids]),
    db.from('lms_rol_permisos').select('rol_id,permiso').in('rol_id',[...ids]),
  ]);
  [roles,grants].forEach((result)=>fail(result.error));
  const effectiveRoles = roles.data || [];
  const permissions = [...new Set((grants.data || [])
    .filter((grant) => ids.has(Number(grant.rol_id)))
    .map((grant) => grant.permiso))];
  return { roles: effectiveRoles, permissions, scopes: scopes.data || [] };
}

function hasRole(user, name) {
  return (user.roles || [user.rol].filter(Boolean)).some((role) => roleName(role.nombre) === roleName(name));
}
function hasPermission(user, permission) { return (user.permissions || []).includes(permission); }
function assertPermission(user, permission) {
  if (!hasPermission(user, permission)) throw new AppError('No tienes permisos para realizar esta acción', 403);
}
function assertScope(user, kind, value) {
  if (hasRole(user, 'Administrador')) return;
  if (!(user.scopes || []).some((scope) => scope.tipo === kind && String(scope.valor) === String(value))) {
    throw new AppError('El recurso no está dentro de tus asignaciones', 403);
  }
}
async function audit(actorId, userId, action, detail = {}) {
  const { error } = await db.from('lms_acceso_auditoria').insert({ actor_id: actorId, usuario_id: userId, accion: action, detalle: detail });
  fail(error);
}
module.exports = { accessFor, hasRole, hasPermission, assertPermission, assertScope, audit, roleName };
