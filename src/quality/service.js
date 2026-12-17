const D=require('./domain');
const sharp=require('sharp');
const crypto=require('crypto');
const ExcelJS=require('exceljs');
const AppError=require('../utils/AppError');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const id=value=>{if(!UUID.test(String(value)))D.fail('Identificador inválido');return value;};
async function result(query) { const {data,error,count}=await query;if(error)throw new AppError(error.code==='23505'?'Registro duplicado. Consulta el caso existente.':error.code==='40001'?'El registro cambió. Recarga antes de guardar.':'No se pudo completar la operación de Calidad',error.code==='23505'||error.code==='40001'?409:503);return {data,count}; }
async function images(files=[]) {
 if(files.length>5)D.fail('Máximo 5 evidencias');
 const output=[];let total=0;
 for(const [i,file] of files.entries()){
  if(!['image/png','image/jpeg','image/webp'].includes(file.mimetype)||file.buffer.length>5*1024*1024)D.fail('Usa PNG, JPEG o WEBP de hasta 5 MB');
  try {
   const image=sharp(file.buffer,{limitInputPixels:16000000,animated:false,failOn:'warning'});
   const meta=await image.metadata();
   if(!['png','jpeg','webp'].includes(meta.format)||(meta.pages||1)>1)D.fail('Imagen no compatible');
   const bytes=await image.rotate().png().toBuffer();
   if(bytes.length>8*1024*1024)D.fail('La imagen procesada supera 8 MB');
   total+=bytes.length;if(total>16*1024*1024)D.fail('Las evidencias procesadas superan 16 MB en total');
   output.push({data:bytes.toString('base64'),filename:'evidencia-'+(i+1)+'.png'});
  } catch(e) { if(e.isOperational)throw e;D.fail('La evidencia no contiene una imagen válida'); }
 }return output;
}
function createService(db) {
 const table=name=>db.from('quality_'+name);
 const rows=async q=>(await result(q)).data;
 const all=async query=>{const out=[];for(let offset=0;;offset+=1000){const batch=await rows(query.range(offset,offset+999));out.push(...batch);if(batch.length<1000)return out;if(out.length>=100000)D.fail('Consulta demasiado extensa; solicita un rango menor',413);}};
 async function audit(actor,action,resource) {await result(table('access_log').insert({actor_id:actor.id,action,resource:String(resource).slice(0,120)}));}
 async function actor(user) {
  if(['Estudiante','Postulante'].includes(user.rol?.nombre)||user.Estado!=='Activo')D.fail('Acceso de Calidad no autorizado',403);
  if(user.rol?.nombre==='Administrador')return {id:user.id,name:user.Nombres,role:'Administrador'};
  const membership=await rows(table('members').select('*').eq('user_id',user.id).eq('active',true).maybeSingle());
  if(!membership){
   const extended=await rows(table('v2_access').select('*').eq('user_id',user.id).eq('active',true).maybeSingle());
   if(!extended)D.fail('Solicita acceso al administrador de Calidad',403);
   return {id:user.id,name:user.Nombres,role:extended.profile,campaign_id:extended.campaign_id};
  }
  return {...membership,id:user.id,name:user.Nombres};
 }
 function scope(query,actor) {
  if(actor.role==='Supervisor')return query.eq('supervisor_id',actor.supervisor_id);
  if(actor.role==='Asesor')return query.eq('advisor_id',actor.advisor_id);
  if(!['Administrador','Calidad'].includes(actor.role))D.fail('Acceso no autorizado',403);
  return query;
 }
 const admin=a=>{if(a.role!=='Administrador')D.fail('Solo el administrador puede configurar',403);};
 const author=a=>{if(!['Administrador','Calidad'].includes(a.role))D.fail('Solo Calidad puede emitir alertas',403);};
 async function catalogs(a) {
  if(a.role==='Formador')return {advisors:[],campaigns:await all(table('campaigns').select('id,name').eq('id',a.campaign_id)),supervisors:[],settings:{},template:{},types:[],variables:[]};
  let advisors=table('advisors').select('*');
  if(a.role==='Supervisor')advisors=advisors.eq('supervisor_id',a.supervisor_id);
  if(a.role==='Asesor')advisors=advisors.eq('id',a.advisor_id);
  if(['Monitor de Calidad','Formador'].includes(a.role))advisors=advisors.eq('campaign_id',a.campaign_id);
  const [people,campaigns,supervisors,settings,templates]=await Promise.all([all(advisors),all(table('campaigns').select('*')),all(table('supervisors').select('*')),rows(table('settings').select('*').eq('id',1).single()),rows(table('templates').select('*').order('id',{ascending:false}).limit(1))]);
  const full=['Administrador','Calidad','Jefe de Calidad'].includes(a.role);
  return {advisors:people,campaigns:full?campaigns:campaigns.filter(c=>people.some(p=>p.campaign_id===c.id)),supervisors:full?supervisors:supervisors.filter(s=>people.some(p=>p.supervisor_id===s.id)),settings,template:templates[0]||{id:null,body:D.TEMPLATE},types:D.TYPES.map((name,i)=>({name,enabled:i===0})),variables:D.ALLOWED};
 }
 async function get(a,alertId,log=true) {
  const alert=await rows(scope(table('alerts').select('*').eq('id',id(alertId)),a).maybeSingle());
  if(!alert)D.fail('Alerta no encontrada',404);
  const [events,evidence]=await Promise.all([all(table('events').select('*').eq('alert_id',alert.id).order('created_at').order('id')),all(table('evidence').select('id,filename,mime,created_at,event_id').eq('alert_id',alert.id).order('id'))]);
  if(log)await audit(a,'read-alert',alert.id);
  return {...alert,events,evidence};
 }
 function filters(query,f={}) {
  for(const key of ['campaign_id','supervisor_id','advisor_id'])if(f[key])query=query.eq(key,id(f[key]));
  if(f.auditor_id){if(!/^\d+$/.test(String(f.auditor_id)))D.fail('Auditor inválido');query=query.eq('auditor_id',f.auditor_id);}
  if(f.state){if(!D.STATES.includes(f.state))D.fail('Estado inválido');query=query.eq('state',f.state);}
  if(f.type){if(f.type!==D.TYPES[0])D.fail('Tipo no habilitado');query=query.eq('type',f.type);}
  if(f.hour!==undefined&&f.hour!==''){if(!/^\d{1,2}$/.test(String(f.hour))||Number(f.hour)>23)D.fail('Hora inválida');query=query.eq('lima_hour',Number(f.hour));}
  if(f.from)query=query.gte('created_at',D.instant(f.from,'desde'));
  if(f.to)query=query.lte('created_at',D.instant(f.to,'hasta'));
  if(f.q)query=query.ilike('search_text','%'+D.text(f.q,'búsqueda',100).replace(/[%_\\]/g,'')+'%');
  return query;
 }
 async function list(a,f={},all=false) {
  await audit(a,'list-alerts','filtered-records');
  const sort=['created_at','excess_seconds','advisor_name','state','code'].includes(f.sort)?f.sort:'created_at';
  const size=50,page=Math.max(1,Math.min(2000,Number(f.page)||1)),out=[];
  const query=()=>filters(scope(table('alerts').select('*',{count:'exact'}),a),f).order(sort,{ascending:f.direction==='asc'}).order('id');
  if(!all){const r=await result(query().range((page-1)*size,page*size-1));return {rows:r.data,total:r.count,page,size};}
  for(let offset=0;offset<10000;offset+=1000){const r=await result(query().range(offset,offset+999));if(r.count>10000)D.fail('Reduce el rango: máximo 10 000 incidencias por consulta o exportación',413);out.push(...r.data);if(r.data.length<1000)return out;}return out;
 }
 async function create(a,input,files) {
  author(a);id(input.request_key);if(!files.length)D.fail('Adjunta al menos una evidencia');
  if(input.smart_intake===true&&input.reviewed!==true)D.fail('Valida los datos y las evidencias antes de guardar');
  const {intake_metrics,...stableInput}=input;
  const metrics={};if(intake_metrics&&typeof intake_metrics==='object'){
   for(const key of ['registration_ms','ocr_ms','auto_fields','corrected_fields','ocr_errors','duplicate_checks']){
    const n=intake_metrics[key];if(Number.isFinite(n)&&n>=0)metrics[key]=Math.min(Math.round(n),key.endsWith('_ms')?86400000:1000);
   }metrics.mode=intake_metrics.mode==='ocr'?'ocr':'manual';metrics.source='client';
  }
  const evidence=await images(files),hash=D.fingerprint({input:stableInput,evidence});
  const existing=await rows(table('alerts').select('id,request_hash').eq('auditor_id',a.id).eq('request_key',input.request_key).maybeSingle());
  if(existing){if(existing.request_hash!==hash)D.fail('Esta solicitud ya fue guardada con otros datos. Abre una nueva alerta.',409);return {alert:await get(a,existing.id),duplicate:true};}
  const cat=await catalogs(a),advisor=cat.advisors.find(p=>p.id===input.advisor_id&&p.active);
  if(!advisor)D.fail('Selecciona un asesor activo');
  const campaign=cat.campaigns.find(c=>c.id===advisor.campaign_id&&c.active),supervisor=cat.supervisors.find(s=>s.id===advisor.supervisor_id&&s.active);
  if(!campaign||!supervisor)D.fail('Campaña o supervisor inactivo');
  const timing=D.sla(input,campaign.sla_seconds);
  if(timing.excess_seconds<=0)D.fail('El SLA aún no ha vencido. No corresponde emitir una alerta.');
  if(!input.unanswered&&input.human_response!==true)D.fail('Confirma que la respuesta corresponde a una persona, no al bot');
  const alert={request_key:input.request_key,request_hash:hash,auditor_id:a.id,auditor_name:a.name,campaign_id:campaign.id,campaign_name:campaign.name,supervisor_id:supervisor.id,supervisor_name:supervisor.name,advisor_id:advisor.id,advisor_name:advisor.name,lead_id:D.text(input.lead_id,'ID lead',100),...timing,observation:D.text(input.observation||D.observation(timing.unanswered),'observación',2000),template_id:cat.template.id};
  delete alert.status;alert.message=D.message(alert,cat.template.body);alert.intake_metrics=metrics;
  const saved=await rows(db.rpc('quality_create_alert',{p_alert:alert,p_evidence:evidence}));
  return {alert:await get(a,saved.id),duplicate:saved.duplicate};
 }
 async function duplicate(a,input){
  author(a);const advisor=await rows(table('advisors').select('*').eq('id',id(input.advisor_id)).maybeSingle());
  if(!advisor)D.fail('Asesor no encontrado',404);
  const found=await rows(table('alerts').select('id,code,created_at,state,advisor_id,advisor_name,type').eq('campaign_id',advisor.campaign_id).eq('lead_id',D.text(input.lead_id,'ID lead',100)).eq('assigned_at',D.instant(input.assigned_at,'asignación')).maybeSingle());
  if(found)await audit(a,'duplicate-detected',found.id);
  return {duplicate:!!found,alert:found||null};
 }
 async function follow(a,alertId,input,files) {
  const original=await get(a,alertId,false);
  const data={state:input.state,comment:D.text(input.comment,'comentario',2000),action:D.text(input.action,'acción',2000,false),responsible:D.text(input.responsible,'responsable',150),regularized_at:input.regularized_at?D.instant(input.regularized_at,'regularización'):null,effective_response_at:input.effective_response_at?D.instant(input.effective_response_at,'respuesta efectiva'):null};
  D.transition(a,original.state,data.state,data.action,data.regularized_at);
  if(data.regularized_at&&(Date.parse(data.regularized_at)<Date.parse(original.created_at)||Date.parse(data.regularized_at)>Date.now()+60000))D.fail('Fecha de regularización inválida');
  if(data.effective_response_at&&(Date.parse(data.effective_response_at)<Date.parse(original.assigned_at)||Date.parse(data.effective_response_at)>Date.now()+60000))D.fail('Fecha de respuesta efectiva inválida');
  if(Number(input.version)!==original.version)D.fail('Otro usuario actualizó el caso. Recarga el detalle.',409);
  await rows(db.rpc('quality_followup',{p_id:original.id,p_version:original.version,p_actor:a.id,p_name:a.name,p_role:a.role,p_data:data,p_evidence:await images(files)}));
  return get(a,original.id);
 }
 async function evidence(a,evidenceId) {
  const meta=await rows(table('evidence').select('id,alert_id').eq('id',id(evidenceId)).maybeSingle());
  if(!meta)D.fail('Evidencia no encontrada',404);
  await get(a,meta.alert_id,false);
  await audit(a,'read-evidence',evidenceId);
  const file=await rows(table('evidence').select('*').eq('id',evidenceId).single());
  return {...file,bytes:Buffer.from(file.content.replace(/^\\x/,''),'hex')};
 }
 async function configure(a,kind,input) {
  admin(a);let data;
  if(kind==='campaigns')data={name:D.text(input.name,'campaña',150),sla_seconds:Number(input.sla_seconds),active:input.active!==false};
  else if(kind==='supervisors')data={name:D.text(input.name,'supervisor',150),active:input.active!==false};
  else if(kind==='advisors')data={identifier:D.text(input.identifier,'identificador',80),name:D.text(input.name,'asesor',150),campaign_id:id(input.campaign_id),supervisor_id:id(input.supervisor_id),active:input.active!==false};
  else if(kind==='members'){
   if(!['Calidad','Supervisor','Asesor'].includes(input.role))D.fail('Rol no válido');
   const user=await rows(db.from('usuarios').select('id,rol:roles!usuarios_rol_id_fkey(nombre)').eq('id',Number(input.user_id)).maybeSingle());
   if(!user||['Estudiante','Postulante'].includes(user.rol?.nombre))D.fail('Selecciona un usuario interno, no un postulante');
   data={user_id:user.id,role:input.role,supervisor_id:input.role==='Supervisor'?id(input.supervisor_id):null,advisor_id:input.role==='Asesor'?id(input.advisor_id):null,active:input.active!==false};
  } else if(kind==='settings')data={id:1,recurrence:Number(input.recurrence),retention_note:D.text(input.retention_note,'política de retención',2000)};
  else if(kind==='templates')data={body:D.validateTemplate(input.body),created_by:a.id};
  else D.fail('Configuración desconocida');
  if(kind==='campaigns'&&(!Number.isInteger(data.sla_seconds)||data.sla_seconds<1||data.sla_seconds>86400))D.fail('SLA entre 1 y 86 400 segundos');
  if(kind==='settings'&&(!Number.isInteger(data.recurrence)||data.recurrence<2||data.recurrence>100))D.fail('Reincidencia entre 2 y 100 alertas');
  let q=table(kind);
  if(['members','settings'].includes(kind))q=q.upsert(data);
  else if(input.id&&kind!=='templates')q=q.update(data).eq('id',id(input.id));
  else q=q.insert(data);
  const saved=await rows(q.select().single());await audit(a,'configure-'+kind,saved.id||saved.user_id);return saved;
 }
 async function configuration(a) {admin(a);const [members,users,templates]=await Promise.all([all(table('members').select('*').order('user_id')),all(db.from('usuarios').select('id,Nombres,usuario,rol:roles!usuarios_rol_id_fkey(nombre)').order('id')),rows(table('templates').select('*').order('id',{ascending:false}).limit(50))]);return {members,users:users.filter(u=>!['Estudiante','Postulante'].includes(u.rol?.nombre)),templates};}
 async function importPreview(a,file) {
  admin(a);if(!file||file.size>5*1024*1024)D.fail('Archivo requerido, máximo 5 MB');
  const wb=new ExcelJS.Workbook();
  try{
   if(/\.csv$/i.test(file.originalname)){const {Readable}=require('stream');await wb.csv.read(Readable.from(file.buffer));}
   else if(/\.xlsx$/i.test(file.originalname)){await require('./zip-limit')(file.buffer);await wb.xlsx.load(file.buffer);}
   else D.fail('Usa Excel .xlsx o CSV');
  }catch(e){if(e.isOperational)throw e;D.fail('Archivo Excel/CSV inválido');}
  const sheet=wb.worksheets[0];if(!sheet||sheet.rowCount>1001)D.fail('Máximo 1000 asesores por carga');
  const headers=['IDENTIFICADOR','NOMBRE','CAMPAÑA','SUPERVISOR'];
  if(headers.some((h,i)=>sheet.getRow(1).getCell(i+1).text.trim().toUpperCase()!==h))D.fail('Encabezados requeridos: '+headers.join(', '));
  const cat=await catalogs(a),seen=new Set(cat.advisors.map(p=>p.identifier.toLowerCase())),preview=[];
  for(let n=2;n<=sheet.rowCount;n++){
   const values=headers.map((_,i)=>sheet.getRow(n).getCell(i+1).text.trim());if(values.every(v=>!v))continue;
   const [identifier,name,campaign,supervisor]=values,errors=[],c=cat.campaigns.find(c=>c.name.toLowerCase()===campaign.toLowerCase()&&c.active),s=cat.supervisors.find(s=>s.name.toLowerCase()===supervisor.toLowerCase()&&s.active);
   if(!identifier||identifier.length>80||!name||name.length>150)errors.push('Identificador o nombre inválido');
   if(seen.has(identifier.toLowerCase()))errors.push('Identificador duplicado');seen.add(identifier.toLowerCase());
   if(!c||!s)errors.push('Campaña o supervisor inexistente/inactivo');
   preview.push({row:n,identifier,name,campaign,supervisor,campaign_id:c?.id,supervisor_id:s?.id,errors});
  }return preview;
 }
 async function importAdvisors(a,file) {const preview=await importPreview(a,file);const valid=preview.filter(p=>!p.errors.length);if(valid.length)await result(table('advisors').insert(valid.map(p=>({identifier:p.identifier,name:p.name,campaign_id:p.campaign_id,supervisor_id:p.supervisor_id}))));await audit(a,'import-advisors',String(valid.length));return {imported:valid.length,errors:preview.filter(p=>p.errors.length)};}
 async function exportAlerts(a,f) {
  const records=await list(a,f,true),wb=new ExcelJS.Workbook(),sheet=wb.addWorksheet('Incidencias detectadas');
  sheet.columns=[['Código','code'],['Fecha / hora (Lima)','created_at'],['Campaña','campaign_name'],['Supervisor','supervisor_name'],['Asesor','advisor_name'],['Lead','lead_id'],['Tipo','type'],['Auditor','auditor_name'],['Estado','state'],['SLA (seg)','sla_seconds'],['Transcurrido (seg)','elapsed_seconds'],['Exceso (seg)','excess_seconds'],['Asignación (Lima)','assigned_at'],['Respuesta (Lima)','responded_at'],['Detección (Lima)','detected_at'],['Regularización (Lima)','regularized_at'],['Cierre (Lima)','closed_at'],['Observación','observation']].map(([header,key])=>({header,key,width:24}));
  for(const r of records)sheet.addRow(Object.fromEntries(Object.entries(r).map(([k,v])=>[k,k.endsWith('_at')&&v?D.lima(v):v])));
  sheet.views=[{state:'frozen',ySplit:1}];sheet.autoFilter='A1:R1';sheet.getRow(1).font={bold:true};await audit(a,'export-alerts',String(records.length));return wb.xlsx.writeBuffer();
 }
 return {actor,audit,catalogs,get,list,create,duplicate,follow,evidence,configure,configuration,importPreview,importAdvisors,exportAlerts,
  dashboard:async(a,f)=>D.dashboard(await list(a,f,true),(await catalogs(a)).settings.recurrence)};
}
module.exports={createService,images};
