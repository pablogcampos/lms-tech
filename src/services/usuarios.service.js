const bcrypt = require('bcryptjs');

const supabase = require('./supabase.service');
const AppError = require('../utils/AppError');
const rbac = require('./rbac.service');

const TABLE = 'usuarios';
const USUARIO_SELECT = '*, rol:roles!usuarios_rol_id_fkey(id,nombre,descripcion)';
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
    nombre_completo: [safeUsuario.Nombres,safeUsuario.apellidos].filter(Boolean).join(' '),
    rol_nombre: safeUsuario.rol ? safeUsuario.rol.nombre : null,
    tipo_plan: safeUsuario.tipo_plan || 'Gratuito',
  };
};

const prepareUsuarioPayload = async (usuario) => {
  const payload = { ...usuario };
  delete payload.role_ids;
  if(payload.Correo==='')payload.Correo=null;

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

  const [assignments, roles, profiles] = await Promise.all([
    supabase.from('usuario_roles').select('usuario_id,rol_id'),
    supabase.from('roles').select('id,nombre,descripcion'),
    supabase.from('perfiles_laborales').select('id,nombre'),
  ]);
  [assignments,roles,profiles].forEach((result)=>{const appError=normalizeSupabaseError(result.error);if(appError)throw appError;});
  return data.map((user)=>sanitizeUsuario({ ...user,
    roles: roles.data.filter((role)=>role.id===user.rol_id || assignments.data.some((assignment)=>assignment.usuario_id===user.id&&assignment.rol_id===role.id)),
    perfil_laboral: profiles.data.find((profile)=>profile.id===user.perfil_laboral_id)||null,
  }));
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
    .select('id,DNI,rol_id')
    .in('DNI', uniqueDnis);
  const appError = normalizeSupabaseError(error);
  if (appError) throw appError;
  const ids=(data||[]).map((user)=>user.id);
  const assignments=ids.length?await supabase.from('usuario_roles').select('usuario_id,rol_id').in('usuario_id',ids):{data:[],error:null};
  const assignmentError=normalizeSupabaseError(assignments.error);if(assignmentError)throw assignmentError;
  return [...new Set((data||[]).filter((user)=>Number(user.rol_id)===Number(roleId)||assignments.data.some((item)=>item.usuario_id===user.id&&Number(item.rol_id)===Number(roleId))).map((user)=>String(user.DNI)))];
};

const findExistingPeople = async (dnis) => {
  const values=[...new Set((dnis||[]).map(String).filter(Boolean))];
  if(!values.length)return [];
  const {data,error}=await supabase.from(TABLE).select('id,DNI,Nombres,rol_id').in('DNI',values);
  const appError=normalizeSupabaseError(error);if(appError)throw appError;
  return data||[];
};

const createUsuariosFromTemplate = async ({usuarios,rol,confirm_privileged,confirm_existing},actor) => {
  const identity=require('./identity.service');
  const catalog=await identity.catalogs();
  const roleMap=new Map(catalog.roles.map((item)=>[item.nombre,item]));
  const profileMap=new Map(catalog.profiles.map((item)=>[item.nombre.toLocaleLowerCase('es'),item]));
  const campaigns=new Set(catalog.campaigns.filter((item)=>item.activo).map((item)=>item.nombre.toLocaleLowerCase('es')));
  const existing=await findExistingPeople(usuarios.map((item)=>item.DNI));
  const duplicateRoles=new Map();
  for(const name of new Set(usuarios.map((item)=>item.rol||rol||'Estudiante'))){
    const role=roleMap.get(name);
    if(role)duplicateRoles.set(name,new Set(await findExistingUserDnis(usuarios.map((item)=>item.DNI),role.id)));
  }
  const byDni=new Map();for(const user of existing){const list=byDni.get(user.DNI)||[];list.push(user);byDni.set(user.DNI,list);}
  const errors=[];const plans=[];
  for(const [index,row] of usuarios.entries()){
    const chosen=roleMap.get(row.rol||rol||'Estudiante');
    const profile=row.perfil_laboral?profileMap.get(row.perfil_laboral.toLocaleLowerCase('es')):null;
    const matches=byDni.get(row.DNI)||[];
    if(!chosen)errors.push(`Fila ${index+2}: rol no válido`);
    if(row.perfil_laboral&&!profile?.activo)errors.push(`Fila ${index+2}: perfil laboral no válido`);
    if(!campaigns.has(row.Campaña.toLocaleLowerCase('es')))errors.push(`Fila ${index+2}: campaña no válida`);
    if(!rbac.hasRole(actor,'Administrador')&&!(actor.scopes||[]).some((scope)=>scope.tipo==='campana'&&scope.valor===row.Campaña))errors.push(`Fila ${index+2}: campaña fuera de tus asignaciones`);
    if(matches.length>1)errors.push(`Fila ${index+2}: hay varias cuentas con ese DNI; requiere consolidación manual`);
    if(chosen&&duplicateRoles.get(chosen.nombre)?.has(row.DNI))errors.push(`Fila ${index+2}: DNI ya tiene el rol ${chosen.nombre}`);
    if(chosen&&chosen.nombre!=='Estudiante'&&!confirm_privileged)errors.push(`Fila ${index+2}: confirma expresamente la asignación del rol privilegiado`);
    if(matches.length&&!confirm_existing)errors.push(`Fila ${index+2}: confirma la adición de rol a la cuenta existente`);
    plans.push({row,chosen,profile,existing:matches[0]});
  }
  if(errors.length)throw new AppError('La importación requiere correcciones o confirmación',409,errors);
  if(plans.some((item)=>item.chosen?.nombre!=='Estudiante'||item.existing)&&!rbac.hasPermission(actor,'roles.manage'))throw new AppError('No puedes asignar roles privilegiados o a cuentas existentes',403);
  let created=0,updated=0;
  const credentials=[];
  for(const plan of plans){
    const {row,chosen,profile,existing:user}=plan;
    if(user){
      const access=await rbac.accessFor({...user,rol_id:user.rol_id});
      const assigned=await identity.setRoles(user.id,{primary_role_id:user.rol_id,role_ids:[...new Set([...access.roles.map((item)=>item.id),chosen.id])]},actor);
      if(assigned.temporary_password)credentials.push({DNI:row.DNI,rol:chosen.nombre,temporary_password:assigned.temporary_password});
      updated++;
    }else{
      const privileged=chosen.nombre!=='Estudiante';
      const temporaryPassword=privileged?require('crypto').randomBytes(12).toString('base64url'):null;
      await createUsuario({DNI:row.DNI,Nombres:row.Nombres,apellidos:row.apellidos||'',Correo:row.Correo||null,
        perfil_laboral_id:profile?.id||null,grupo:row.grupo||'',Campaña:row.Campaña,Estado:row.Estado||'Activo',rol_id:chosen.id,
        ...(temporaryPassword?{password:temporaryPassword,requiere_cambio_password:true}:{})},actor.id);
      if(temporaryPassword)credentials.push({DNI:row.DNI,rol:chosen.nombre,temporary_password:temporaryPassword});
      created++;
    }
  }
  return {created,updated,credentials};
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
    .select('id,nombre')
    .eq(usuario.rol_id ? 'id' : 'nombre', usuario.rol_id || 'Estudiante')
    .maybeSingle();
  const roleAppError = normalizeSupabaseError(roleError);
  if (roleAppError) throw roleAppError;
  if (!role) throw new AppError('No se encontró el rol seleccionado', 400);
  if (role.nombre !== 'Estudiante' && usuario.password && usuario.password.length < 8) throw new AppError('Las cuentas de gestión requieren al menos 8 caracteres de contraseña',400);
  if (usuario.perfil_laboral_id) {
    const profile = await supabase.from('perfiles_laborales').select('id').eq('id',usuario.perfil_laboral_id).eq('activo',true).maybeSingle();
    if (profile.error || !profile.data) throw new AppError('El perfil laboral no existe o está inactivo',400);
  }
  const student = role.nombre === 'Estudiante';

  const payload = await prepareUsuarioPayload({
    ...usuario,
    usuario: `dni_${dni}`,
    password: usuario.password || require('crypto').randomBytes(32).toString('hex'),
    Estado: usuario.Estado || 'Activo',
    rol_id: role.id,
    tipo_plan: 'Gratuito',
    dni_access_enabled: student,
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

  const assigned = await supabase.from('usuario_roles').insert({usuario_id:data.id,rol_id:role.id,assigned_by:actorId||null});
  const assignmentError=normalizeSupabaseError(assigned.error);
  if(assignmentError)throw assignmentError;
  if(actorId)await rbac.audit(actorId,data.id,'users.create',{role:role.nombre});

  return sanitizeUsuario(data);
};

const updateUsuario = async (id, usuario) => {
  if (usuario.rol_id !== undefined) throw new AppError('Gestiona los roles desde la acción de roles', 400);
  const payload = await prepareUsuarioPayload(usuario);
  const current = await getUsuarioWithPasswordById(id);
  if (payload.Estado && payload.Estado !== 'Activo' && current.Estado === 'Activo' && current.rol?.nombre === 'Administrador') {
    const admins = await supabase.from('usuarios').select('id').eq('rol_id',current.rol_id).eq('Estado','Activo');
    const adminError = normalizeSupabaseError(admins.error); if(adminError)throw adminError;
    if ((admins.data||[]).length <= 1) throw new AppError('No se puede desactivar al último administrador activo',409);
  }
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

const resetPassword = async (id, password = require('crypto').randomBytes(12).toString('base64url')) => {
  const password_hash = await bcrypt.hash(password, 10);

  const { data, error } = await supabase
    .from(TABLE)
    .update({ password_hash, requiere_cambio_password: true })
    .eq('id', id)
    .select(USUARIO_SELECT)
    .maybeSingle();

  const appError = normalizeSupabaseError(error);
  if (appError) throw appError;

  if (!data) {
    throw new AppError('Usuario no encontrado', 404);
  }

  return { ...sanitizeUsuario(data), temporary_password: password };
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
  findExistingPeople,
  updateUsuario,
  resetPassword,
  deleteUsuario,
};
