const bcrypt = require('bcryptjs');

const supabase = require('./supabase.service');
const AppError = require('../utils/AppError');

const TABLE = 'usuarios';
const USUARIO_SELECT = '*, rol:roles(id,nombre,descripcion)';
const CAMPAIGN_COLUMN = 'Campa\u00f1a';

const normalizeSupabaseError = (error) => {
  if (!error) return null;

  if (error.code === '23505') {
    return new AppError('Ya existe un usuario con esos datos', 409, error.details);
  }

  if (error.code === '23503') {
    return new AppError('La operacion referencia datos que no existen', 400, error.details);
  }

  return new AppError('Error al consultar Supabase', 500, error.message);
};

const sanitizeUsuario = (usuario) => {
  if (!usuario) return usuario;

  const { password_hash, dni_access_version, ...safeUsuario } = usuario;
  return {
    ...safeUsuario,
    nombre: safeUsuario.Nombres,
    rol_nombre: safeUsuario.rol ? safeUsuario.rol.nombre : null,
    tipo_plan: safeUsuario.tipo_plan || 'Gratuito',
  };
};

const prepareUsuarioPayload = async (usuario) => {
  const payload = { ...usuario };

  Object.keys(payload).forEach((key) => {
    if (key !== CAMPAIGN_COLUMN && /^Campa/i.test(key)) {
      payload[CAMPAIGN_COLUMN] = payload[CAMPAIGN_COLUMN] || payload[key];
      delete payload[key];
    }
  });

  if (payload.password) {
    payload.password_hash = await bcrypt.hash(payload.password, 10);
    delete payload.password;
  }

  return payload;
};

const getUsuarios = async () => {
  const { data, error } = await supabase
    .from(TABLE)
    .select(USUARIO_SELECT)
    .order('id', { ascending: true });

  const appError = normalizeSupabaseError(error);
  if (appError) throw appError;

  return data.map(sanitizeUsuario);
};

const getUsuarioById = async (id) => {
  const { data, error } = await supabase
    .from(TABLE)
    .select(USUARIO_SELECT)
    .eq('id', id)
    .maybeSingle();

  const appError = normalizeSupabaseError(error);
  if (appError) throw appError;

  if (!data) {
    throw new AppError('Usuario no encontrado', 404);
  }

  return sanitizeUsuario(data);
};

const getUsuarioWithPasswordById = async (id) => {
  const { data, error } = await supabase
    .from(TABLE)
    .select(USUARIO_SELECT)
    .eq('id', id)
    .maybeSingle();

  const appError = normalizeSupabaseError(error);
  if (appError) throw appError;

  if (!data) {
    throw new AppError('Usuario no encontrado', 404);
  }

  return data;
};

const findExistingUserDnis = async (dnis, role) => {
  let roleId = role;
  if (typeof role === 'string') {
    const { data: roleRecord, error: roleError } = await supabase
      .from('roles')
      .select('id')
      .eq('nombre', role)
      .maybeSingle();
    const roleAppError = normalizeSupabaseError(roleError);
    if (roleAppError) throw roleAppError;
    if (!roleRecord) throw new AppError(`No se encontró el rol ${role}`, 400);
    roleId = roleRecord.id;
  }

  const uniqueDnis = [...new Set((dnis || []).map((dni) => String(dni).trim()).filter(Boolean))];
  if (!uniqueDnis.length) return [];
  const { data, error } = await supabase
    .from(TABLE)
    .select('DNI')
    .in('DNI', uniqueDnis)
    .eq('rol_id', roleId);
  const appError = normalizeSupabaseError(error);
  if (appError) throw appError;
  return [...new Set((data || []).map((usuario) => String(usuario.DNI)))];
};

const createUsuariosFromTemplate = async ({ usuarios, rol }, actorId) => {
  const { data: role, error: roleError } = await supabase
    .from('roles')
    .select('id,nombre')
    .eq('nombre', rol)
    .maybeSingle();
  const roleAppError = normalizeSupabaseError(roleError);
  if (roleAppError) throw roleAppError;
  if (!role) throw new AppError(`No se encontró el rol ${rol}`, 400);

  const dnis = usuarios.map((usuario) => usuario.DNI);
  const existingDnis = new Set(await findExistingUserDnis(dnis, role.id));
  if (existingDnis.size) {
    const conflicts = usuarios
      .filter((usuario) => existingDnis.has(usuario.DNI))
      .map((usuario) => `DNI ${usuario.DNI} ya existe en la plataforma.`);
    throw new AppError('No se importó ningún usuario porque hay DNIs existentes.', 409, conflicts);
  }

  const dniAccessEnabled = rol === 'Estudiante';
  const roleUsernameSuffix = { Estudiante: 'estudiante', Instructor: 'instructor', Administrador: 'administrador' }[rol];
  const timestamp = new Date().toISOString();
  const payloads = [];
  for (let offset = 0; offset < usuarios.length; offset += 8) {
    const batch = usuarios.slice(offset, offset + 8);
    payloads.push(...await Promise.all(batch.map((usuario) => prepareUsuarioPayload({
      DNI: usuario.DNI,
      Nombres: usuario.Nombres,
      [CAMPAIGN_COLUMN]: usuario.Campaña,
      usuario: `dni_${usuario.DNI}_${roleUsernameSuffix}`,
      password: require('crypto').randomBytes(32).toString('hex'),
      Estado: 'Activo',
      rol_id: role.id,
      tipo_plan: 'Gratuito',
      dni_access_enabled: dniAccessEnabled,
      dni_access_version: require('crypto').randomUUID(),
      dni_access_updated_by: actorId,
      dni_access_updated_at: timestamp,
    }))));
  }

  const { data, error } = await supabase
    .from(TABLE)
    .insert(payloads)
    .select(USUARIO_SELECT);
  if (error) {
    if (error.code === '23505') {
      throw new AppError('No se importó ningún usuario porque un DNI o nombre de usuario ya está registrado.', 409);
    }
    const appError = normalizeSupabaseError(error);
    if (appError) throw appError;
  }

  return data.map(sanitizeUsuario);
};

const createUsuario = async (usuario, actorId) => {
  const dni = String(usuario.DNI || '').trim();
  const { data: existing, error: existingError } = await supabase
    .from(TABLE)
    .select('id')
    .eq('DNI', dni)
    .limit(1);
  const existingAppError = normalizeSupabaseError(existingError);
  if (existingAppError) throw existingAppError;
  if (existing.length) throw new AppError('Ya existe un usuario con ese DNI', 409);

  const { data: role, error: roleError } = await supabase
    .from('roles')
    .select('id')
    .eq('nombre', 'Estudiante')
    .maybeSingle();
  const roleAppError = normalizeSupabaseError(roleError);
  if (roleAppError) throw roleAppError;
  if (!role) throw new AppError('No se encontró el rol Estudiante', 500);

  const payload = await prepareUsuarioPayload({
    ...usuario,
    usuario: `dni_${dni}`,
    password: require('crypto').randomBytes(32).toString('hex'),
    Estado: 'Activo',
    rol_id: role.id,
    tipo_plan: 'Gratuito',
    dni_access_enabled: true,
    dni_access_version: require('crypto').randomUUID(),
    dni_access_updated_by: actorId,
    dni_access_updated_at: new Date().toISOString(),
  });

  const { data, error } = await supabase
    .from(TABLE)
    .insert(payload)
    .select(USUARIO_SELECT)
    .single();

  const appError = normalizeSupabaseError(error);
  if (appError) throw appError;

  return sanitizeUsuario(data);
};

const updateUsuario = async (id, usuario) => {
  const payload = await prepareUsuarioPayload(usuario);
  const current = await getUsuarioWithPasswordById(id);
  if(['DNI','rol_id','Estado'].some(k=>payload[k]!==undefined&&String(payload[k])!==String(current[k]))){payload.dni_access_enabled=false;payload.dni_access_version=require('crypto').randomUUID();}

  const { data, error } = await supabase
    .from(TABLE)
    .update(payload)
    .eq('id', id)
    .select(USUARIO_SELECT)
    .maybeSingle();

  const appError = normalizeSupabaseError(error);
  if (appError) throw appError;

  if (!data) {
    throw new AppError('Usuario no encontrado', 404);
  }

  return sanitizeUsuario(data);
};

const resetPassword = async (id, password = '1234') => {
  const password_hash = await bcrypt.hash(password, 10);

  const { data, error } = await supabase
    .from(TABLE)
    .update({ password_hash })
    .eq('id', id)
    .select(USUARIO_SELECT)
    .maybeSingle();

  const appError = normalizeSupabaseError(error);
  if (appError) throw appError;

  if (!data) {
    throw new AppError('Usuario no encontrado', 404);
  }

  return sanitizeUsuario(data);
};

const deleteUsuario = async (id) => {
  const usuario = await getUsuarioById(id);

  const { error } = await supabase
    .from(TABLE)
    .delete()
    .eq('id', id);

  const appError = normalizeSupabaseError(error);
  if (appError) throw appError;

  return usuario;
};

module.exports = {
  sanitizeUsuario,
  getUsuarios,
  getUsuarioById,
  getUsuarioWithPasswordById,
  createUsuario,
  createUsuariosFromTemplate,
  findExistingUserDnis,
  updateUsuario,
  resetPassword,
  deleteUsuario,
};
