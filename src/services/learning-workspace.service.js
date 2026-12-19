const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('./supabase.service');
const student = require('./estudiante.service');
const AppError = require('../utils/AppError');
const file = process.env.LEARNING_WORKSPACE_FILE || path.join(__dirname, '../../data/learning-workspace.json');
const initial = () => ({ plans: {}, rewards: [], tasks: [], submissions: [], tickets: [], attendance: [], chats: {} });
const store=require('./persistent-state').createStore(db,'learning',file,()=>({...initial(),files:[]}));
const read=store.read,change=store.change;
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
function text(value, max = 4000) { if(typeof value !== 'string' || !value.trim() || value.length > max) throw new AppError('Texto obligatorio o demasiado largo',400); return value.trim(); }
function number(value, max=100000) { const n=Number(value); if(!Number.isFinite(n)||n<0||n>max)throw new AppError('Valor numérico inválido',400);return n; }
function date(value) { const parsed=new Date(value+'T12:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(value||'') || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0,10)!==value)throw new AppError('Fecha inválida',400);return value; }
async function userExists(userId) {const {data,error}=await db.from('usuarios').select('id,rol:roles!usuarios_rol_id_fkey(nombre)').eq('id',userId).maybeSingle();if(error||!data||data.rol?.nombre!=='Estudiante')throw new AppError('Estudiante no encontrado',404);return data;}
async function rows(table,userId){const q=db.from(table).select('*');if(userId!==undefined)q.eq('usuario_id',userId);const r=await q;if(r.error)throw new AppError('No se pudieron consultar los datos',500);return r.data||[];}
function paymentSummary(balance,plan,attendance=[]){
 const target=Number(plan?.target)||0,rateCents=Math.round((Number(plan?.dailyAmount)||0)*100);
 const configured=target>0&&rateCents>0;
 const milestones=configured?Math.floor(Math.max(0,balance)/target):0;
 const unlockedCents=milestones*rateCents;
 const validDays=attendance.filter(a=>plan?.dates?.includes(a.date));
 const validatedCents=validDays.filter(a=>a.academic==='Acreditado'&&a.status==='Presente').length*rateCents;
 const paidCents=validDays.filter(a=>a.payment==='Pagado').length*rateCents;
 return {configured,currency:'PEN',target,rate:rateCents/100,balance,milestones,unlocked:unlockedCents/100,validated:validatedCents/100,paid:paidCents/100,pendingValidation:Math.max(0,unlockedCents-validatedCents)/100,pendingPayment:Math.max(0,validatedCents-paidCents)/100,nextTarget:configured?(milestones+1)*target:null,remaining:configured?(milestones+1)*target-balance:null,progress:configured?Math.round((balance%target)/target*100):0};
}
async function overview(userId) {
 const dashboard=await student.getDashboard(userId), courseIds=dashboard.cursos.map(c=>Number(c.id));
 const [progress,lessons,modules,evaluations]=await Promise.all([rows('progreso_lecciones',userId),rows('lecciones'),rows('modulos'),student.getEvaluations(userId)]);
 const lessonIds=new Set(lessons.filter(l=>l.estado==='Publicado'&&modules.some(m=>Number(m.id)===Number(l.modulo_id)&&courseIds.includes(Number(m.curso_id)))).map(l=>Number(l.id)));
 const earned=progress.filter(p=>p.completado&&lessonIds.has(Number(p.leccion_id))).map(p=>({key:`lesson:${p.leccion_id}`,amount:20,label:'Microlección completada'}));
 evaluations.filter(e=>e.estado_estudiante==='Aprobado').forEach(e=>earned.push({key:`evaluation:${e.id}`,amount:30,label:e.titulo}));
 await change(s=>{for(const e of earned)if(!s.rewards.some(r=>r.userId===userId&&r.key===e.key))s.rewards.push({...e,userId,at:now()});});
 const s=await read(),rewards=s.rewards.filter(r=>r.userId===userId),balance=rewards.reduce((a,r)=>a+r.amount,0);
 const plan=s.plans[userId]||null;
 const payment=paymentSummary(balance,plan,s.attendance.filter(a=>a.userId===userId));
 const tasks=s.tasks.filter(t=>t.userId===userId).map(t=>({...t,submission:s.submissions.find(x=>x.taskId===t.id&&x.userId===userId)||null,attachment:s.files.find(f=>f.taskId===t.id&&f.userId===userId)||null}));
 return {plan,payment,rewards,balance,tasks,tickets:s.tickets.filter(t=>t.userId===userId),attendance:s.attendance.filter(a=>a.userId===userId),messages:s.chats[userId]||[],badges:[{name:'Primeros pasos',art:'badge',earned:dashboard.pasosCompletados>0},{name:'Conocimiento de campaña',art:'stage-training',earned:dashboard.cursosCompletados>0},{name:'Dominio comercial',art:'stage-accreditation',earned:dashboard.cursosAsignados>0&&dashboard.cursosPendientes===0}]};
}
async function setPlan(userId, body,actor){await userExists(userId);const dates=[...new Set((body.dates||[]).map(date))].sort();if(dates.length>60)throw new AppError('Máximo 60 jornadas',400);const plan={title:text(body.title,160),start:body.start?date(body.start):null,dates,target:number(body.target),conditions:text(body.conditions),dailyAmount:number(body.dailyAmount),currency:'PEN',updatedBy:actor,updatedAt:now()};return change(s=>s.plans[userId]=plan);}
async function createTask(userId,body,actor){await userExists(userId);const task={id:id(),userId,title:text(body.title,160),instructions:text(body.instructions),due:body.due?date(body.due):null,reward:number(body.reward,1000),createdBy:actor,createdAt:now()};return change(s=>{s.tasks.push(task);return task;});}
function submit(userId,taskId,body){const answer=text(body.answer,12000);return change(s=>{const task=s.tasks.find(t=>t.id===taskId&&t.userId===userId);if(!task)throw new AppError('Actividad no encontrada',404);let submission=s.submissions.find(x=>x.taskId===taskId&&x.userId===userId);if(submission&&submission.status!=='Devuelto')throw new AppError('La entrega ya fue enviada',409);if(!submission){submission={id:id(),taskId,userId};s.submissions.push(submission);}Object.assign(submission,{answer,status:'En revisión',submittedAt:now(),feedback:''});return submission;});}
function grade(submissionId,body,actor){if(!['Aprobado','Devuelto'].includes(body.status))throw new AppError('Estado inválido',400);const feedback=text(body.feedback);return change(s=>{const sub=s.submissions.find(x=>x.id===submissionId);if(!sub)throw new AppError('Entrega no encontrada',404);if(sub.status==='Aprobado')throw new AppError('La entrega ya fue aprobada',409);if(sub.status!=='En revisión')throw new AppError('Espera un nuevo envío',409);Object.assign(sub,{status:body.status,feedback,reviewedBy:actor,reviewedAt:now()});const task=s.tasks.find(t=>t.id===sub.taskId);if(body.status==='Aprobado'&&!s.rewards.some(r=>r.key===`task:${task.id}`))s.rewards.push({key:`task:${task.id}`,userId:sub.userId,amount:task.reward,label:task.title,at:now()});return sub;});}
function ticket(userId,body){return change(s=>{const t={id:id(),userId,message:text(body.message),status:'Abierto',createdAt:now(),reply:''};s.tickets.push(t);return t;});}
function reply(ticketId,body,actor){return change(s=>{const t=s.tickets.find(t=>t.id===ticketId);if(!t)throw new AppError('Solicitud no encontrada',404);Object.assign(t,{reply:text(body.reply),status:'Respondido',repliedBy:actor,repliedAt:now()});return t;});}
function attendance(userId,body,actor){const day=date(body.date);if(!['Pendiente','Presente','Ausente'].includes(body.status)||!['Pendiente','Acreditado'].includes(body.academic)||!['Pendiente','Pagado'].includes(body.payment))throw new AppError('Estado inválido',400);return change(s=>{const plan=s.plans[userId];if(!plan?.dates.includes(day))throw new AppError('Jornada no programada',400);if(body.academic==='Acreditado'&&body.status!=='Presente')throw new AppError('La acreditación requiere asistencia',400);if(body.payment==='Pagado'&&!body.reference?.trim())throw new AppError('Registra la referencia del pago',400);let a=s.attendance.find(a=>a.userId===userId&&a.date===day);if(!a){a={userId,date:day};s.attendance.push(a);}Object.assign(a,{status:body.status,academic:body.academic,payment:body.payment,reference:String(body.reference||'').slice(0,300),updatedBy:actor,updatedAt:now()});return a;});}
function chat(userId,message,answer){return change(s=>{s.chats[userId]=[...(s.chats[userId]||[]),{role:'user',text:message},{role:'assistant',text:answer}].slice(-100);});}
async function adminOverview(){const users=await rows('usuarios'),roles=await rows('roles'),memberships=await rows('usuario_roles');const studentRole=roles.find(r=>r.nombre==='Estudiante');const students=users.filter(u=>u.rol_id===studentRole?.id||memberships.some(m=>m.usuario_id===u.id&&m.rol_id===studentRole?.id)).map(u=>({id:u.id,name:[u.Nombres,u.apellidos].filter(Boolean).join(' ')||u.usuario}));return {...await read(),students};}
function settings(body){return change(s=>s.settings={name:text(body.name,100),description:text(body.description,300),color:/^#[0-9a-f]{6}$/i.test(body.color)?body.color:'#FF6B00'});}
async function htmlTrackingReport(learners, courses, assignments) {
 const [modules, lessons, tracking, progress] = await Promise.all([rows('modulos'), rows('lecciones'), rows('html_step_tracking'), rows('progreso_lecciones')]);
 const courseById = new Map(courses.map(item => [Number(item.id), item]));
 const moduleById = new Map(modules.map(item => [Number(item.id), item]));
 const userById = new Map(learners.map(item => [Number(item.id), item]));
 const trackingByKey = new Map(tracking.map(item => [`${item.usuario_id}:${item.leccion_id}`, item]));
 const progressByKey = new Map(progress.map(item => [`${item.usuario_id}:${item.leccion_id}`, item]));
 const lessonsByCourse = new Map();
 for (const lesson of lessons.filter(item => item.tipo_contenido === 'HTML' && item.estado === 'Publicado')) {
  const module = moduleById.get(Number(lesson.modulo_id));
  if (!module || module.estado !== 'Publicado') continue;
  const courseId = Number(module.curso_id);
  if (!lessonsByCourse.has(courseId)) lessonsByCourse.set(courseId, []);
  lessonsByCourse.get(courseId).push(lesson);
 }
 const result = [], seen = new Set();
 for (const assignment of assignments.filter(item => item.estado !== 'Cancelado')) {
  const user = userById.get(Number(assignment.usuario_id));
  const course = courseById.get(Number(assignment.curso_id));
  if (!user || !course || course.estado !== 'Publicado') continue;
  for (const lesson of lessonsByCourse.get(Number(course.id)) || []) {
   const key = `${user.id}:${lesson.id}`;
   if (seen.has(key)) continue;
   seen.add(key);
   const visit = trackingByKey.get(key), completion = progressByKey.get(key);
   result.push({usuario_id:user.id,curso_id:course.id,dni:user.DNI||'',nombre:[user.Nombres,user.apellidos].filter(Boolean).join(' ')||user.usuario,
    curso:course.nombre,paso:lesson.titulo,estado:completion?.completado?'Completado':visit?'En progreso':'No iniciado',
    tiempo_segundos:Number(visit?.visible_seconds||0),minimo_segundos:Number(lesson.html_min_visible_seconds||0),
    primer_acceso:visit?.first_access_at||'',ultimo_acceso:visit?.last_access_at||'',completado_at:completion?.completado_at||''});
  }
 }
 return result;
}
async function reports(){
 const [users,roles,memberships,courses,assignments,attempts,certificates]=await Promise.all([
  rows('usuarios'),rows('roles'),rows('usuario_roles'),rows('cursos'),rows('curso_asignaciones'),rows('evaluacion_intentos'),rows('certificados')
 ]);
 const studentRole=roles.find(role=>role.nombre==='Estudiante');
 const learners=users.filter(user=>user.rol_id===studentRole?.id||memberships.some(m=>m.usuario_id===user.id&&m.rol_id===studentRole?.id));
 const html_steps=await htmlTrackingReport(learners,courses,assignments);
 const secondsByUser=new Map();
 for(const step of html_steps)secondsByUser.set(Number(step.usuario_id),(secondsByUser.get(Number(step.usuario_id))||0)+step.tiempo_segundos);
 const progress=await Promise.all(learners.map(async user=>{
  const dashboard=await student.getDashboard(user.id);
  return {id:user.id,dni:user.DNI||'',nombre:[user.Nombres,user.apellidos].filter(Boolean).join(' ')||user.usuario,
   campana:user['Campaña']||'',grupo:user.grupo||'',perfil_laboral_id:user.perfil_laboral_id||null,
   _course_ids:assignments.filter(item=>item.usuario_id===user.id&&item.estado!=='Cancelado').map(item=>item.curso_id),
   cursos:dashboard.cursosAsignados,completados:dashboard.cursosCompletados,avance:dashboard.avanceGeneral,
   horas:dashboard.horasCapacitacion,tiempo_html_min:Math.floor((secondsByUser.get(Number(user.id))||0)/60),certificados:dashboard.certificadosObtenidos};
 }));
 return {students:progress,html_steps,
  courses:courses.map(course=>({id:course.id,nombre:course.nombre,estado:course.estado,creado_por:course.creado_por})),
  evaluations:attempts.map(attempt=>({id:attempt.id,usuario_id:attempt.usuario_id,evaluacion_id:attempt.evaluacion_id,estado:attempt.estado,porcentaje:attempt.porcentaje})),
  certificates:certificates.map(certificate=>({id:certificate.id,usuario_id:certificate.usuario_id,curso_id:certificate.curso_id,codigo:certificate.codigo,emitido_at:certificate.emitido_at||certificate.created_at}))};
}
function attach(userId,taskId,upload){
 if(!db.isLocalDatabase)return attachRemote(userId,taskId,upload);
 if(!upload||!Buffer.isBuffer(upload.buffer)||upload.size>20*1024*1024||! /\.(pdf|docx?|xlsx?|pptx?|png|jpe?g|webp|zip)$/i.test(upload.originalname))throw new AppError('Adjunta un archivo compatible de hasta 20 MB',400);
 return change(s=>{const task=s.tasks.find(t=>t.id===taskId&&t.userId===userId);if(!task)throw new AppError('Actividad no encontrada',404);const submission=s.submissions.find(x=>x.taskId===taskId&&x.userId===userId);if(submission&&submission.status!=='Devuelto')throw new AppError('No se puede modificar una entrega enviada',409);const item={id:id(),taskId,userId,name:upload.originalname.slice(0,180),size:upload.size,at:now()};const root=path.join(path.dirname(file),'learning-files');fs.mkdirSync(root,{recursive:true});fs.writeFileSync(path.join(root,item.id),upload.buffer,{flag:'wx'});s.files=s.files.filter(f=>!(f.taskId===taskId&&f.userId===userId));s.files.push(item);return item;});
}
function download(fileId,user){if(!db.isLocalDatabase)return downloadRemote(fileId,user);const item=read().files.find(f=>f.id===fileId);if(!item||!(item.userId===user.id||['Administrador','Instructor'].includes(user.rol?.nombre)))throw new AppError('Archivo no disponible',404);return {...item,path:path.join(path.dirname(file),'learning-files',item.id)};}
module.exports={overview,setPlan,createTask,submit,grade,ticket,reply,attendance,chat,adminOverview,text,settings,reports,attach,download,paymentSummary};

async function attachRemote(userId,taskId,upload){
 if(!upload||!Buffer.isBuffer(upload.buffer)||upload.size>20*1024*1024||! /\.(pdf|docx?|xlsx?|pptx?|png|jpe?g|webp|zip)$/i.test(upload.originalname))throw new AppError('Adjunta un archivo compatible de hasta 20 MB',400);
 function allowed(state){const task=state.tasks.find(t=>t.id===taskId&&t.userId===userId);if(!task)throw new AppError('Actividad no encontrada',404);const sub=state.submissions.find(x=>x.taskId===taskId&&x.userId===userId);if(sub&&sub.status!=='Devuelto')throw new AppError('No se puede modificar una entrega enviada',409);}
 allowed(await read());const item={id:id(),taskId,userId,name:upload.originalname.slice(0,180),size:upload.size,at:now()};item.storagePath=userId+'/'+item.id;
 const bucket=db.storage.from('lms-entregas');const {error}=await bucket.upload(item.storagePath,upload.buffer,{contentType:upload.mimetype||'application/octet-stream',upsert:false});if(error)throw new AppError('No se pudo guardar el archivo',503);
 try{return await change(state=>{allowed(state);state.files||=[];state.files=state.files.filter(f=>!(f.taskId===taskId&&f.userId===userId));state.files.push(item);return item;});}catch(e){await bucket.remove([item.storagePath]);throw e;}
}
async function downloadRemote(fileId,user){const item=(await read()).files?.find(f=>f.id===fileId);if(!item||!(item.userId===user.id||['Administrador','Instructor'].includes(user.rol?.nombre)))throw new AppError('Archivo no disponible',404);const {data,error}=await db.storage.from('lms-entregas').createSignedUrl(item.storagePath,60,{download:item.name});if(error)throw new AppError('No se pudo abrir el archivo',503);return {...item,signedUrl:data.signedUrl};}
