const { Router } = require('express');
const multer = require('multer');
const controller = require('../controllers/evaluaciones.controller');
const { requireAuth } = require('../middlewares/auth.middleware');
const { authorizeRoles,authorizePermission } = require('../middlewares/role.middleware');
const asyncHandler = require('../utils/asyncHandler');
const immersiveVoice = require('../services/immersive-voice.service');

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 }, fileFilter: (req, file, callback) => callback(null, /\.(pdf|doc|docx|ppt|pptx|jpg|jpeg|png|webp|xlsx|xls)$/i.test(file.originalname)) });
router.use(requireAuth);

router.get('/foros', asyncHandler(controller.listarForos));
router.post('/foros', authorizePermission('forums.create'), asyncHandler(controller.crearForo));
router.get('/foros/:id', asyncHandler(controller.obtenerForo));
router.put('/foros/:id', authorizePermission('forums.update'), asyncHandler(controller.actualizarForo));
router.post('/foros/:id/archivo', authorizePermission('forums.update'), upload.single('archivo'), asyncHandler(controller.subirArchivoForo));
router.patch('/foros/:id/orden', authorizePermission('forums.update'), asyncHandler(controller.ordenarForo));
router.delete('/foros/:id', authorizePermission('forums.delete'), asyncHandler(controller.eliminarForo));
router.post('/foros/:id/responder', authorizeRoles('Estudiante'), asyncHandler(controller.responderForo));
router.get('/foros/:id/resultados', asyncHandler(controller.resultadosForo));
router.patch('/foros/respuestas/:id/calificar', authorizePermission('grades.update'), asyncHandler(controller.calificarForo));
router.patch('/foros/respuestas/:id/moderar', authorizePermission('forums.moderate'), asyncHandler(controller.moderarForo));

router.get('/', asyncHandler(controller.listar));
router.post('/', authorizePermission('assessments.create'), asyncHandler(controller.crear));
router.get('/:id', asyncHandler(controller.obtener));
router.put('/:id', authorizePermission('assessments.update'), asyncHandler(controller.actualizar));
router.patch('/:id/orden', authorizePermission('assessments.update'), asyncHandler(controller.ordenar));
router.delete('/:id', authorizePermission('assessments.delete'), asyncHandler(controller.eliminar));
router.post('/:id/duplicar', authorizePermission('assessments.create'), asyncHandler(controller.duplicar));
router.post('/:id/intentos', authorizeRoles('Estudiante'), asyncHandler(controller.iniciarIntento));
router.post('/:id/intentos/:intentoId/enviar', authorizeRoles('Estudiante'), asyncHandler(controller.enviarIntento));
router.get('/:id/retroalimentaciones',authorizePermission('assessments.update'),asyncHandler(controller.listarFeedback));
router.post('/:id/retroalimentaciones/:preguntaOrden/:opcionOrden/generar',authorizePermission('assessments.update'),asyncHandler(controller.generarFeedback));
router.put('/:id/retroalimentaciones/:preguntaOrden/:opcionOrden',authorizePermission('assessments.update'),asyncHandler(controller.guardarFeedback));
router.get('/:id/intentos/:intentoId/inmersivo',authorizeRoles('Estudiante'),asyncHandler(controller.estadoInmersivo));
router.get('/:id/intentos/:intentoId/inmersivo/audio/:questionId/:sceneIndex',authorizeRoles('Estudiante'),asyncHandler(async(req,res)=>{
  const scene=await immersiveVoice.studentScene(req.user,req.params.id,req.params.intentoId,req.params.questionId,Number(req.params.sceneIndex));
  const result=await immersiveVoice.synthesize(scene);
  res.set({'Content-Type':result.mime,'Cache-Control':'private, max-age=3600','Content-Length':String(result.audio.length)}).send(result.audio);
}));
router.post('/:id/inmersivo/preview-audio',authorizePermission('assessments.update'),asyncHandler(async(req,res)=>{
  const scene=await immersiveVoice.previewScene(req.user,req.params.id,req.body);
  const result=await immersiveVoice.synthesize(scene);
  res.set({'Content-Type':result.mime,'Cache-Control':'no-store','Content-Length':String(result.audio.length)}).send(result.audio);
}));
router.post('/:id/intentos/:intentoId/inmersivo/confirmar',authorizeRoles('Estudiante'),asyncHandler(controller.confirmarInmersivo));
router.post('/:id/intentos/:intentoId/inmersivo/finalizar',authorizeRoles('Estudiante'),asyncHandler(controller.finalizarInmersivo));
router.get('/:id/resultados', authorizePermission('grades.read'), asyncHandler(controller.resultados));
router.patch('/respuestas/:id/calificar', authorizePermission('grades.update'), asyncHandler(controller.calificarRespuesta));

module.exports = router;
