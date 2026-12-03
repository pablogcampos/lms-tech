const { Router } = require('express');

const usuariosController = require('../controllers/usuarios.controller');
const { requireAuth } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');
const asyncHandler = require('../utils/asyncHandler');
const {
  validateUsuarioId,
  validateCreateUsuario,
  validateImportUsuarios,
  validateImportDnis,
  validateUpdateUsuario,
} = require('../validations/usuarios.validation');

const router = Router();

router.use(requireAuth);

router.post('/import/duplicates', authorizeRoles('Administrador'), validateImportDnis, asyncHandler(usuariosController.validarDuplicadosImportacion));
router.post('/import', authorizeRoles('Administrador'), validateImportUsuarios, asyncHandler(usuariosController.importarUsuarios));
router.post('/dni-access', authorizeRoles('Administrador'), asyncHandler(async(req,res)=>{res.set('Cache-Control','no-store');res.json({ok:true,data:await require('../services/manual-dni.service').activate(req.body,req.user.id)});}));
router.put('/:id/dni-access', authorizeRoles('Administrador'), validateUsuarioId, asyncHandler(async(req,res)=>{res.set('Cache-Control','no-store');res.json({ok:true,data:await require('../services/manual-dni.service').configure(req.params.id,req.body,req.user.id)});}));
router.get('/', authorizeRoles('Administrador', 'Analista'), asyncHandler(usuariosController.listarUsuarios));
router.get('/:id', authorizeRoles('Administrador', 'Analista'), validateUsuarioId, asyncHandler(usuariosController.obtenerUsuario));
router.get('/:id/asignaciones', authorizeRoles('Administrador'), validateUsuarioId, asyncHandler(usuariosController.obtenerAsignaciones));
router.post('/', authorizeRoles('Administrador'), validateCreateUsuario, asyncHandler(usuariosController.crearUsuario));
router.put('/:id', authorizeRoles('Administrador'), validateUsuarioId, validateUpdateUsuario, asyncHandler(usuariosController.actualizarUsuario));
router.put('/:id/asignaciones', authorizeRoles('Administrador'), validateUsuarioId, asyncHandler(usuariosController.guardarAsignaciones));
router.put('/:id/reset-password', authorizeRoles('Administrador'), validateUsuarioId, asyncHandler(usuariosController.resetearPassword));
router.delete('/:id', authorizeRoles('Administrador'), validateUsuarioId, asyncHandler(usuariosController.eliminarUsuario));

module.exports = router;
