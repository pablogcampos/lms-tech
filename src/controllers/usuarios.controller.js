const usuariosService = require('../services/usuarios.service');
const estudianteService = require('../services/estudiante.service');
const identityService = require('../services/identity.service');
const scope = require('../services/access-scope.service');

const listarUsuarios = async (req, res) => {
  const usuarios = await scope.filterUsers(await usuariosService.getUsuarios(),req.user);

  res.json({
    ok: true,
    data: usuarios,
  });
};

const obtenerUsuario = async (req, res) => {
  await scope.assertUser(req.params.id,req.user);
  const usuario = await usuariosService.getUsuarioById(req.params.id);

  res.json({
    ok: true,
    data: usuario,
  });
};

const crearUsuario = async (req, res) => {
  if(!require('../services/rbac.service').hasRole(req.user,'Administrador'))require('../services/rbac.service').assertScope(req.user,'campana',req.body.Campaña);
  const selectedRole=req.body.rol_id
    ? (await require('../services/roles.service').getRolById(req.body.rol_id)).nombre : 'Estudiante';
  if(selectedRole!=='Estudiante'||(req.body.role_ids||[]).length>1)
    require('../services/rbac.service').assertPermission(req.user,'roles.manage');
  if((selectedRole!=='Estudiante'||(req.body.role_ids||[]).length>1)&&String(req.body.password||'').length<8)
    throw new (require('../utils/AppError'))('Las cuentas de gestión requieren una contraseña de al menos 8 caracteres',400);
  const usuario = await usuariosService.createUsuario(req.body, req.user.id);
  if (Array.isArray(req.body.role_ids) && req.body.role_ids.length > 1) {
    await identityService.setRoles(usuario.id,{primary_role_id:req.body.rol_id,role_ids:req.body.role_ids},req.user,{preserveKnownPassword:true});
  }

  res.status(201).json({
    ok: true,
    message: 'Usuario creado correctamente',
    data: usuario,
  });
};

const validarDuplicadosImportacion = async (req, res) => {
  const duplicados = await usuariosService.findExistingUserDnis(req.body.dnis, req.body.rol);
  const existentes = await usuariosService.findExistingPeople(req.body.dnis);
  res.json({ ok: true, data: { duplicados, existentes } });
};

const importarUsuarios = async (req, res) => {
  const usuarios = await usuariosService.createUsuariosFromTemplate(req.body, req.user);
  res.status(201).json({
    ok: true,
    message: `Se procesaron ${usuarios.created} usuarios y ${usuarios.updated} roles`,
    data: { creados: usuarios.created, roles_agregados: usuarios.updated, credenciales: usuarios.credentials },
  });
};

const actualizarUsuario = async (req, res) => {
  await scope.assertUser(req.params.id,req.user);
  if(req.body.Campaña&&!require('../services/rbac.service').hasRole(req.user,'Administrador'))require('../services/rbac.service').assertScope(req.user,'campana',req.body.Campaña);
  const usuario = await usuariosService.updateUsuario(req.params.id, req.body);

  res.json({
    ok: true,
    message: 'Usuario actualizado correctamente',
    data: usuario,
  });
};

const resetearPassword = async (req, res) => {
  await scope.assertUser(req.params.id,req.user);
  const target=await usuariosService.getUsuarioById(req.params.id);
  if(target.rol?.nombre==='Administrador')require('../services/rbac.service').assertPermission(req.user,'roles.manage');
  const usuario = await usuariosService.resetPassword(req.params.id);

  res.json({
    ok: true,
    message: 'Se generó una contraseña temporal. Compártela por un canal seguro.',
    data: usuario,
  });
};

const eliminarUsuario = async (req, res) => {
  const usuario = await usuariosService.deleteUsuario(req.params.id);

  res.json({
    ok: true,
    message: 'Usuario eliminado correctamente',
    data: usuario,
  });
};

const obtenerAsignaciones = async (req, res) => {
  await scope.assertUser(req.params.id,req.user);
  res.json({ ok: true, data: await estudianteService.getAssignments(req.params.id) });
};

const guardarAsignaciones = async (req, res) => {
  await scope.assertUser(req.params.id,req.user);
  const data = await estudianteService.setAssignments(req.params.id, req.body.curso_ids, req.user.id);
  res.json({ ok: true, message: 'Cursos asignados correctamente', data });
};

module.exports = {
  listarUsuarios,
  obtenerUsuario,
  crearUsuario,
  importarUsuarios,
  validarDuplicadosImportacion,
  actualizarUsuario,
  resetearPassword,
  eliminarUsuario,
  obtenerAsignaciones,
  guardarAsignaciones,
};
