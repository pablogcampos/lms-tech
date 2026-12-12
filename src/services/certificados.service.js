const sanitizeHtml = require('sanitize-html');

const supabase = require('./supabase.service');
const AppError = require('../utils/AppError');
const { normalizeLayout, INSTITUTIONAL_IMAGE } = require('./certificate-renderer');
const studio = require('./certificate-studio.service');

const sanitizeText = (value) => sanitizeHtml(String(value || '').trim(), { allowedTags: [], allowedAttributes: {} });

const throwSupabaseError = (error, message = 'Error al consultar Supabase') => {
  if (!error) return;
  if (error.code === '23503') throw new AppError('La plantilla referencia un curso o usuario inexistente', 400, error.message);
  throw new AppError(message, 500, error.message);
};

const normalizeColor = (value) => {
  const color = sanitizeText(value || '#00d8ff');
  return /^#[0-9a-f]{6}$/i.test(color) ? color : '#00d8ff';
};

const prepareTemplatePayload = (payload = {}, userId) => {
  const nombre = sanitizeText(payload.nombre);
  const titulo = sanitizeText(payload.titulo);
  if (!nombre) throw new AppError('El nombre de la plantilla es obligatorio', 400);
  if (!titulo) throw new AppError('El titulo del certificado es obligatorio', 400);

  return {
    nombre,
    descripcion: sanitizeText(payload.descripcion),
    curso_id: payload.curso_id ? Number(payload.curso_id) : null,
    titulo,
    subtitulo: sanitizeText(payload.subtitulo),
    cuerpo: sanitizeText(payload.cuerpo),
    firma_nombre: sanitizeText(payload.firma_nombre),
    firma_cargo: sanitizeText(payload.firma_cargo),
    color_principal: normalizeColor(payload.color_principal),
    fondo_url: sanitizeText(payload.fondo_url),
    activo: payload.activo !== false,
    predeterminada: payload.predeterminada === true,
    firmante_id: payload.firmante_id ? Number(payload.firmante_id) : null,
    requiere_firma: payload.requiere_firma === true,
    layout: normalizeLayout(payload.layout),
    creado_por: userId || null,
    actualizado_por: userId || null,
  };
};

// Courses also point back to their selected template. Loading the course as an
// implicit PostgREST relation is ambiguous once both foreign keys exist.
const attachCourses = async (templates) => {
  const ids = [...new Set(templates.map(item => Number(item.curso_id)).filter(Boolean))];
  if (!ids.length) return templates.map(item => ({ ...item, curso: null }));
  const { data, error } = await supabase.from('cursos').select('id,nombre,categoria').in('id', ids);
  throwSupabaseError(error, 'No se pudieron consultar los cursos de las plantillas');
  const courses = new Map((data || []).map(course => [Number(course.id), course]));
  return templates.map(item => ({ ...item, curso: courses.get(Number(item.curso_id)) || null }));
};

const listTemplates = async () => {
  const { data, error } = await supabase
    .from('certificado_plantillas')
    .select('*')
    .order('created_at', { ascending: false });
  throwSupabaseError(error);
  return attachCourses(data || []);
};

const createTemplate = async (payload, userId) => {
  const clean = prepareTemplatePayload(payload, userId);
  if (!clean.fondo_url) clean.fondo_url = INSTITUTIONAL_IMAGE;
  if (clean.firmante_id) await studio.signerForOwner(clean.firmante_id, userId);
  const background = await studio.loadBackground(clean.fondo_url);
  clean.fondo_width = background.width;
  clean.fondo_height = background.height;
  if (clean.predeterminada) {
    const { error: resetError } = await supabase.from('certificado_plantillas').update({ predeterminada: false }).eq('predeterminada', true).is('curso_id', null);
    throwSupabaseError(resetError, 'No se pudo cambiar la plantilla predeterminada');
  }
  const { data, error } = await supabase
    .from('certificado_plantillas')
    .insert(clean)
    .select('*')
    .single();
  throwSupabaseError(error, 'No se pudo crear la plantilla de certificado');
  return (await attachCourses([data]))[0];
};

const updateTemplate = async (id, payload, userId) => {
  const clean = prepareTemplatePayload(payload, userId);
  delete clean.creado_por;
  if (!clean.fondo_url) clean.fondo_url = INSTITUTIONAL_IMAGE;
  if (clean.firmante_id) await studio.signerForOwner(clean.firmante_id, userId);
  const background = await studio.loadBackground(clean.fondo_url);
  clean.fondo_width = background.width;
  clean.fondo_height = background.height;
  if (clean.predeterminada) {
    const { error: resetError } = await supabase.from('certificado_plantillas').update({ predeterminada: false }).eq('predeterminada', true).is('curso_id', null).neq('id', id);
    throwSupabaseError(resetError, 'No se pudo cambiar la plantilla predeterminada');
  }
  const { data, error } = await supabase
    .from('certificado_plantillas')
    .update({ ...clean, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .maybeSingle();
  throwSupabaseError(error, 'No se pudo actualizar la plantilla de certificado');
  if (!data) throw new AppError('Plantilla de certificado no encontrada', 404);
  return (await attachCourses([data]))[0];
};

const deleteTemplate = async (id) => {
  const { data, error } = await supabase
    .from('certificado_plantillas')
    .delete()
    .eq('id', id)
    .select('*')
    .maybeSingle();
  throwSupabaseError(error, 'No se pudo eliminar la plantilla de certificado');
  if (!data) throw new AppError('Plantilla de certificado no encontrada', 404);
  return data;
};

const getTemplate = async (id) => {
  const { data, error } = await supabase.from('certificado_plantillas').select('*').eq('id', id).maybeSingle();
  throwSupabaseError(error, 'No se pudo consultar la plantilla');
  if (!data) throw new AppError('Plantilla de certificado no encontrada', 404);
  return data;
};

const selectTemplateForCourse = async (course) => {
  if (course.certificado_plantilla_id) {
    const explicit = await getTemplate(course.certificado_plantilla_id);
    if (explicit.activo === false) throw new AppError('La plantilla asignada al curso está inactiva', 422);
    return explicit;
  }
  const { data, error } = await supabase.from('certificado_plantillas').select('*').eq('activo', true).order('created_at', { ascending: false });
  throwSupabaseError(error, 'No se pudieron consultar las plantillas');
  const templates = data || [];
  const selected = templates.find(item => Number(item.curso_id) === Number(course.id)) || templates.find(item => !item.curso_id && item.predeterminada);
  if (!selected) throw new AppError('Configura una plantilla institucional activa para este curso', 422);
  return selected;
};

module.exports = {
  listTemplates,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  getTemplate,
  selectTemplateForCourse,
};
