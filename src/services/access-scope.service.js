const rbac=require('./rbac.service');
const db=require('./supabase.service');
const AppError=require('../utils/AppError');
function visibleUser(user,actor,managedCourses=[]){
  if(rbac.hasRole(actor,'Administrador'))return true;
  if((user.roles||[]).some((role)=>role.nombre==='Administrador')||user.rol?.nombre==='Administrador')return false;
  const scopes=actor.scopes||[];
  const campaigns=scopes.filter((scope)=>scope.tipo==='campana').map((scope)=>scope.valor);
  const groups=scopes.filter((scope)=>scope.tipo==='grupo').map((scope)=>scope.valor);
  const courseIds=new Set(managedCourses.map(Number));
  const checks=[];
  if(campaigns.length)checks.push(campaigns.includes(user.Campaña));
  if(groups.length)checks.push(groups.includes(user.grupo));
  if(courseIds.size)checks.push((user.course_ids||user._course_ids||[]).some((id)=>courseIds.has(Number(id))));
  return checks.length>0&&checks.every(Boolean);
}
async function managedCourseIds(actor){
  const ids=new Set((actor.scopes||[]).filter((scope)=>scope.tipo==='curso').map((scope)=>Number(scope.valor)));
  const own=await db.from('cursos').select('id').eq('creado_por',actor.id);
  if(own.error)throw new AppError('No se pudo comprobar el alcance de cursos',503,own.error.message);
  for(const course of own.data||[])ids.add(Number(course.id));
  return [...ids];
}
async function filterUsers(users,actor){
  if(rbac.hasRole(actor,'Administrador'))return users;
  const courses=await managedCourseIds(actor);
  const ids=users.map((user)=>user.id);
  const result=ids.length?await db.from('curso_asignaciones').select('usuario_id,curso_id').in('usuario_id',ids).neq('estado','Cancelado'):{data:[],error:null};
  if(result.error)throw new AppError('No se pudo comprobar las asignaciones',503,result.error.message);
  return users.filter((user)=>visibleUser({...user,course_ids:(result.data||[]).filter((item)=>Number(item.usuario_id)===Number(user.id)).map((item)=>item.curso_id)},actor,courses));
}
async function assertUser(userId,actor){
  if(rbac.hasRole(actor,'Administrador'))return;
  const {data,error}=await db.from('usuarios').select('id,"Campaña",grupo,rol_id').eq('id',Number(userId)).maybeSingle();
  if(error)throw new AppError('No se pudo comprobar el alcance',503,error.message);
  if(!data)throw new AppError('Usuario fuera de tus asignaciones',403);
  const access=await rbac.accessFor(data);
  if(access.roles.some((role)=>role.nombre==='Administrador'))throw new AppError('No puedes gestionar una cuenta administradora',403);
  const courses=await managedCourseIds(actor);
  const result=await db.from('curso_asignaciones').select('curso_id').eq('usuario_id',Number(userId)).neq('estado','Cancelado');
  if(result.error)throw new AppError('No se pudo comprobar el alcance',503,result.error.message);
  if(!visibleUser({...data,course_ids:(result.data||[]).map((item)=>item.curso_id)},actor,courses))throw new AppError('Usuario fuera de tus asignaciones',403);
}
function filterReport(report,actor){
  const courses=new Set([...(actor.scopes||[]).filter((scope)=>scope.tipo==='curso').map((scope)=>Number(scope.valor)),
    ...(report.courses||[]).filter((course)=>Number(course.creado_por)===Number(actor.id)).map((course)=>Number(course.id))]);
  const students=(report.students||[]).filter((student)=>visibleUser({Campaña:student.campana,grupo:student.grupo,_course_ids:student._course_ids},actor,[...courses]))
    .map(({_course_ids,...student})=>student);
  if(rbac.hasRole(actor,'Administrador'))return {...report,students};
  const ids=new Set(students.map((student)=>Number(student.id)));
  return {...report,students,evaluations:(report.evaluations||[]).filter((item)=>ids.has(Number(item.usuario_id))),
    html_steps:(report.html_steps||[]).filter((item)=>ids.has(Number(item.usuario_id))&&courses.has(Number(item.curso_id))),
    certificates:(report.certificates||[]).filter((item)=>ids.has(Number(item.usuario_id))),
    courses:(report.courses||[]).filter((item)=>courses.has(Number(item.id)))};
}
module.exports={visibleUser,managedCourseIds,filterUsers,assertUser,filterReport};
