const crypto = require('crypto');
const sharp = require('sharp');

const certificadosService = require('../services/certificados.service');
const supabase = require('../services/supabase.service');
const AppError = require('../utils/AppError');
const studio = require('../services/certificate-studio.service');
const issuance = require('../services/certificate-issuance.service');
const { DEFAULT_LAYOUT, INSTITUTIONAL_IMAGE, normalizeLayout, renderCertificatePdf } = require('../services/certificate-renderer');

const ok = (res, data, message) => res.json({ ok: true, message, data });
const IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const listarPlantillas = async (req, res) => ok(res, await certificadosService.listTemplates());

const crearPlantilla = async (req, res) => res.status(201).json({
  ok: true,
  data: await certificadosService.createTemplate(req.body, req.user.id),
});

const actualizarPlantilla = async (req, res) => ok(
  res,
  await certificadosService.updateTemplate(req.params.id, req.body, req.user.id),
  'Plantilla actualizada',
);

const eliminarPlantilla = async (req, res) => ok(
  res,
  await certificadosService.deleteTemplate(req.params.id),
  'Plantilla eliminada',
);

const configuracion = async (req, res) => ok(res, { layout: DEFAULT_LAYOUT, fondo_institucional: INSTITUTIONAL_IMAGE, width: 1491, height: 1055 });
const listarFirmantes = async (req, res) => ok(res, await studio.listSigners(req.user.id));
const crearFirmante = async (req, res) => res.status(201).json({ ok: true, data: await studio.createSigner(req.body, req.user.id) });
const actualizarFirmante = async (req, res) => ok(res, await studio.updateSigner(req.params.id, req.body, req.user.id));
const guardarFirma = async (req, res) => {
  if (!req.file) throw new AppError('Selecciona una firma PNG', 400);
  return ok(res, await studio.saveSignature(req.params.id, req.file.buffer, req.user.id));
};
const eliminarFirma = async (req, res) => ok(res, await studio.deleteSignature(req.params.id, req.user.id));
const verFirma = async (req, res) => {
  const bytes = await studio.signatureForOwner(req.params.id, req.user.id);
  res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).send(bytes);
};
const vistaPreviaPdf = async (req, res) => {
  const payload = req.body || {};
  const background = await studio.loadBackground(payload.fondo_url);
  const signer = payload.firmante_id ? await studio.signerForOwner(payload.firmante_id, req.user.id) : null;
  const signature = signer?.firma_path ? await studio.signatureForOwner(signer.id, req.user.id) : null;
  const fields = { student: 'María Fernanda Rojas Cáceres', course: 'Portabilidad Movistar – De 0 a experto', duration: '36 minutos', date: '12 de diciembre de 2026', signer: signer?.nombre || '', role: signer?.cargo || '' };
  const pdf = await renderCertificatePdf({ imageBytes: background.bytes, imageMime: background.mime, signatureBytes: signature, fields, layout: normalizeLayout(payload.layout), sample: true });
  res.set({ 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store', 'Content-Disposition': 'inline; filename="muestra-certificado.pdf"' }).send(pdf);
};
const listarEmitidos = async (req, res) => ok(res, await issuance.listIssued());
const descargarPdf = async (req, res) => {
  const { data, bytes } = await issuance.certificatePdf(req.params.id, req.user);
  const safe = String(data.curso?.nombre || 'Curso').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 70);
  res.set({ 'Content-Type': 'application/pdf', 'Cache-Control': 'private, no-store', 'Content-Disposition': `inline; filename="Certificado_${safe}.pdf"`, 'X-Content-Type-Options': 'nosniff' }).send(bytes);
};
const guardarConfiguracionCurso = async (req, res) => {
  const { id } = req.params;
  const { data: course, error: findError } = await supabase.from('cursos').select('id').eq('id', id).maybeSingle();
  if (findError) throw new AppError('No se pudo consultar el curso', 500, findError.message);
  if (!course) throw new AppError('Curso no encontrado', 404);
  const templateId = req.body.certificado_plantilla_id ? Number(req.body.certificado_plantilla_id) : null;
  const signerId = req.body.certificado_firmante_id ? Number(req.body.certificado_firmante_id) : null;
  if (templateId) {
    const template = await certificadosService.getTemplate(templateId);
    if (template.activo === false) throw new AppError('Selecciona una plantilla activa', 400);
  }
  if (signerId) await studio.signerForOwner(signerId, req.user.id);
  const { data, error } = await supabase.from('cursos').update({ certificacion_habilitada: req.body.certificacion_habilitada === true, emision_automatica: req.body.emision_automatica === true, certificado_plantilla_id: templateId, certificado_firmante_id: signerId }).eq('id', id).select('*').single();
  if (error) throw new AppError('No se pudo guardar la certificación del curso', 500, error.message);
  return ok(res, data);
};

const subirFondoPlantilla = async (req, res) => {
  if (!req.file) throw new AppError('Debes seleccionar una imagen de fondo', 400);
  if (!IMAGE_MIME_TYPES.has(req.file.mimetype)) {
    throw new AppError('Solo puedes subir imagenes JPG, PNG o WEBP como fondo', 400);
  }
  let metadata;
  try { metadata = await sharp(req.file.buffer).metadata(); }
  catch { throw new AppError('La imagen de fondo no es válida', 400); }
  if (!['jpeg', 'png', 'webp'].includes(metadata.format) || !metadata.width || !metadata.height || Math.abs(metadata.width / metadata.height - 297 / 210) > .025) {
    throw new AppError('La imagen debe ser PNG o JPG en proporción A4 horizontal', 400);
  }

  const safeName = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `certificado-fondos/${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${safeName}`;

  const { error } = await supabase.storage.from('lms-recursos').upload(storagePath, req.file.buffer, {
    contentType: req.file.mimetype,
    upsert: false,
  });
  if (error) throw new AppError('No se pudo subir el fondo a Supabase', 500, error.message);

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

module.exports = {
  listarPlantillas,
  crearPlantilla,
  actualizarPlantilla,
  eliminarPlantilla,
  subirFondoPlantilla,
  configuracion, listarFirmantes, crearFirmante, actualizarFirmante, guardarFirma, eliminarFirma, verFirma, vistaPreviaPdf, listarEmitidos, descargarPdf, guardarConfiguracionCurso,
};
