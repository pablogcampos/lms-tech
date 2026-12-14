const { Router } = require('express');

const rolesController = require('../controllers/roles.controller');
const { requireAuth } = require('../middlewares/auth.middleware');
const { authorizePermission,authorizeRoles } = require('../middlewares/role.middleware');
const asyncHandler = require('../utils/asyncHandler');
const {
  validateRolId,
  validateCreateRol,
  validateUpdateRol,
} = require('../validations/roles.validation');

const router = Router();

router.use(requireAuth);

router.get('/', authorizePermission('users.read'), asyncHandler(rolesController.listarRoles));
router.post('/', authorizeRoles('Administrador'), authorizePermission('roles.manage'), validateCreateRol, asyncHandler(rolesController.crearRol));
router.put('/:id', authorizeRoles('Administrador'), authorizePermission('roles.manage'), validateRolId, validateUpdateRol, asyncHandler(rolesController.actualizarRol));
router.delete('/:id', authorizeRoles('Administrador'), authorizePermission('roles.manage'), validateRolId, asyncHandler(rolesController.eliminarRol));

module.exports = router;
