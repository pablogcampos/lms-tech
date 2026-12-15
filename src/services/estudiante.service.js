const crypto = require('crypto');

const supabase = require('./supabase.service');
const AppError = require('../utils/AppError');

const throwSupabaseError = (error) => {
  if (error) throw new AppError('Error al consultar Supabase', 500, error.message);
};

const buildCertificateCode = (usuarioId, cursoId) => (
  `IALS-${usuarioId}-${cursoId}-${crypto.createHash('sha1').update(`${usuarioId}:${cursoId}`).digest('hex').slice(0, 8).toUpperCase()}`
);

const DEFAULT_CERTIFICATE_TEMPLATE = {
  nombre: 'Diploma Techcenter+',
  titulo: 'Diploma de finalizacion de curso',
  subtitulo: '{{curso}}',
  cuerpo: 'Certificado emitido para {{nombre}} el {{fecha}}.',
  firma_nombre: 'Pablo Gutierrez Campos',
  firma_cargo: 'Director General',
  color_principal: '#00d8ff',
  fondo_url: '/assets/certificates/ials-diploma-template.png',
};

const formatCertificateDate = (value) => {
  const date = value ? new Date(value) : new Date();
  return new Intl.DateTimeFormat('es-PE', { day: '2-digit', month: 'long', year: 'numeric' }).format(date);
};

const replaceCertificatePlaceholders = (value, fields) => String(value || '')
  .replaceAll('{{nombre}}', fields.nombre)
  .replaceAll('{{curso}}', fields.curso)
  .replaceAll('{{fecha}}', fields.fecha);

const applyCertificateTemplate = (template, certificate, user) => {
  const base = template || DEFAULT_CERTIFICATE_TEMPLATE;
  const fields = {
    nombre: user?.Nombres || user?.usuario || 'Participante',
    curso: certificate.curso?.nombre || 'Curso finalizado',
    fecha: formatCertificateDate(certificate.emitido_at),
  };
  return {
    ...base,
    titulo_render: replaceCertificatePlaceholders(base.titulo, fields),
    subtitulo_render: replaceCertificatePlaceholders(base.subtitulo, fields),
    cuerpo_render: replaceCertificatePlaceholders(base.cuerpo, fields),
    participante: fields.nombre,
    curso_finalizado: fields.curso,
    fecha_emision: fields.fecha,
  };
};

const isCertificateSchemaError = (error) => {
  if (!error) return false;
  const message = [error.message, error.details, error.hint, error.code].filter(Boolean).join(' ');
  return /schema cache|column .*does not exist|Could not find .* column|PGRST204|42703|codigo|emitido_at/i.test(message);
};

const getAssignedCourseIds = async (usuarioId) => {
  const { data, error } = await supabase
    .from('curso_asignaciones')
    .select('curso_id')
    .eq('usuario_id', usuarioId)
    .neq('estado', 'Cancelado');
  throwSupabaseError(error);
  return data.map((item) => Number(item.curso_id));
};

const getAssignedCoursesProgress = async (usuarioId) => {
  const { data: assignments, error } = await supabase
    .from('curso_asignaciones')
    .select('id,estado,assigned_at,curso:cursos(*)')
    .eq('usuario_id', usuarioId)
    .neq('estado', 'Cancelado')
    .order('assigned_at', { ascending: false });
  throwSupabaseError(error);

  const courses = assignments.filter((item) => item.curso && item.curso.estado === 'Publicado');
  if (!courses.length) return [];

  const courseIds = courses.map((item) => item.curso.id);
  const { data: modules, error: modulesError } = await supabase.from('modulos').select('id,curso_id').in('curso_id', courseIds).eq('estado', 'Publicado');
  throwSupabaseError(modulesError);
  const moduleIds = modules.map((item) => item.id);
  let lessons = [];
  if (moduleIds.length) {
    const result = await supabase.from('lecciones').select('id,modulo_id,tipo_contenido,tiempo_estimado_min').in('modulo_id', moduleIds).eq('estado', 'Publicado');
    throwSupabaseError(result.error);
    lessons = result.data;
  }
  let progress = [];
  if (lessons.length) {
    const result = await supabase.from('progreso_lecciones').select('leccion_id,completado').eq('usuario_id', usuarioId).in('leccion_id', lessons.map((item) => item.id));
    throwSupabaseError(result.error);
    progress = result.data;
  }
  const completedIds = new Set(progress.filter((item) => item.completado).map((item) => Number(item.leccion_id)));
  const moduleCourse = new Map(modules.map((item) => [Number(item.id), Number(item.curso_id)]));

  const evaluacionesService = require('./evaluaciones.service');
  const { visibleCourseActivities } = require('./course-journey-activities');
  return Promise.all(courses.map(async (assignment) => {
    const courseModules = modules.filter((module) => Number(module.curso_id) === Number(assignment.curso.id));
    const courseLessons = lessons.filter((lesson) => moduleCourse.get(Number(lesson.modulo_id)) === Number(assignment.curso.id));
    const completedLessons = courseLessons.filter((lesson) => completedIds.has(Number(lesson.id))).length;
    const completedMinutes = courseLessons.filter((lesson) => completedIds.has(Number(lesson.id))).reduce((sum, lesson) => sum + Number(lesson.tiempo_estimado_min || 0), 0);
    const courseMinutes = courseLessons.reduce((sum, lesson) => sum + Number(lesson.tiempo_estimado_min || 0), 0);
    const activities = visibleCourseActivities(courseModules, courseLessons, await evaluacionesService.courseActivities(assignment.curso.id, usuarioId));
    const completedActivities = activities.filter((activity) => activity.completada).length;
    const total = courseLessons.length + activities.length;
    const completed = completedLessons + completedActivities;
    const avance = total ? Math.round((completed / total) * 100) : 0;
    return { ...assignment.curso, duracion_estimada_min: courseMinutes || Number(assignment.curso.duracion_estimada_min || 0), asignacion_id: assignment.id, assigned_at: assignment.assigned_at, cantidad_modulos: courseModules.length, total_lecciones: total, lecciones_completadas: completed, total_actividades: activities.length, actividades_completadas: completedActivities, minutos_completados: completedMinutes, avance };
  }));
};

const certificateSyncs = new Map();
const syncCertificates = async (usuarioId, courses) => {
  if (certificateSyncs.has(usuarioId)) return certificateSyncs.get(usuarioId);
  const pending = syncCertificatesForUser(usuarioId, courses);
  certificateSyncs.set(usuarioId, pending);
  try { return await pending; } finally { certificateSyncs.delete(usuarioId); }
};
const syncCertificatesForUser = async (usuarioId, courses) => {
  const completed = courses.filter((course) => course.total_lecciones > 0 && course.avance === 100);
  const issuer = require('./certificate-issuance.service');
  for (const course of completed) {
    await issuer.issueCertificate(usuarioId, course);
    await supabase.from('curso_asignaciones').update({ estado: 'Completado' }).eq('usuario_id', usuarioId).eq('curso_id', course.id);
  }
  const { data: legacy, error } = await supabase.from('certificados').select('curso_id').eq('usuario_id', usuarioId).eq('estado', 'Emitido').is('pdf_path', null);
  throwSupabaseError(error);
  const completedIds = new Set(completed.map(course => Number(course.id)));
  for (const certificate of legacy || []) {
    if (completedIds.has(Number(certificate.curso_id))) continue;
    await issuer.issueCertificate(usuarioId, courses.find(course => Number(course.id) === Number(certificate.curso_id)) || { id: certificate.curso_id, total_lecciones: 0, avance: 0 });
  }
};

const getDashboard = async (usuarioId) => {
  const courses = await getAssignedCoursesProgress(usuarioId);
  await syncCertificates(usuarioId, courses);
  const completed = courses.filter((course) => course.total_lecciones > 0 && course.avance === 100);
  const { data: issued, error: issuedError } = await supabase.from('certificados').select('id').eq('usuario_id', usuarioId).eq('estado', 'Emitido');
  throwSupabaseError(issuedError);
  const totalMinutes = courses.reduce((sum, course) => sum + course.minutos_completados, 0);
  const totalLessons = courses.reduce((sum, course) => sum + course.total_lecciones, 0);
  const completedLessons = courses.reduce((sum, course) => sum + course.lecciones_completadas, 0);
  const featured = courses.find((course) => course.avance < 100) || courses[0] || null;
  return {
    cursosAsignados: courses.length,
    cursosCompletados: completed.length,
    cursosPendientes: courses.length - completed.length,
    horasCapacitacion: Math.round((totalMinutes / 60) * 10) / 10,
    certificadosObtenidos: issued.length,
    notaPromedio: 0,
    rankingPersonal: 0,
    avanceGeneral: totalLessons ? Math.round((completedLessons / totalLessons) * 100) : 0,
    pasosCompletados: completedLessons,
    pasosTotales: totalLessons,
    cursoDestacado: featured,
    cursos: courses,
  };
};

const getEvaluations = async (usuarioId) => {
  const evaluacionesService = require('./evaluaciones.service');
  return evaluacionesService.listStudent(usuarioId);
};

const getCertificates = async (usuarioId) => {
  const courses = await getAssignedCoursesProgress(usuarioId);
  await syncCertificates(usuarioId, courses);
  const { data, error } = await supabase.from('certificados').select('id,codigo,emitido_at,finalizado_at,estado,pdf_path,plantilla_snapshot,curso:cursos(id,nombre,categoria)').eq('usuario_id', usuarioId).eq('estado', 'Emitido').order('emitido_at', { ascending: false });
  const { data: user } = await supabase.from('usuarios').select('id,"Nombres",usuario').eq('id', usuarioId).maybeSingle();
  const enrich = async (certificates) => {
    if (!certificates.length) return [];
    return certificates.map(({ pdf_path, plantilla_snapshot, ...certificate }) => {
      return {
        ...certificate,
        pdf_disponible: Boolean(pdf_path),
        plantilla: plantilla_snapshot ? { ...plantilla_snapshot.fields, fondo_url: plantilla_snapshot.image_url, fecha_emision: plantilla_snapshot.fields.date } : applyCertificateTemplate(DEFAULT_CERTIFICATE_TEMPLATE, certificate, user),
      };
    });
  };
  if (!error) return enrich(data || []);
  if (!isCertificateSchemaError(error)) throwSupabaseError(error);

  const fallback = await supabase.from('certificados').select('id,curso_id,fecha_emision,curso:cursos(id,nombre,categoria)').eq('usuario_id', usuarioId);
  if (fallback.error) {
    if (isCertificateSchemaError(fallback.error)) return [];
    throwSupabaseError(fallback.error);
  }
  return enrich(fallback.data.map((certificate) => ({
    ...certificate,
    codigo: buildCertificateCode(usuarioId, certificate.curso_id || certificate.curso?.id),
    emitido_at: certificate.emitido_at || certificate.fecha_emision || null,
  })));
};

const finishCourse = async (usuarioId, cursoId) => {
  const courseId = Number(cursoId);
  if (!Number.isInteger(courseId)) throw new AppError('Curso invalido', 400);

  const courses = await getAssignedCoursesProgress(usuarioId);
  const course = courses.find((item) => Number(item.id) === courseId);
  if (!course) throw new AppError('Curso no asignado al estudiante', 404);
  if (course.total_lecciones <= 0 || course.avance < 100) {
    throw new AppError('Completa todos los pasos del curso antes de generar el certificado', 400);
  }

  await syncCertificates(usuarioId, courses);
  const certificates = await getCertificates(usuarioId);
  const certificate = certificates.find((item) => Number(item.curso?.id || item.curso_id) === courseId);
  if (!certificate) throw new AppError('El certificado aún no está disponible. Comprueba la configuración de certificación del curso.', 422);
  if (!certificate.pdf_disponible) throw new AppError('El curso está completado, pero el PDF institucional aún no está disponible. Solicita a un administrador que revise la configuración de certificados.', 422);
  return certificate;
};

const getAssignments = async (usuarioId) => {
  const { data, error } = await supabase.from('curso_asignaciones').select('curso_id').eq('usuario_id', usuarioId).neq('estado', 'Cancelado');
  throwSupabaseError(error);
  return data.map((item) => item.curso_id);
};

const setAssignments = async (usuarioId, courseIds, assignedBy) => {
  const ids = [...new Set((courseIds || []).map(Number).filter(Number.isInteger))];
  const { error: deleteError } = await supabase.from('curso_asignaciones').delete().eq('usuario_id', usuarioId);
  throwSupabaseError(deleteError);
  if (ids.length) {
    const { error } = await supabase.from('curso_asignaciones').insert(ids.map((cursoId) => ({ usuario_id: usuarioId, curso_id: cursoId, asignado_por: assignedBy })));
    throwSupabaseError(error);
  }
  return ids;
};

const getCourseStudents = async (cursoId) => {
  const { data: role, error: roleError } = await supabase.from('roles').select('id').eq('nombre', 'Estudiante').maybeSingle();
  throwSupabaseError(roleError);
  if (!role) return [];
  const { data: users, error: usersError } = await supabase.from('usuarios').select('id,"Nombres",usuario,"Correo","Estado","Campaña",grupo,perfil_laboral_id,rol_id').order('Nombres');
  throwSupabaseError(usersError);
  const {data:memberships,error:membershipError}=await supabase.from('usuario_roles').select('usuario_id').eq('rol_id',role.id);
  throwSupabaseError(membershipError);
  const eligible=new Set((memberships||[]).map((item)=>Number(item.usuario_id)));
  const { data: assignments, error } = await supabase.from('curso_asignaciones').select('usuario_id').eq('curso_id', cursoId).neq('estado', 'Cancelado');
  throwSupabaseError(error);
  const selected = new Set(assignments.map((item) => Number(item.usuario_id)));
  return users.filter((user)=>Number(user.rol_id)===Number(role.id)||eligible.has(Number(user.id)))
    .map((user) => ({ ...user, asignado: selected.has(Number(user.id)) }));
};

const setCourseStudents = async (cursoId, usuarioIds, assignedBy) => {
  const ids = [...new Set((usuarioIds || []).map(Number).filter(Number.isInteger))];
  const { data: role, error: roleError } = await supabase.from('roles').select('id').eq('nombre', 'Estudiante').maybeSingle();
  throwSupabaseError(roleError);
  if (ids.length) {
    const { data: validUsers, error: usersError } = await supabase.from('usuarios').select('id,rol_id').in('id', ids);
    throwSupabaseError(usersError);
    const {data:memberships,error:membershipError}=await supabase.from('usuario_roles').select('usuario_id').eq('rol_id',role.id).in('usuario_id',ids);
    throwSupabaseError(membershipError);
    const eligible=new Set((memberships||[]).map((item)=>Number(item.usuario_id)));
    if (validUsers.length !== ids.length || validUsers.some((user)=>Number(user.rol_id)!==Number(role.id)&&!eligible.has(Number(user.id)))) throw new AppError('Solo se puede asignar el curso a usuarios con rol Estudiante', 400);
  }
  const { error: deleteError } = await supabase.from('curso_asignaciones').delete().eq('curso_id', cursoId);
  throwSupabaseError(deleteError);
  if (ids.length) {
    const { error } = await supabase.from('curso_asignaciones').insert(ids.map((usuarioId) => ({ usuario_id: usuarioId, curso_id: Number(cursoId), asignado_por: assignedBy })));
    throwSupabaseError(error);
  }
  return ids;
};

const isLessonAssigned = async (usuarioId, lessonId) => {
  const courseIds = await getAssignedCourseIds(usuarioId);
  if (!courseIds.length) return false;
  const { data, error } = await supabase.from('lecciones').select('modulo:modulos(curso_id)').eq('id', lessonId).maybeSingle();
  throwSupabaseError(error);
  return Boolean(data && data.modulo && courseIds.includes(Number(data.modulo.curso_id)));
};

module.exports = { getAssignedCourseIds, getDashboard, getEvaluations, getCertificates, finishCourse, getAssignments, setAssignments, getCourseStudents, setCourseStudents, isLessonAssigned };
