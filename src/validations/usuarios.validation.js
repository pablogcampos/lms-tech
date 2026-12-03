const AppError = require('../utils/AppError');

const ALLOWED_FIELDS = [
  'DNI',
  'Nombres',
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

  req.body = { DNI: usuario.DNI, Nombres: usuario.Nombres, Campaña: usuario.Campaña };
  return next();
};


const validateImportUsuarios = (req, res, next) => {
  const body = req.body || {};
  const allowedRoles = ['Estudiante', 'Instructor', 'Administrador'];
  const errors = [];
  const rol = typeof body.rol === 'string' ? body.rol.trim() : '';

  if (!allowedRoles.includes(rol)) errors.push('Selecciona Estudiante, Formador o Administrador.');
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
    const DNI = /^\\d+$/.test(rawDni) && rawDni.length < 8 ? rawDni.padStart(8, '0') : rawDni;
    const Nombres = String(row && row.Nombres != null ? row.Nombres : '').trim();
    const Campaña = String(row && row.Campaña != null ? row.Campaña : '').trim();

    if (!/^\d{8}$/.test(DNI)) errors.push(`Fila ${fila}: DNI debe tener exactamente 8 dígitos.`);
    if (!Nombres) errors.push(`Fila ${fila}: falta el nombre.`);
    else if (Nombres.length > 200) errors.push(`Fila ${fila}: el nombre supera 200 caracteres.`);
    if (!Campaña) errors.push(`Fila ${fila}: falta la campaña.`);
    else if (Campaña.length > 200) errors.push(`Fila ${fila}: la campaña supera 200 caracteres.`);
    if (/^\d{8}$/.test(DNI)) {
      const previousRow = seen.get(DNI);
      if (previousRow) errors.push(`Fila ${fila}: DNI duplicado en la plantilla (también aparece en fila ${previousRow}).`);
      else seen.set(DNI, fila);
    }

    return { DNI, Nombres, Campaña, fila };
  });

  if (errors.length) return next(new AppError('Corrige los datos señalados en la plantilla antes de importar.', 400, errors));
  req.body = { rol, usuarios: usuarios.map(({ DNI, Nombres, Campaña }) => ({ DNI, Nombres, Campaña })) };
  return next();
};

const validateImportDnis = (req, res, next) => {
  const body = req.body || {};
  const rol = typeof body.rol === 'string' ? body.rol.trim() : '';
  const allowedRoles = ['Estudiante', 'Instructor', 'Administrador'];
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

  if (usuario.Correo !== undefined && !isValidEmail(usuario.Correo)) {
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

  if (usuario.rol_id !== undefined) {
    usuario.rol_id = Number(usuario.rol_id);
  }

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
