const { Router } = require('express');

const usuariosController = require('../controllers/usuarios.controller');
const { requireAuth } = require('../middlewares/auth.middleware');
const { authorizePermission } = require('../middlewares/role.middleware');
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

router.post('/import/duplicates', authorizePermission('users.create'), validateImportDnis, asyncHandler(usuariosController.validarDuplicadosImportacion));
router.post('/import', authorizePermission('users.create'), validateImportUsuarios, asyncHandler(usuariosController.importarUsuarios));
router.post('/dni-access', authorizePermission('users.create'), asyncHandler(async(req,res)=>{res.set('Cache-Control','no-store');res.json({ok:true,data:await require('../services/manual-dni.service').activate(req.body,req.user.id)});}));
router.put('/:id/dni-access', authorizePermission('users.update'), validateUsuarioId, asyncHandler(async(req,res)=>{res.set('Cache-Control','no-store');res.json({ok:true,data:await require('../services/manual-dni.service').configure(req.params.id,req.body,req.user.id)});}));
router.get('/', authorizePermission('users.read'), asyncHandler(usuariosController.listarUsuarios));
router.get('/:id', authorizePermission('users.read'), validateUsuarioId, asyncHandler(usuariosController.obtenerUsuario));
router.get('/:id/asignaciones', authorizePermission('enrollments.manage'), validateUsuarioId, asyncHandler(usuariosController.obtenerAsignaciones));
router.post('/', authorizePermission('users.create'), validateCreateUsuario, asyncHandler(usuariosController.crearUsuario));
router.put('/:id', authorizePermission('users.update'), validateUsuarioId, validateUpdateUsuario, asyncHandler(usuariosController.actualizarUsuario));
router.put('/:id/asignaciones', authorizePermission('enrollments.manage'), validateUsuarioId, asyncHandler(usuariosController.guardarAsignaciones));
router.put('/:id/reset-password', authorizePermission('users.update'), validateUsuarioId, asyncHandler(usuariosController.resetearPassword));
router.delete('/:id', authorizePermission('users.update'), validateUsuarioId, asyncHandler(async(req,res)=>res.status(405).json({ok:false,message:'Desactiva la cuenta para conservar el historial académico'})));

module.exports = router;
