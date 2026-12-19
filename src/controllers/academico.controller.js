const path = require('path');
const crypto = require('crypto');

const academicoService = require('../services/academico.service');
const supabase = require('../services/supabase.service');
const AppError = require('../utils/AppError');
const estudianteService = require('../services/estudiante.service');
const rbac=require('../services/rbac.service');

const assertCourseManager=async(user,id)=>{
  if(rbac.hasRole(user,'Administrador'))return;
  const course=await academicoService.getCurso(id);
  if(Number(course.creado_por)===Number(user.id))return;
  rbac.assertScope(user,'curso',id);
};

const ok = (res, data, message) => res.json({ ok: true, message, data });
const IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const listarCursos = async (req, res) => {
  const rol = req.user.rol && req.user.rol.nombre;
  if (rol === 'Estudiante') {
    const ids = await estudianteService.getAssignedCourseIds(req.user.id);
    return ok(res, ids.length ? await academicoService.listCursosByIds(ids) : []);
  }
  const filters = rbac.hasPermission(req.user,'courses.create') ? req.query : { ...req.query, estado: 'Publicado' };
  const courses=await academicoService.listCursos(filters);
  return ok(res, rbac.hasRole(req.user,'Administrador')?courses:courses.filter((course)=>Number(course.creado_por)===Number(req.user.id)||req.user.scopes?.some((scope)=>scope.tipo==='curso'&&Number(scope.valor)===Number(course.id))));
};
const listarCursosPublicos = async (req, res) => ok(res, await academicoService.listPublicCourses(req.query));
const obtenerCurso = async (req, res) => {await assertCourseManager(req.user,req.params.id);return ok(res, await academicoService.getCursoEstructura(req.params.id));};
const obtenerCursoPublicado = async (req, res) => {
  if (req.user.rol && req.user.rol.nombre === 'Estudiante') {
    const ids = await estudianteService.getAssignedCourseIds(req.user.id);
    if (!ids.includes(Number(req.params.id))) throw new AppError('Este curso no esta asignado al estudiante', 403);
  }
  return ok(res, await academicoService.getCursoEstructura(req.params.id, { publicado: true, usuarioId: req.user.id }));
};
const crearCurso = async (req, res) => {if(req.body.estado==='Publicado')rbac.assertPermission(req.user,'courses.publish');res.status(201).json({ ok: true, data: await academicoService.createCurso(req.body, req.user.id) });};
const actualizarCurso = async (req, res) => {await assertCourseManager(req.user,req.params.id);if(req.body.estado==='Publicado')rbac.assertPermission(req.user,'courses.publish');return ok(res, await academicoService.updateCurso(req.params.id, req.body), 'Curso actualizado');};
const eliminarCurso = async (req, res) => {await assertCourseManager(req.user,req.params.id);return ok(res, await academicoService.deleteCurso(req.params.id), 'Curso eliminado');};
const duplicarCurso = async (req, res) => {await assertCourseManager(req.user,req.params.id);return res.status(201).json({ ok: true, data: await academicoService.duplicateCurso(req.params.id, req.user.id) });};
const obtenerEstudiantesCurso = async (req, res) => ok(res, await estudianteService.getCourseStudents(req.params.id));
const asignarEstudiantesCurso = async (req, res) => ok(res, await estudianteService.setCourseStudents(req.params.id, req.body.usuario_ids, req.user.id), 'Estudiantes asignados');

const subirPortadaCurso = async (req, res) => {
  if (!req.file) throw new AppError('Debes seleccionar una imagen de portada', 400);
  if (!IMAGE_MIME_TYPES.has(req.file.mimetype)) {
    throw new AppError('Solo puedes subir imagenes JPG, PNG o WEBP como portada', 400);
  }

  const safeName = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `curso-portadas/${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${safeName}`;

  const { error } = await supabase.storage.from('lms-recursos').upload(storagePath, req.file.buffer, {
    contentType: req.file.mimetype,
    upsert: false,
  });
  if (error) throw new AppError('No se pudo subir la portada a Supabase', 500, error.message);

  const { data: publicData } = supabase.storage.from('lms-recursos').getPublicUrl(storagePath);

  res.status(201).json({
    ok: true,
    data: {
      bucket: 'lms-recursos',
      path: storagePath,
      url: publicData.publicUrl,
    },
  });
};

const listarModulos = async (req, res) => ok(res, await academicoService.listModulos(req.query.curso_id));
const crearModulo = async (req, res) => res.status(201).json({ ok: true, data: await academicoService.createModulo(req.body) });
const actualizarModulo = async (req, res) => {if(req.body.curso_id)await assertCourseManager(req.user,req.body.curso_id);return ok(res, await academicoService.updateModulo(req.params.id, req.body), 'Modulo actualizado');};
const eliminarModulo = async (req, res) => ok(res, await academicoService.deleteModulo(req.params.id), 'Modulo eliminado');
const ordenarModulo = async (req, res) => ok(res, await academicoService.reorderModulo(req.params.id, req.body.direction), 'Orden actualizado');

const listarLecciones = async (req, res) => ok(res, await academicoService.listLecciones(req.query.modulo_id));
const crearLeccion = async (req, res) => res.status(201).json({ ok: true, data: await academicoService.createLeccion(req.body) });
const actualizarLeccion = async (req, res) => {
  if(req.body.modulo_id){const location=await supabase.from('modulos').select('curso_id').eq('id',req.body.modulo_id).maybeSingle();if(location.error||!location.data)throw new AppError('Módulo no válido',400);await assertCourseManager(req.user,location.data.curso_id);}
  return ok(res, await academicoService.updateLeccion(req.params.id, req.body), 'Leccion actualizada');
};
const eliminarLeccion = async (req, res) => ok(res, await academicoService.deleteLeccion(req.params.id), 'Leccion eliminada');
const ordenarLeccion = async (req, res) => ok(res, await academicoService.reorderLeccion(req.params.id, req.body.direction), 'Orden actualizado');

const subirArchivo = async (req, res) => {
  if (!req.file) throw new AppError('Debes seleccionar un archivo', 400);
  const leccionId = Number(req.params.id);
  const cursoId = Number(req.body.curso_id);
  const moduloId = Number(req.body.modulo_id);
  const location=await supabase.from('lecciones').select('modulo_id').eq('id',leccionId).maybeSingle();
  if(location.error||!location.data||Number(location.data.modulo_id)!==moduloId)throw new AppError('El archivo no corresponde al paso indicado',400);
  const module=await supabase.from('modulos').select('curso_id').eq('id',moduloId).maybeSingle();
  if(module.error||!module.data||Number(module.data.curso_id)!==cursoId)throw new AppError('El archivo no corresponde al curso indicado',400);
  const safeName = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `${cursoId}/${moduloId}/${leccionId}/${Date.now()}-${safeName}`;

  const { error } = await supabase.storage.from('lms-recursos').upload(storagePath, req.file.buffer, {
    contentType: req.file.mimetype,
    upsert: false,
  });
  if (error) throw new AppError('No se pudo subir el archivo', 500, error.message);

  const { data: publicData } = supabase.storage.from('lms-recursos').getPublicUrl(storagePath);
  const recurso = await academicoService.saveRecurso({
    curso_id: cursoId,
    modulo_id: moduloId,
    leccion_id: leccionId,
    nombre_original: req.file.originalname,
    nombre_interno: path.basename(storagePath),
    tipo_archivo: req.file.mimetype,
    tamano_bytes: req.file.size,
    url: publicData.publicUrl,
    storage_path: storagePath,
    subido_por: req.user.id,
  });
  res.status(201).json({ ok: true, data: recurso });
};

const completarLeccion = async (req, res) => {
  if (req.user.rol?.nombre !== 'Estudiante') throw new AppError('Solo estudiantes pueden registrar avance', 403);
  if (req.user.rol && req.user.rol.nombre === 'Estudiante' && !(await estudianteService.isLessonAssigned(req.user.id, req.params.id))) {
    throw new AppError('Esta leccion no pertenece a un curso asignado', 403);
  }
  if (req.user.rol && req.user.rol.nombre === 'Estudiante') {
    const evaluacionesService = require('../services/evaluaciones.service');
    await evaluacionesService.assertLessonUnlocked(req.user.id, req.params.id);
  }
  const lesson = await supabase.from('lecciones').select('tipo_contenido,html_min_visible_seconds').eq('id', req.params.id).maybeSingle();
  if (lesson.error) throw new AppError('No se pudo verificar el tipo del paso', 503, lesson.error.message);
  if (lesson.data?.tipo_contenido === 'SCORM') throw new AppError('El avance SCORM se registra desde el paquete', 400);
  if (lesson.data?.tipo_contenido === 'HTML' && req.body.completado !== false) {
    const tracking = require('../services/html-tracking.service');
    await tracking.assertAccess(req.user.id, req.params.id);
    if (req.body.html_session_id) await tracking.sync(req.user.id, req.params.id, req.body.html_session_id, 'stop');
    const state = await tracking.progress(req.user.id, req.params.id);
    if (Number(state?.visible_seconds || 0) < Number(lesson.data.html_min_visible_seconds || 0)) {
      throw new AppError('Permanece en este material el tiempo mínimo antes de marcarlo como completado', 409);
    }
  }
  return ok(res, await academicoService.completeLeccion(req.user.id, req.params.id, req.body.completado !== false));
};

const seguirHtml = async (req, res) => {
  const tracking = require('../services/html-tracking.service');
  return ok(res, await tracking.sync(req.user.id, req.params.id, req.body.session_id, req.body.event));
};

module.exports = {
  listarCursos, listarCursosPublicos, obtenerCurso, obtenerCursoPublicado, crearCurso, actualizarCurso, eliminarCurso, duplicarCurso, obtenerEstudiantesCurso, asignarEstudiantesCurso,
  subirPortadaCurso,
  listarModulos, crearModulo, actualizarModulo, eliminarModulo, ordenarModulo,
  listarLecciones, crearLeccion, actualizarLeccion, eliminarLeccion, ordenarLeccion,
  subirArchivo, completarLeccion, seguirHtml, assertCourseManager,
};
