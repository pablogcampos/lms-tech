const AppError = require('../utils/AppError');

const ALLOWED_FIELDS = [
  'DNI',
  'Nombres',
  'apellidos',
  'perfil_laboral_id',
  'grupo',
  'Correo',
  'Cargo',
  'Campaña',
  'CampaÃ±a',
  'Supervisor',
  'Estado',
  'fecha_ingreso',
  'usuario',
  'password',
  'rol_id',
  'tipo_plan',
];

const REQUIRED_FIELDS = ['DNI', 'Nombres', 'Campaña'];
const ALLOWED_PLAN_TYPES = ['Gratuito', 'Pagado'];

const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const isValidDate = (date) => /^\d{4}-\d{2}-\d{2}$/.test(date);
const isValidPassword = (password) => typeof password === 'string' && password.length >= 4;

const pickUsuarioFields = (body) => {
  const usuario = {};

  ALLOWED_FIELDS.forEach((field) => {
    if (Object.prototype.hasOwnProperty.call(body, field)) {
      usuario[field] = typeof body[field] === 'string' ? body[field].trim() : body[field];
    }
  });

  if (usuario['CampaÃ±a'] && !usuario['Campaña']) {
    usuario['Campaña'] = usuario['CampaÃ±a'];
  }
  delete usuario['CampaÃ±a'];

  return usuario;
};

const validateUsuarioId = (req, res, next) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return next(new AppError('El id del usuario debe ser un numero entero positivo', 400));
  }

  req.params.id = id;
  return next();
};

const validateCreateUsuario = (req, res, next) => {
  const usuario = pickUsuarioFields(req.body);
  const errors = [];

  REQUIRED_FIELDS.forEach((field) => {
    if (!usuario[field]) {
      errors.push(`El campo ${field} es obligatorio`);
    }
  });

  if (usuario.DNI && !/^\d{8}$/.test(usuario.DNI)) {
    errors.push('El DNI debe tener 8 dígitos numéricos');
  }

  if (usuario.Correo && !isValidEmail(usuario.Correo)) {
    errors.push('El campo Correo debe tener un formato valido');
  }

  if (usuario.fecha_ingreso && !isValidDate(usuario.fecha_ingreso)) {
    errors.push('El campo fecha_ingreso debe usar el formato YYYY-MM-DD');
  }

  if (usuario.password && !isValidPassword(usuario.password)) {
    errors.push('La contrasena debe tener al menos 4 caracteres');
  }

  if (usuario.rol_id && (!Number.isInteger(Number(usuario.rol_id)) || Number(usuario.rol_id) <= 0)) {
    errors.push('El campo rol_id debe ser un numero entero positivo');
  }

  if (usuario.tipo_plan && !ALLOWED_PLAN_TYPES.includes(usuario.tipo_plan)) {
    errors.push('El campo tipo_plan debe ser Gratuito o Pagado');
  }

  if (errors.length > 0) {
    return next(new AppError('Datos de usuario invalidos', 400, errors));
  }

  if (usuario.perfil_laboral_id && (!Number.isInteger(Number(usuario.perfil_laboral_id)) || Number(usuario.perfil_laboral_id) <= 0)) errors.push('Selecciona un perfil laboral válido');
  if (errors.length) return next(new AppError('Datos de usuario inválidos', 400, errors));
  const role_ids = Array.isArray(req.body.role_ids) ? [...new Set(req.body.role_ids.map(Number))] : undefined;
  if (role_ids && (role_ids.length > 4 || role_ids.some((id)=>!Number.isInteger(id)||id<=0) || (usuario.rol_id && !role_ids.includes(Number(usuario.rol_id))) || (role_ids.length > 1 && !usuario.rol_id))) return next(new AppError('Roles adicionales no válidos',400));
  req.body = { ...usuario, role_ids, rol_id: usuario.rol_id ? Number(usuario.rol_id) : undefined,
    perfil_laboral_id: usuario.perfil_laboral_id ? Number(usuario.perfil_laboral_id) : null };
  return next();
};


const validateImportUsuarios = (req, res, next) => {
  const body = req.body || {};
  const allowedRoles = ['Estudiante', 'Trainer', 'Moderador', 'Administrador', 'Instructor', 'Analista'];
  const errors = [];
  const rol = typeof body.rol === 'string' ? body.rol.trim() : '';

  if (rol && !allowedRoles.includes(rol)) errors.push('Selecciona un rol funcional válido.');
  if (!Array.isArray(body.usuarios) || body.usuarios.length === 0) {
    errors.push('La plantilla no contiene filas para importar.');
  } else if (body.usuarios.length > 1000) {
    errors.push('La plantilla no puede superar 1000 usuarios por carga.');
  }

  const seen = new Map();
  const usuarios = (Array.isArray(body.usuarios) ? body.usuarios : []).map((row, index) => {
    const fila = Number.isInteger(Number(row && row.fila)) && Number(row.fila) >= 2
      ? Number(row.fila)
      : index + 2;
    const rawDni = String(row && row.DNI != null ? row.DNI : '').trim();
    const DNI = /^\d+$/.test(rawDni) && rawDni.length < 8 ? rawDni.padStart(8, '0') : rawDni;
    const Nombres = String(row && row.Nombres != null ? row.Nombres : '').trim();
    const Campaña = String(row && row.Campaña != null ? row.Campaña : '').trim();
    const rowRole=String(row && row.rol ? row.rol : rol||'Estudiante').trim();
    const apellidos=String(row && row.apellidos != null ? row.apellidos : '').trim();
    const Correo=String(row && row.Correo != null ? row.Correo : '').trim();
    const perfil_laboral=String(row && row.perfil_laboral != null ? row.perfil_laboral : '').trim();
    const grupo=String(row && row.grupo != null ? row.grupo : '').trim();
    const Estado=String(row && row.Estado != null ? row.Estado : 'Activo').trim();

    if (!/^\d{8}$/.test(DNI)) errors.push(`Fila ${fila}: DNI debe tener exactamente 8 dígitos.`);
    if (!Nombres) errors.push(`Fila ${fila}: falta el nombre.`);
    else if (Nombres.length > 200) errors.push(`Fila ${fila}: el nombre supera 200 caracteres.`);
    if (!Campaña) errors.push(`Fila ${fila}: falta la campaña.`);
    else if (Campaña.length > 200) errors.push(`Fila ${fila}: la campaña supera 200 caracteres.`);
    if (!allowedRoles.includes(rowRole)) errors.push(`Fila ${fila}: rol funcional no válido.`);
    if (Correo && !isValidEmail(Correo)) errors.push(`Fila ${fila}: correo no válido.`);
    if (!['Activo','Inactivo'].includes(Estado)) errors.push(`Fila ${fila}: estado no válido.`);
    if (/^\d{8}$/.test(DNI)) {
      const previousRow = seen.get(DNI);
      if (previousRow) errors.push(`Fila ${fila}: DNI duplicado en la plantilla (también aparece en fila ${previousRow}).`);
      else seen.set(DNI, fila);
    }

    return { DNI, Nombres, apellidos, Correo, perfil_laboral, Campaña, grupo, rol:rowRole, Estado, fila };
  });

  if (errors.length) return next(new AppError('Corrige los datos señalados en la plantilla antes de importar.', 400, errors));
  req.body = { rol:rol||'Estudiante', confirm_privileged:body.confirm_privileged===true,
    confirm_existing:body.confirm_existing===true,
    usuarios: usuarios.map(({fila,...item})=>item) };
  return next();
};

const validateImportDnis = (req, res, next) => {
  const body = req.body || {};
  const rol = typeof body.rol === 'string' ? body.rol.trim() : '';
  const allowedRoles = ['Estudiante', 'Trainer', 'Moderador', 'Administrador', 'Instructor', 'Analista'];
  const rawDnis = body.dnis;
  const errors = [];
  if (!allowedRoles.includes(rol)) errors.push('Selecciona Estudiante, Formador o Administrador.');
  if (!Array.isArray(rawDnis) || rawDnis.length === 0 || rawDnis.length > 1000) {
    errors.push('Envía entre 1 y 1000 DNIs para revisar.');
  }
  const dnis = (Array.isArray(rawDnis) ? rawDnis : []).map((value, index) => {
    const rawDni = String(value == null ? '' : value).trim();
    const DNI = /^\d+$/.test(rawDni) && rawDni.length < 8 ? rawDni.padStart(8, '0') : rawDni;
    if (!/^\d{8}$/.test(DNI)) errors.push(`DNI ${index + 1} debe tener exactamente 8 dígitos numéricos.`);
    return DNI;
  });
  if (errors.length) return next(new AppError('Hay datos inválidos para la revisión de DNIs.', 400, errors));
  req.body = { rol, dnis: [...new Set(dnis)] };
  return next();
};

const validateUpdateUsuario = (req, res, next) => {
  const usuario = pickUsuarioFields(req.body);
  const errors = [];

  if (Object.keys(usuario).length === 0) {
    errors.push('Debe enviar al menos un campo valido para actualizar');
  }

  if (usuario.Correo !== undefined && usuario.Correo !== '' && !isValidEmail(usuario.Correo)) {
    errors.push('El campo Correo debe tener un formato valido');
  }

  if (usuario.fecha_ingreso !== undefined && !isValidDate(usuario.fecha_ingreso)) {
    errors.push('El campo fecha_ingreso debe usar el formato YYYY-MM-DD');
  }

  if (usuario.password !== undefined && !isValidPassword(usuario.password)) {
    errors.push('La contrasena debe tener al menos 4 caracteres');
  }

  if (usuario.rol_id !== undefined && (!Number.isInteger(Number(usuario.rol_id)) || Number(usuario.rol_id) <= 0)) {
    errors.push('El campo rol_id debe ser un numero entero positivo');
  }

  if (usuario.tipo_plan !== undefined && !ALLOWED_PLAN_TYPES.includes(usuario.tipo_plan)) {
    errors.push('El campo tipo_plan debe ser Gratuito o Pagado');
  }

  if (errors.length > 0) {
    return next(new AppError('Datos de usuario invalidos', 400, errors));
  }

  if (usuario.rol_id !== undefined) errors.push('Gestiona los roles desde la acción de roles');
  if (usuario.perfil_laboral_id !== undefined && usuario.perfil_laboral_id !== null && (!Number.isInteger(Number(usuario.perfil_laboral_id)) || Number(usuario.perfil_laboral_id) <= 0)) errors.push('Perfil laboral no válido');
  if (errors.length) return next(new AppError('Datos de usuario inválidos', 400, errors));
  if (usuario.perfil_laboral_id) usuario.perfil_laboral_id = Number(usuario.perfil_laboral_id);

  req.body = usuario;
  return next();
};

module.exports = {
  validateUsuarioId,
  validateCreateUsuario,
  validateImportUsuarios,
  validateImportDnis,
  validateUpdateUsuario,
};
