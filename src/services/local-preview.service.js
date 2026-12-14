const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('./supabase.service');
const { sanitizeUsuario } = require('./usuarios.service');
const AppError = require('../utils/AppError');
const fs = require('fs');
const path = require('path');
const configPath = path.join(__dirname, '../../data/local-preview-access.json');

function allowed(req) {
  if (process.env.NODE_ENV === 'production' || String(process.env.DATA_MODE || 'offline').trim().toLowerCase() !== 'offline') return false;
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return false;
  if (!['localhost', '127.0.0.1', '[::1]'].includes(req.hostname)) return false;
  if (req.headers['x-forwarded-for'] || req.headers['x-forwarded-host']) return false;
  if (req.headers.origin && req.headers.origin !== req.protocol + '://' + req.headers.host) return false;
  return fs.existsSync(configPath);
}

async function login(req) {
  if (!allowed(req)) throw new AppError('Acceso local no disponible', 403);
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const dni = req.body.dni;
  if (typeof dni !== 'string' || !/^[0-9]{8}$/.test(dni) ||
      crypto.createHash('sha256').update(dni).digest('hex') !== config.dniHash) {
    throw new AppError('Acceso local no autorizado para este DNI', 403);
  }
  const role = await db.from('roles').select('*').eq('nombre', 'Estudiante').maybeSingle();
  if (role.error || !role.data) throw new AppError('Rol de estudiante no disponible', 503);
  const username = 'local_candidate_preview';
  let result = await db.from('usuarios').select('*, rol:roles!usuarios_rol_id_fkey(id,nombre,descripcion)').eq('usuario', username).maybeSingle();
  if (result.error) throw new AppError('No se pudo consultar el acceso local', 503);
  if (!result.data) {
    result = await db.from('usuarios').insert({
      usuario: username, Nombres: 'Estudiante de prueba local', Estado: 'Activo',
      rol_id: role.data.id, tipo_plan: 'Gratuito', requiere_cambio_password: false,
      password_hash: await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10)
    }).select('*, rol:roles!usuarios_rol_id_fkey(id,nombre,descripcion)').single();
  }
  if (result.error || !result.data || result.data.rol_id !== role.data.id || result.data.Estado !== 'Activo') {
    throw new AppError('Perfil local no disponible', 403);
  }
  const user = { ...result.data, rol: role.data };
  return {
    ok: true,
    token: jwt.sign({ id: user.id, usuario: username, rol: 'Estudiante', localPreview: true }, process.env.JWT_SECRET, { expiresIn: '1h' }),
    usuario: sanitizeUsuario(user)
  };
}
module.exports = { allowed, login };
