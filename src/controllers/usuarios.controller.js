const usuariosService = require('../services/usuarios.service');
const estudianteService = require('../services/estudiante.service');

const listarUsuarios = async (req, res) => {
  const usuarios = await usuariosService.getUsuarios();

  res.json({
    ok: true,
    data: usuarios,
  });
};

const obtenerUsuario = async (req, res) => {
  const usuario = await usuariosService.getUsuarioById(req.params.id);

  res.json({
    ok: true,
    data: usuario,
  });
};

const crearUsuario = async (req, res) => {
  const usuario = await usuariosService.createUsuario(req.body, req.user.id);

  res.status(201).json({
    ok: true,
    message: 'Usuario creado correctamente',
    data: usuario,
  });
};

const validarDuplicadosImportacion = async (req, res) => {
  const duplicados = await usuariosService.findExistingUserDnis(req.body.dnis, req.body.rol);
  res.json({ ok: true, data: { duplicados } });
};

const importarUsuarios = async (req, res) => {
  const usuarios = await usuariosService.createUsuariosFromTemplate(req.body, req.user.id);
  res.status(201).json({
    ok: true,
    message: `Se crearon ${usuarios.length} usuarios correctamente`,
    data: { creados: usuarios.length },
  });
};

const actualizarUsuario = async (req, res) => {
  const usuario = await usuariosService.updateUsuario(req.params.id, req.body);

  res.json({
    ok: true,
    message: 'Usuario actualizado correctamente',
    data: usuario,
  });
};

const resetearPassword = async (req, res) => {
  const usuario = await usuariosService.resetPassword(req.params.id, '1234');

  res.json({
    ok: true,
    message: 'Contrasena reseteada a 1234',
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
  res.json({ ok: true, data: await estudianteService.getAssignments(req.params.id) });
};

const guardarAsignaciones = async (req, res) => {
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
