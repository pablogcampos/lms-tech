const db = require('./supabase.service');
const AppError = require('../utils/AppError');
const rbac = require('./rbac.service');
const fail = (error) => { if (error) throw new AppError('Error al gestionar identidades', 503, error.message); };
const clean = (value, max = 200) => String(value || '').trim().slice(0, max);

async function catalogs(actor) {
  const [profiles, campaigns, roles, permissions, grants] = await Promise.all([
    db.from('perfiles_laborales').select('*').order('nombre'),
    db.from('lms_campanas').select('*').order('nombre'),
    db.from('roles').select('*').order('id'),
    db.from('lms_permisos').select('*').order('modulo'),
    db.from('lms_rol_permisos').select('*'),
  ]);
  [profiles,campaigns,roles,permissions,grants].forEach((result) => fail(result.error));
  const admin=!actor||rbac.hasRole(actor,'Administrador');
  const assignedCampaigns=new Set((actor?.scopes||[]).filter((scope)=>scope.tipo==='campana').map((scope)=>scope.valor));
  return { profiles: profiles.data, campaigns: admin?campaigns.data:campaigns.data.filter((item)=>assignedCampaigns.has(item.nombre)), roles: roles.data,
    permissions: admin?permissions.data:[], grants: admin?grants.data:[] };
}
async function saveCatalog(kind, id, body, actor) {
  rbac.assertPermission(actor, 'settings.manage');
  if(!rbac.hasRole(actor,'Administrador'))throw new AppError('Solo administradores pueden modificar catálogos globales',403);
  const table = kind === 'profiles' ? 'perfiles_laborales' : kind === 'campaigns' ? 'lms_campanas' : null;
  if (!table) throw new AppError('Catálogo no válido', 400);
  const nombre = clean(body.nombre);
  if (!nombre) throw new AppError('El nombre es obligatorio', 400);
  const payload = { nombre, activo: body.activo !== false };
  const response = id
    ? await db.from(table).update(payload).eq('id', id).select('*').single()
    : await db.from(table).insert(payload).select('*').single();
  fail(response.error);
  await rbac.audit(actor.id, null, `catalog.${kind}.${id ? 'update' : 'create'}`, { id: response.data.id, nombre });
  return response.data;
}
async function deleteCatalog(kind, id, actor) {
  rbac.assertPermission(actor, 'settings.manage');
  if (!rbac.hasRole(actor, 'Administrador')) throw new AppError('Solo administradores pueden eliminar catálogos globales', 403);
  const table = kind === 'profiles' ? 'perfiles_laborales' : kind === 'campaigns' ? 'lms_campanas' : null;
  if (!table || !Number.isInteger(Number(id)) || Number(id) <= 0) throw new AppError('Catálogo no válido', 400);
  const { data: item, error: lookupError } = await db.from(table).select('id,nombre').eq('id', Number(id)).maybeSingle();
  fail(lookupError);
  if (!item) throw new AppError('Registro no encontrado', 404);
  const references = kind === 'profiles'
    ? [await db.from('usuarios').select('id', { count: 'exact', head: true }).eq('perfil_laboral_id', item.id)]
    : await Promise.all([
      db.from('usuarios').select('id', { count: 'exact', head: true }).ilike('Campaña', item.nombre),
      db.from('usuarios').select('id', { count: 'exact', head: true }).eq('Campaña', String(item.id)),
      db.from('lms_usuario_alcances').select('usuario_id', { count: 'exact', head: true }).eq('tipo', 'campana').ilike('valor', item.nombre),
      db.from('lms_usuario_alcances').select('usuario_id', { count: 'exact', head: true }).eq('tipo', 'campana').eq('valor', String(item.id)),
    ]);
  references.forEach(({ error }) => fail(error));
  if (references.some(({ count }) => count > 0)) throw new AppError('Reasigna los usuarios y alcances vinculados antes de eliminar este registro', 409);
  const { data: deleted, error: deleteError } = await db.from(table).delete().eq('id', item.id).select('id,nombre').maybeSingle();
  if (deleteError?.code === '23503') throw new AppError('Este registro tiene referencias y no se puede eliminar', 409);
  fail(deleteError);
  if (!deleted) throw new AppError('Registro no encontrado', 404);
  await rbac.audit(actor.id, null, `catalog.${kind}.delete`, { id: deleted.id, nombre: deleted.nombre });
  return deleted;
}
async function setRoles(userId, body, actor, options = {}) {
  rbac.assertPermission(actor, 'roles.manage');
  const roleIds = [...new Set((body.role_ids || []).map(Number))];
  const primaryId = Number(body.primary_role_id);
  if (!roleIds.length || !roleIds.every((id) => Number.isInteger(id) && id > 0) || !roleIds.includes(primaryId)) {
    throw new AppError('Selecciona roles válidos y un rol principal incluido', 400);
  }
  const current = await db.from('usuarios').select('id,rol_id').eq('id',Number(userId)).maybeSingle();
  fail(current.error);
  if(!current.data)throw new AppError('Usuario no encontrado',404);
  const before = await rbac.accessFor(current.data);
  const roles = await db.from('roles').select('id,nombre').in('id',roleIds);
  fail(roles.error);
  const privileged = (name) => ['Administrador','Trainer','Moderador','Instructor','Analista'].includes(name);
  const firstPrivilegedRole = !before.roles.some((role)=>privileged(role.nombre)) &&
    (roles.data||[]).some((role)=>privileged(role.nombre));
  const { error } = await db.rpc('lms_set_user_roles', {
    p_actor: actor.id, p_user: Number(userId), p_primary: primaryId, p_roles: roleIds,
  });
  fail(error);
  let temporaryPassword;
  if(firstPrivilegedRole&&!options.preserveKnownPassword){
    const reset=await require('./usuarios.service').resetPassword(userId);
    temporaryPassword=reset.temporary_password;
  }
  return { role_ids: roleIds, primary_role_id: primaryId, ...(temporaryPassword?{temporary_password:temporaryPassword}:{}) };
}
async function setScopes(userId, body, actor) {
  rbac.assertPermission(actor, 'roles.manage');
  if(!rbac.hasRole(actor,'Administrador'))throw new AppError('Solo administradores pueden asignar alcances',403);
  const scopes = Array.isArray(body.scopes) ? body.scopes : [];
  if (scopes.length > 100 || scopes.some((scope) => !['campana','curso','grupo'].includes(scope.tipo) || !clean(scope.valor))) {
    throw new AppError('Asignaciones de alcance no válidas', 400);
  }
  const { error } = await db.from('lms_usuario_alcances').delete().eq('usuario_id', Number(userId));
  fail(error);
  if (scopes.length) {
    const response = await db.from('lms_usuario_alcances').insert(scopes.map((scope) => ({ usuario_id: Number(userId), tipo: scope.tipo, valor: clean(scope.valor) })));
    fail(response.error);
  }
  await rbac.audit(actor.id, Number(userId), 'scopes.update', { scopes });
  return scopes;
}
async function getScopes(userId) {
  const result=await db.from('lms_usuario_alcances').select('tipo,valor').eq('usuario_id',Number(userId));
  fail(result.error);return result.data||[];
}
async function setPermission(roleId, key, enabled, actor) {
  rbac.assertPermission(actor, 'permissions.manage');
  if(!rbac.hasRole(actor,'Administrador'))throw new AppError('Solo administradores pueden modificar la matriz de permisos',403);
  if(typeof enabled!=='boolean')throw new AppError('Indica si el permiso debe activarse o desactivarse',400);
  const role = await db.from('roles').select('nombre').eq('id', roleId).single();
  fail(role.error);
  if (role.data.nombre === 'Administrador' && enabled === false) throw new AppError('No se pueden retirar permisos al rol Administrador', 409);
  if(role.data.nombre!=='Administrador'&&enabled===true&&['roles.manage','permissions.manage','settings.manage'].includes(key))throw new AppError('Ese permiso es exclusivo de administradores',400);
  if (role.data.nombre === 'Estudiante' && enabled === true && key !== 'courses.read') throw new AppError('El rol Estudiante no admite permisos administrativos', 400);
  const result = enabled
    ? await db.from('lms_rol_permisos').upsert({ rol_id: Number(roleId), permiso: key }, { onConflict: 'rol_id,permiso' })
    : await db.from('lms_rol_permisos').delete().eq('rol_id', Number(roleId)).eq('permiso', key);
  fail(result.error);
  await rbac.audit(actor.id, null, 'permissions.update', { role_id: Number(roleId), key, enabled: Boolean(enabled) });
}
async function history(limit = 100) {
  const result = await db.from('lms_acceso_auditoria').select('*').order('created_at', { ascending: false }).limit(Math.min(Number(limit) || 100, 200));
  fail(result.error);
  return result.data;
}
module.exports = { catalogs, saveCatalog, deleteCatalog, setRoles, setScopes, getScopes, setPermission, history };
