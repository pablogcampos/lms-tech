const crypto = require('node:crypto');
const supabase = require('./supabase.service');
const AppError = require('../utils/AppError');
const templates = require('./certificados.service');
const studio = require('./certificate-studio.service');
const { renderCertificatePdf, normalizeLayout } = require('./certificate-renderer');
const { putPrivate, readPrivate } = require('./certificate-storage');

const fail = (error, message) => { if (error) throw new AppError(message, 500, error.message); };
const certificateCode = (userId, courseId) => `TC-${userId}-${courseId}-${crypto.createHash('sha256').update(`${userId}:${courseId}`).digest('hex').slice(0, 10).toUpperCase()}`;
const displayDate = iso => new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Lima' }).format(new Date(iso));

async function completionDate(userId, courseId) {
  const { data: assignments, error: assignmentError } = await supabase.from('curso_asignaciones').select('id,completed_at').eq('usuario_id', userId).eq('curso_id', courseId).limit(1);
  fail(assignmentError, 'No se pudo consultar la finalización académica');
  if (assignments?.[0]?.completed_at) return assignments[0].completed_at;
  const dates = [];
  const { data: modules, error: modulesError } = await supabase.from('modulos').select('id').eq('curso_id', courseId).eq('estado', 'Publicado');
  fail(modulesError, 'No se pudieron consultar los módulos');
  if (modules.length) {
    const { data: lessons, error: lessonsError } = await supabase.from('lecciones').select('id').in('modulo_id', modules.map(row => row.id)).eq('estado', 'Publicado');
    fail(lessonsError, 'No se pudieron consultar los pasos');
    if (lessons.length) {
      const { data, error } = await supabase.from('progreso_lecciones').select('completado_at').eq('usuario_id', userId).eq('completado', true).in('leccion_id', lessons.map(row => row.id));
      fail(error, 'No se pudo consultar el avance');
      dates.push(...data.map(row => row.completado_at).filter(Boolean));
    }
  }
  const { data: evaluations, error: evaluationError } = await supabase.from('evaluaciones').select('id').eq('curso_id', courseId);
  fail(evaluationError, 'No se pudieron consultar las evaluaciones');
  if (evaluations.length) {
    const { data, error } = await supabase.from('evaluacion_intentos').select('enviado_at,calificado_at').eq('usuario_id', userId).in('evaluacion_id', evaluations.map(row => row.id)).neq('estado', 'EnProgreso');
    fail(error, 'No se pudieron consultar los intentos');
    dates.push(...data.map(row => row.calificado_at || row.enviado_at).filter(Boolean));
  }
  const { data: forums, error: forumError } = await supabase.from('foros_evaluables').select('id').eq('curso_id', courseId);
  fail(forumError, 'No se pudieron consultar los foros');
  if (forums.length) {
    const { data, error } = await supabase.from('foro_respuestas').select('enviado_at,calificado_at').eq('usuario_id', userId).in('foro_id', forums.map(row => row.id));
    fail(error, 'No se pudieron consultar las respuestas');
    dates.push(...data.map(row => row.calificado_at || row.enviado_at).filter(Boolean));
  }
  const valid = dates.map(value => new Date(value).getTime()).filter(Number.isFinite);
  if (!valid.length) throw new AppError('Falta la fecha académica de finalización', 422);
  const completedAt = new Date(Math.max(...valid)).toISOString();
  if (assignments?.[0]) {
    const { error } = await supabase.from('curso_asignaciones').update({ completed_at: completedAt, estado: 'Completado' }).eq('id', assignments[0].id).is('completed_at', null);
    fail(error, 'No se pudo conservar la fecha de finalización');
  }
  return completedAt;
}

async function issueCertificate(userId, progressCourse) {
  const { data: course, error: courseError } = await supabase.from('cursos').select('*').eq('id', progressCourse.id).maybeSingle();
  fail(courseError, 'No se pudo consultar el curso');
  if (!course) return null;
  const { data: previous, error: previousError } = await supabase.from('certificados').select('*').eq('usuario_id', userId).eq('curso_id', course.id).maybeSingle();
  fail(previousError, 'No se pudo consultar el certificado existente');
  if (previous?.estado === 'Emitido' && previous.pdf_path) return previous;
  const legacy = previous?.estado === 'Emitido' && !previous.pdf_path;
  if (!legacy && (progressCourse.total_lecciones <= 0 || progressCourse.avance !== 100)) return null;
  if (!legacy && (course.certificacion_habilitada === false || course.emision_automatica === false)) return null;
  let record = previous;
  if (!record) {
    const created = await supabase.from('certificados').insert({ usuario_id: userId, curso_id: course.id, codigo: certificateCode(userId, course.id), estado: 'Pendiente', emitido_at: new Date().toISOString() }).select('*').maybeSingle();
    if (created.error?.code === '23505') return null;
    fail(created.error, 'No se pudo reservar el certificado');
    record = created.data;
  }
  try {
    const template = await templates.selectTemplateForCourse(course);
    const { data: user, error: userError } = await supabase.from('usuarios').select('id,"Nombres",usuario').eq('id', userId).maybeSingle();
    fail(userError, 'No se pudo consultar el participante');
    const name = String(user?.Nombres || '').trim();
    if (!name || !String(course.nombre || '').trim()) throw new AppError('Faltan el nombre del participante o el nombre del curso', 422);
    const minutes = Number(course.duracion_estimada_min);
    if (!Number.isFinite(minutes) || minutes <= 0) throw new AppError('Configura la duración oficial del curso antes de emitir', 422);
    // Historical certificates predate stored PDFs. Preserve their original
    // issuance date instead of changing the date shown to the student.
    const completedAt = legacy ? (previous.finalizado_at || previous.emitido_at) : await completionDate(userId, course.id);
    if (!completedAt || !Number.isFinite(new Date(completedAt).getTime())) throw new AppError('Falta la fecha del certificado histórico', 422);
    const signerId = course.certificado_firmante_id || template.firmante_id;
    const signature = signerId ? await studio.signatureForIssuance(signerId) : null;
    if (template.requiere_firma && !signature?.bytes) throw new AppError('La plantilla requiere una firma autorizada', 422);
    const fields = {
      student: name,
      course: course.nombre,
      duration: `${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`,
      date: displayDate(completedAt),
      signer: signature?.signer.nombre || '',
      role: signature?.signer.cargo || '',
    };
    const background = await studio.loadBackground(template.fondo_url);
    const layout = normalizeLayout(template.layout);
    const pdf = await renderCertificatePdf({ imageBytes: background.bytes, imageMime: background.mime, signatureBytes: signature?.bytes, fields, layout });
    const storagePath = `issued/${crypto.randomUUID()}.pdf`;
    await putPrivate(storagePath, pdf, 'application/pdf');
    const snapshot = { template_id: template.id, template_name: template.nombre, layout, fields, image_url: template.fondo_url, signer_id: signerId || null, finalizado_at: completedAt, duration_minutes: minutes };
    const { data: issued, error } = await supabase.from('certificados').update({ pdf_path: storagePath, plantilla_snapshot: snapshot, finalizado_at: completedAt, estado: 'Emitido', error_emision: null, emitido_at: new Date().toISOString() }).eq('id', record.id).select('*').single();
    fail(error, 'No se pudo confirmar el certificado emitido');
    return issued;
  } catch (error) {
    await supabase.from('certificados').update({ estado: legacy ? 'Emitido' : 'Error', error_emision: String(error.message || 'Error de emisión').slice(0, 500) }).eq('id', record.id);
    return null;
  }
}

async function certificatePdf(id, viewer) {
  let query = supabase.from('certificados').select('id,usuario_id,estado,pdf_path,plantilla_snapshot,curso:cursos(id,nombre)').eq('id', id);
  if (viewer.rol?.nombre === 'Estudiante') query = query.eq('usuario_id', viewer.id);
  else if (viewer.rol?.nombre !== 'Administrador') throw new AppError('No tienes permiso para ver este certificado', 403);
  const { data, error } = await query.maybeSingle();
  fail(error, 'No se pudo consultar el certificado');
  if (!data || data.estado !== 'Emitido' || !data.pdf_path) throw new AppError('Certificado no disponible', 404);
  return { data, bytes: await readPrivate(data.pdf_path) };
}

async function listIssued() {
  const { data, error } = await supabase.from('certificados').select('id,codigo,estado,error_emision,emitido_at,finalizado_at,pdf_path,usuario:usuarios(id,"Nombres",usuario),curso:cursos(id,nombre)').order('emitido_at', { ascending: false });
  fail(error, 'No se pudieron consultar los certificados');
  return data || [];
}

module.exports = { issueCertificate, certificatePdf, listIssued, completionDate };
