const crypto=require('crypto');
const jwt=require('jsonwebtoken');
const db=require('./supabase.service');
const users=require('./usuarios.service');
const AppError=require('../utils/AppError');
const denied=()=>new AppError('Acceso por DNI no disponible. Contacta al administrador.',403);
async function hasPrivilegedRole(userId){
 const [assignments,roles]=await Promise.all([db.from('usuario_roles').select('rol_id').eq('usuario_id',userId),db.from('roles').select('id,nombre')]);
 if(assignments.error||roles.error)throw new AppError('No se pudo verificar los roles',503);
 const privileged=new Set((roles.data||[]).filter((role)=>!['Estudiante','Postulante'].includes(role.nombre)).map((role)=>Number(role.id)));
 return (assignments.data||[]).some((item)=>privileged.has(Number(item.rol_id)));
}
async function configure(id,body,actor){
 if(typeof body.enabled!=='boolean')throw new AppError('Indica si el acceso está activo',400);
 const user=await users.getUsuarioWithPasswordById(id);
 const dni=typeof body.dni==='string'?body.dni.trim():'';
 if(body.enabled&&(!/^[0-9]{8}$/.test(dni)||user.rol?.nombre!=='Estudiante'||user.Estado!=='Activo'||await hasPrivilegedRole(user.id)))throw new AppError('El acceso por DNI solo está disponible para cuentas exclusivamente de estudiante.',400);
 const payload={dni_access_enabled:body.enabled,dni_access_version:crypto.randomUUID(),dni_access_updated_by:actor,dni_access_updated_at:new Date().toISOString()};
 if(body.enabled){payload.DNI=dni;const found=await db.from('usuarios').select('id').eq('DNI',dni).eq('dni_access_enabled',true);if(found.error)throw new AppError('No se pudo verificar el DNI',503);if(found.data.some(x=>x.id!==id))throw new AppError('Este DNI ya tiene un acceso activo.',409);}
 const {data,error}=await db.from('usuarios').update(payload).eq('id',id).select('*, rol:roles(id,nombre,descripcion)').single();
 if(error)throw new AppError(error.code==='23505'?'Este DNI ya tiene un acceso activo.':'No se pudo guardar el acceso.',error.code==='23505'?409:503);
 return users.sanitizeUsuario(data);
}
async function activate(body,actor){
 const dni=typeof body.dni==='string'?body.dni.trim():'';
 if(!/^[0-9]{8}$/.test(dni))throw new AppError('Ingresa un DNI de 8 dígitos.',400);
 async function existing(){
  const {data,error}=await db.from('usuarios').select('*, rol:roles(id,nombre,descripcion)').eq('DNI',dni);
  if(error)throw new AppError('No se pudo consultar el DNI.',503);
  if(data.length>1)throw new AppError('Hay varias cuentas con este DNI. Revisa los usuarios antes de activarlo.',409);
  if(!data.length)return null;
  const user=data[0];
  if(user.rol?.nombre!=='Estudiante'||user.Estado!=='Activo'||await hasPrivilegedRole(user.id))throw new AppError('El DNI pertenece a una cuenta no habilitada como estudiante activo. Revísala en Usuarios.',409);
  return user.dni_access_enabled?users.sanitizeUsuario(user):configure(user.id,{dni,enabled:true},actor);
 }
 const found=await existing();if(found)return found;
 const role=await db.from('roles').select('id').eq('nombre','Estudiante').single();
 if(role.error||!role.data)throw new AppError('No se pudo consultar el rol Estudiante.',503);
 const password_hash=await require('bcryptjs').hash(crypto.randomBytes(32).toString('hex'),10);
 const {data,error}=await db.from('usuarios').insert({DNI:dni,Nombres:'Estudiante',usuario:'dni_'+dni,Estado:'Activo',rol_id:role.data.id,tipo_plan:'Gratuito',password_hash,dni_access_enabled:true,dni_access_version:crypto.randomUUID(),dni_access_updated_by:actor,dni_access_updated_at:new Date().toISOString()}).select('*, rol:roles(id,nombre,descripcion)').single();
 if(error){if(error.code==='23505'){const concurrent=await existing();if(concurrent)return concurrent;throw new AppError('Ya existe una cuenta con ese identificador. Revisa Usuarios.',409);}throw new AppError('No se pudo activar el DNI.',503);}
 return users.sanitizeUsuario(data);
}
const attempts=new Map();
function limit(req,res,next){const key=req.ip,now=Date.now();for(const [k,v]of attempts)if(v.until<=now)attempts.delete(k);let entry=attempts.get(key);if(!entry){if(attempts.size>=10000)return next(new AppError('Intenta más tarde.',429));entry={count:0,until:now+15*60*1000};attempts.set(key,entry);}if(++entry.count>20){res.set('Retry-After',String(Math.ceil((entry.until-now)/1000)));return next(new AppError('Demasiados intentos. Intenta en 15 minutos.',429));}next();}
async function login(body){
 const dni=typeof body.dni==='string'?body.dni.trim():'';if(!/^[0-9]{8}$/.test(dni))throw new AppError('Ingresa un DNI de 8 dígitos.',400);
 const {data,error}=await db.from('usuarios').select('*, rol:roles(id,nombre,descripcion)').eq('DNI',dni).eq('dni_access_enabled',true).maybeSingle();
 if(error)throw new AppError('No se pudo comprobar el acceso.',503);
 if(!data||data.Estado!=='Activo'||data.rol?.nombre!=='Estudiante'||!data.dni_access_version||await hasPrivilegedRole(data.id))throw denied();
 return {token:jwt.sign({id:data.id,dniAccess:data.dni_access_version},process.env.JWT_SECRET,{expiresIn:'8h'}),usuario:users.sanitizeUsuario(data)};
}
module.exports={configure,activate,login,limit};
