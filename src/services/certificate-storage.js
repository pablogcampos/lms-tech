const fs = require('node:fs/promises');
const path = require('node:path');
const supabase = require('./supabase.service');
const AppError = require('../utils/AppError');

const BUCKET = 'certificados-privados';
const LOCAL_ROOT = path.resolve(path.dirname(supabase.databasePath || path.resolve(__dirname, '../../data/local-db.json')), 'private-certificates');

function validPath(value) {
  if (typeof value !== 'string' || !/^(signatures|issued)\/[a-zA-Z0-9/_-]+\.(png|pdf)$/.test(value) || value.includes('..')) throw new AppError('Ruta privada de certificado inválida', 400);
  return value;
}

async function putPrivate(storagePath, bytes, contentType) {
  const key = validPath(storagePath);
  if (supabase.isLocalDatabase) {
    const target = path.resolve(LOCAL_ROOT, key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, bytes, { flag: 'wx' });
    return key;
  }
  const { error } = await supabase.storage.from(BUCKET).upload(key, bytes, { contentType, upsert: false });
  if (error) throw new AppError('No se pudo almacenar el archivo privado del certificado', 500, error.message);
  return key;
}

async function readPrivate(storagePath) {
  const key = validPath(storagePath);
  if (supabase.isLocalDatabase) return fs.readFile(path.resolve(LOCAL_ROOT, key));
  const { data, error } = await supabase.storage.from(BUCKET).download(key);
  if (error || !data) throw new AppError('Archivo privado de certificado no disponible', 404, error?.message);
  return Buffer.from(await data.arrayBuffer());
}

async function removePrivate(storagePath) {
  const key = validPath(storagePath);
  if (supabase.isLocalDatabase) return fs.rm(path.resolve(LOCAL_ROOT, key), { force: true });
  const { error } = await supabase.storage.from(BUCKET).remove([key]);
  if (error) throw new AppError('No se pudo eliminar el archivo privado', 500, error.message);
}

module.exports = { BUCKET, putPrivate, readPrivate, removePrivate };
