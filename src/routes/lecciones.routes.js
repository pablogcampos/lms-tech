const { Router } = require('express');
const multer = require('multer');
const controller = require('../controllers/academico.controller');
const { requireAuth } = require('../middlewares/auth.middleware');
const { authorizeRoles,authorizePermission } = require('../middlewares/role.middleware');
const {requireLessonCourse}=require('../middlewares/course-scope.middleware');
const asyncHandler = require('../utils/asyncHandler');

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    const allowed = /\.(pdf|doc|docx|xls|xlsx|ppt|pptx|jpg|jpeg|png|webp|mp4|mov|webm|zip)$/i;
    callback(null, allowed.test(file.originalname));
  },
});

router.use(requireAuth);
router.post('/:id/html-tracking', authorizeRoles('Estudiante'), asyncHandler(controller.seguirHtml));
router.patch('/:id/completar', authorizeRoles('Estudiante'), asyncHandler(controller.completarLeccion));
router.get('/', authorizePermission('courses.update'),requireLessonCourse, asyncHandler(controller.listarLecciones));
router.post('/', authorizePermission('courses.update'),requireLessonCourse, asyncHandler(controller.crearLeccion));
router.post('/:id/archivo', authorizePermission('courses.update'),requireLessonCourse, upload.single('archivo'), asyncHandler(controller.subirArchivo));
router.put('/:id', authorizePermission('courses.update'),requireLessonCourse, asyncHandler(controller.actualizarLeccion));
router.patch('/:id/orden', authorizePermission('courses.update'),requireLessonCourse, asyncHandler(controller.ordenarLeccion));
router.delete('/:id', authorizePermission('courses.update'),requireLessonCourse, asyncHandler(controller.eliminarLeccion));

module.exports = router;
