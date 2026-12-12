const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const sharp = require('sharp');
const supabase = require('./supabase.service');
const AppError = require('../utils/AppError');
const { putPrivate, readPrivate, removePrivate } = require('./certificate-storage');
const { IMAGE_FILE, INSTITUTIONAL_IMAGE } = require('./certificate-renderer');

const clean = value => String(value || '').trim().replace(/[<>]/g, '');
const fail = (error, message) => { if (error) throw new AppError(message, 500, error.message); };

async function listSigners(userId) {
  const { data, error } = await supabase.from('certificado_firmantes').select('id,nombre,cargo,firma_path,creado_por,actualizado_por,created_at,updated_at').eq('creado_por', userId).order('created_at', { ascending: false });
  fail(error, 'No se pudieron consultar los firmantes');
  return (data || []).map(({ firma_path, ...row }) => ({ ...row, tiene_firma: Boolean(firma_path) }));
}

async function signerForOwner(id, userId) {
  const { data, error } = await supabase.from('certificado_firmantes').select('*').eq('id', id).eq('creado_por', userId).maybeSingle();
  fail(error, 'No se pudo consultar el firmante');
  if (!data) throw new AppError('Firmante no encontrado o sin autorización', 404);
  return data;
}

async function createSigner(payload, userId) {
  const nombre = clean(payload.nombre), cargo = clean(payload.cargo);
  if (!nombre || !cargo || nombre.length > 180 || cargo.length > 180) throw new AppError('Indica nombre y cargo del firmante (máximo 180 caracteres)', 400);
  const { data, error } = await supabase.from('certificado_firmantes').insert({ nombre, cargo, creado_por: userId, actualizado_por: userId }).select('*').single();
  fail(error, 'No se pudo registrar el firmante');
  return { id: data.id, nombre, cargo, tiene_firma: false };
}

async function updateSigner(id, payload, userId) {
  await signerForOwner(id, userId);
  const nombre = clean(payload.nombre), cargo = clean(payload.cargo);
  if (!nombre || !cargo || nombre.length > 180 || cargo.length > 180) throw new AppError('Indica nombre y cargo del firmante (máximo 180 caracteres)', 400);
  const { data, error } = await supabase.from('certificado_firmantes').update({ nombre, cargo, actualizado_por: userId, updated_at: new Date().toISOString() }).eq('id', id).eq('creado_por', userId).select('*').single();
  fail(error, 'No se pudo actualizar el firmante');
  return { id: data.id, nombre, cargo, tiene_firma: Boolean(data.firma_path) };
}

async function auditSignature(id, action, userId) {
  const { error } = await supabase.from('certificado_firmas_auditoria').insert({ firmante_id: id, accion: action, usuario_id: userId });
  fail(error, 'No se pudo registrar la auditoría de la firma');
}

async function saveSignature(id, bytes, userId) {
  const signer = await signerForOwner(id, userId);
  if (!Buffer.isBuffer(bytes) || bytes.length < 100 || bytes.length > 2 * 1024 * 1024) throw new AppError('La firma PNG debe pesar menos de 2 MB', 400);
  const metadata = await sharp(bytes, { failOn: 'error' }).metadata();
  if (metadata.format !== 'png' || !metadata.hasAlpha || metadata.width < 50 || metadata.height < 20 || metadata.width > 3000 || metadata.height > 1200) throw new AppError('La firma debe ser PNG transparente, con dimensiones válidas', 400);
  const pixels = await sharp(bytes).ensureAlpha().raw().toBuffer();
  if (!pixels.some((value, index) => index % 4 === 3 && value > 24)) throw new AppError('Dibuja una firma antes de guardarla', 400);
  const key = `signatures/${id}/${crypto.randomUUID()}.png`;
  await putPrivate(key, bytes, 'image/png');
  const { error } = await supabase.from('certificado_firmantes').update({ firma_path: key, firma_mime: 'image/png', actualizado_por: userId, updated_at: new Date().toISOString() }).eq('id', id).eq('creado_por', userId);
  if (error) { await removePrivate(key).catch(() => {}); fail(error, 'No se pudo vincular la firma'); }
  await auditSignature(id, signer.firma_path ? 'reemplazar' : 'crear', userId);
  if (signer.firma_path) await removePrivate(signer.firma_path).catch(() => {});
  return { id: Number(id), tiene_firma: true };
}

async function deleteSignature(id, userId) {
  const signer = await signerForOwner(id, userId);
  if (!signer.firma_path) return { id: Number(id), tiene_firma: false };
  const { error } = await supabase.from('certificado_firmantes').update({ firma_path: null, firma_mime: null, actualizado_por: userId, updated_at: new Date().toISOString() }).eq('id', id).eq('creado_por', userId);
  fail(error, 'No se pudo desvincular la firma');
  await auditSignature(id, 'eliminar', userId);
  await removePrivate(signer.firma_path).catch(() => {});
  return { id: Number(id), tiene_firma: false };
}

async function signatureForOwner(id, userId) {
  const signer = await signerForOwner(id, userId);
  if (!signer.firma_path) throw new AppError('Este firmante no tiene firma registrada', 404);
  return readPrivate(signer.firma_path);
}

async function signatureForIssuance(id) {
  const { data, error } = await supabase.from('certificado_firmantes').select('*').eq('id', id).maybeSingle();
  fail(error, 'No se pudo consultar el firmante');
  if (!data) throw new AppError('El firmante configurado ya no existe', 422);
  return { signer: data, bytes: data.firma_path ? await readPrivate(data.firma_path) : null };
}

async function loadBackground(imageUrl) {
  const source = imageUrl || INSTITUTIONAL_IMAGE;
  let bytes;
  if (source === INSTITUTIONAL_IMAGE) bytes = await fs.readFile(IMAGE_FILE);
  else if (source.startsWith('/assets/certificates/')) {
    const filename = path.basename(source);
    if (filename !== source.slice('/assets/certificates/'.length)) throw new AppError('Ruta de fondo inválida', 400);
    bytes = await fs.readFile(path.resolve(__dirname, '../../frontend-gas/assets/certificates', filename));
  } else if (supabase.isLocalDatabase && source.startsWith('/uploads/')) {
    const target = path.resolve(path.dirname(supabase.databasePath), 'uploads', decodeURIComponent(source.slice('/uploads/'.length)));
    const root = path.resolve(path.dirname(supabase.databasePath), 'uploads');
    if (!target.startsWith(root + path.sep)) throw new AppError('Ruta de fondo inválida', 400);
    bytes = await fs.readFile(target);
  } else {
    let url;
    try { url = new URL(source); } catch { throw new AppError('Ruta de fondo inválida', 400); }
    const ownHost = new URL(process.env.SUPABASE_URL).host;
    const prefix = '/storage/v1/object/public/lms-recursos/';
    if (url.host !== ownHost || !url.pathname.startsWith(prefix)) throw new AppError('Usa una imagen cargada en la plataforma', 400);
    const storagePath = decodeURIComponent(url.pathname.slice(prefix.length));
    const { data, error } = await supabase.storage.from('lms-recursos').download(storagePath);
    fail(error, 'No se pudo cargar la imagen de fondo');
    bytes = Buffer.from(await data.arrayBuffer());
  }
  const metadata = await sharp(bytes).metadata();
  if (!['png', 'jpeg', 'webp'].includes(metadata.format)) throw new AppError('El fondo debe ser PNG o JPG', 422);
  const ratio = metadata.width / metadata.height;
  if (Math.abs(ratio - 297 / 210) > .025) throw new AppError('La imagen debe tener proporción A4 horizontal', 422);
  return { bytes: metadata.format === 'webp' ? await sharp(bytes).png().toBuffer() : bytes, mime: metadata.format === 'jpeg' ? 'image/jpeg' : 'image/png', width: metadata.width, height: metadata.height };
}

module.exports = { listSigners, signerForOwner, createSigner, updateSigner, saveSignature, deleteSignature, signatureForOwner, signatureForIssuance, loadBackground };
