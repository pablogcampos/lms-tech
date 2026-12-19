const db = require('../config/supabase');
const AppError = require('../utils/AppError');
const student = require('./estudiante.service');
const evaluations = require('./evaluaciones.service');

const validEvents = new Set(['start', 'tick', 'stop']);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function assertAccess(userId, lessonId) {
  const id = Number(lessonId);
  if (!Number.isSafeInteger(id) || id < 1) throw new AppError('Paso inválido', 400);
  const result = await db.from('lecciones').select('id,modulo_id,tipo_contenido,html_min_visible_seconds').eq('id', id).maybeSingle();
  if (result.error) throw new AppError('No se pudo consultar el paso', 503, result.error.message);
  if (!result.data || result.data.tipo_contenido !== 'HTML') throw new AppError('Paso HTML no encontrado', 404);
  if (!(await student.isLessonAssigned(userId, id))) throw new AppError('El paso no pertenece a un curso asignado', 403);
  await evaluations.assertLessonUnlocked(userId, id);
  const moduleResult = await db.from('modulos').select('curso_id').eq('id', result.data.modulo_id).maybeSingle();
  if (moduleResult.error || !moduleResult.data) throw new AppError('No se pudo consultar el curso del paso HTML', 503);
  const structure = await require('./academico.service').getCursoEstructura(moduleResult.data.curso_id, { publicado: true, usuarioId: userId });
  const visibleLesson = structure.modulos.flatMap(module => module.lecciones).find(item => Number(item.id) === id);
  if (!visibleLesson || visibleLesson.bloqueado) throw new AppError('Completa primero los pasos anteriores', 423);
  return result.data;
}

async function sync(userId, lessonId, sessionId, event) {
  if (!validEvents.has(event) || !uuidPattern.test(String(sessionId || ''))) throw new AppError('Sesión HTML inválida', 400);
  await assertAccess(userId, lessonId);
  const result = await db.rpc('html_tracking_sync', {
    p_user_id: Number(userId), p_lesson_id: Number(lessonId), p_session_id: sessionId, p_event: event,
  });
  if (result.error) throw new AppError('No se pudo guardar el tiempo del paso HTML', 503, result.error.message);
  return result.data;
}

async function progress(userId, lessonId) {
  const result = await db.from('html_step_tracking').select('visible_seconds,first_access_at,last_access_at').eq('usuario_id', userId).eq('leccion_id', lessonId).maybeSingle();
  if (result.error) throw new AppError('No se pudo consultar el tiempo del paso HTML', 503, result.error.message);
  return result.data;
}

module.exports = { assertAccess, sync, progress };
