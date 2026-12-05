const AppError = require('../utils/AppError');
const crypto = require('crypto');
const STATES = ['Pendiente', 'En gestión', 'Regularizado', 'Cerrado'];
const TYPES = ['Incumplimiento de SLA','Abandono de lead','Gestión comercial incorrecta','Error de tipificación','Error crítico de calidad','Incumplimiento de procedimiento','Otros'];
const TEMPLATE = `🚨 *ALERTA DE CALIDAD | INCUMPLIMIENTO SLA*

*Campaña:* {{campaña}}
*Supervisor:* {{supervisor}}
*Asesor:* {{asesor}}
*ID Lead:* {{lead_id}}

*Hora de asignación:* {{hora_asignacion}}
*{{etiqueta_hora_final}}:* {{hora_final}}
*SLA establecido:* {{sla}}
*{{etiqueta_tiempo}}:* {{tiempo_transcurrido}}
*Exceso de SLA:* {{exceso_sla}}

*Observación:* {{observacion}}

⚠️ {{solicitud}}

*Centro de Calidad | Techcenter+*`;
const fail = (message, status=400) => { throw new AppError(message,status); };
function text(value, name, max=500, required=true) {
  const s=String(value??'').trim();
  if((required&&!s)||s.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s))fail('Campo inválido: '+name);
  return s;
}
function instant(value, name) {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?([zZ]|[+-]\d{2}:\d{2})$/.test(value))fail('Indica fecha, hora y zona horaria: '+name);
  const [year,month,day]=value.slice(0,10).split('-').map(Number),calendar=new Date(Date.UTC(year,month-1,day));
  const clock=value.slice(11,19).match(/^(\d{2}):(\d{2})(?::(\d{2}))?/);if(!clock||+clock[1]>23||+clock[2]>59||+(clock[3]||0)>59)fail('Hora inválida: '+name);
  if(calendar.getUTCFullYear()!==year||calendar.getUTCMonth()!==month-1||calendar.getUTCDate()!==day)fail('Fecha inválida: '+name);
  const d=new Date(value);if(!Number.isFinite(d.getTime()))fail('Fecha inválida: '+name);return d.toISOString();
}
function sla(input, limit=60) {
  if(input.unanswered===true&&input.responded_at)fail('Existe una primera respuesta: revisa el estado y el horario antes de registrar');
  if(!Number.isInteger(limit)||limit<1||limit>86400)fail('SLA inválido');
  const assigned=instant(input.assigned_at,'asignación'), detected=instant(input.detected_at,'detección');
  const unanswered=input.unanswered===true;
  const responded=unanswered?null:instant(input.responded_at,'primera respuesta humana');
  const end=responded||detected, elapsedMs=Date.parse(end)-Date.parse(assigned),elapsed=elapsedMs/1000;
  if(elapsed<0||Date.parse(detected)<Date.parse(assigned)||(!unanswered&&Date.parse(detected)<Date.parse(responded)))fail('Los horarios no pueden ser anteriores a la asignación o posteriores a la detección');
  if(Date.parse(detected)>Date.now()+60000)fail('La detección no puede estar en el futuro');
  return {assigned_at:assigned,detected_at:detected,responded_at:responded,unanswered,sla_seconds:limit,elapsed_seconds:elapsed,excess_seconds:Math.max(0,elapsedMs-limit*1000)/1000,status:elapsed>limit?'SLA incumplido':unanswered?'SLA aún no vencido':'SLA cumplido'};
}
function duration(seconds) { const n=Math.ceil(Number(seconds)||0);return [Math.floor(n/3600),Math.floor(n%3600/60),n%60].map(x=>String(x).padStart(2,'0')).slice(n>=3600?0:1).join(':'); }
function lima(value, date=true) { return new Intl.DateTimeFormat('es-PE',{timeZone:'America/Lima',...(date?{year:'numeric',month:'2-digit',day:'2-digit'}:{}),hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(value)); }
function observation(unanswered) { return unanswered?'Se evidencia un lead sin primera respuesta dentro del SLA establecido':'Se evidencia que el asesor realizó la primera atención fuera del SLA establecido'; }
function variables(a) {
  return {'campaña':a.campaign_name,supervisor:a.supervisor_name,asesor:a.advisor_name,lead_id:a.lead_id,hora_asignacion:lima(a.assigned_at),etiqueta_hora_final:a.unanswered?'Hora de detección':'Hora de primera respuesta',hora_final:lima(a.responded_at||a.detected_at),sla:duration(a.sla_seconds),etiqueta_tiempo:a.unanswered?'Tiempo sin respuesta':'Tiempo de respuesta',tiempo_transcurrido:duration(a.elapsed_seconds),exceso_sla:duration(a.excess_seconds),observacion:a.observation,solicitud:a.unanswered?'Se solicita la gestión inmediata del caso y su regularización.':'Se solicita revisar el incumplimiento y registrar la acción correctiva.'};
}
const ALLOWED=['campaña','supervisor','asesor','lead_id','hora_asignacion','etiqueta_hora_final','hora_final','sla','etiqueta_tiempo','tiempo_transcurrido','exceso_sla','observacion','solicitud'];
function validateTemplate(value) {
  const s=text(value,'plantilla',5000);
  const matches=[...s.matchAll(/{{([^{}]+)}}/g)];
  if(matches.some(m=>!ALLOWED.includes(m[1]))||/[{}]/.test(s.replace(/{{[^{}]+}}/g,'')))fail('La plantilla contiene variables no compatibles');
  for(const k of ['campaña','asesor','lead_id','sla','exceso_sla','observacion'])if(!s.includes('{{'+k+'}}'))fail('Falta variable obligatoria: '+k);
  return s;
}
function message(a,template=TEMPLATE) { return validateTemplate(template).replace(/{{([^{}]+)}}/g,(_,k)=>text(variables(a)[k],k,2000)); }
function canSee(actor,a) { return ['Administrador','Calidad'].includes(actor.role)||(actor.role==='Supervisor'&&actor.supervisor_id===a.supervisor_id)||(actor.role==='Asesor'&&actor.advisor_id===a.advisor_id); }
function transition(actor,current,next,action,regularized) {
  if(!STATES.includes(next))fail('Estado inválido');
  if(actor.role==='Asesor')fail('No autorizado para gestionar',403);
  if(current===next)return;
  const valid={Pendiente:['En gestión','Regularizado'],'En gestión':['Regularizado'],Regularizado:['Cerrado'],Cerrado:[]};
  if(!valid[current]?.includes(next))fail('Transición de estado no permitida',409);
  if(next==='Cerrado'&&!['Administrador','Calidad'].includes(actor.role))fail('Solo Calidad puede validar el cierre',403);
  if(next==='Regularizado'&&(!action||!regularized))fail('Registra acción correctiva y fecha de regularización');
}
function fingerprint(data) {
  const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
  return crypto.createHash('sha256').update(JSON.stringify(canonical(data))).digest('hex');
}
function dashboard(rows, recurrence=2) {
  const groups=(key,metric,label)=>Object.entries(rows.reduce((o,a)=>{const k=key(a);(o[k]??=[]).push(a);return o;},Object.create(null))).map(([k,items])=>({key:k,label:label?label(items[0]):k,value:metric?metric(items):items.length})).sort((a,b)=>b.value-a.value);
  const avg=arr=>arr.length?arr.reduce((s,v)=>s+v,0)/arr.length:0;
  const regularization=a=>(Date.parse(a.regularized_at)-Date.parse(a.created_at))/1000;
  const valid=rows.filter(a=>a.regularized_at&&regularization(a)>=0);
  const advisors=groups(a=>a.advisor_id), count=s=>rows.filter(a=>a.state===s).length;
  const day=a=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(a.created_at));
  const week=a=>{const d=new Date(day(a)+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10);};
  const chronological=items=>items.sort((a,b)=>a.label.localeCompare(b.label));
  return {total:rows.length,pending:count('Pendiente'),managing:count('En gestión'),regularized:count('Regularizado'),closed:count('Cerrado'),closure_rate:rows.length?count('Cerrado')/rows.length*100:0,average_excess:avg(rows.map(a=>Number(a.excess_seconds))),average_regularization:avg(valid.map(regularization)),regularization_sample:valid.length,repeat_advisors:advisors.filter(x=>x.value>=recurrence).length,unanswered:rows.filter(a=>a.unanswered).length,charts:{
   daily:chronological(groups(day)),weekly:chronological(groups(week)),monthly:chronological(groups(a=>day(a).slice(0,7))),
   advisors:groups(a=>a.advisor_id,null,a=>a.advisor_name),supervisors:groups(a=>a.supervisor_id,null,a=>a.supervisor_name),
   campaigns:groups(a=>a.campaign_id,null,a=>a.campaign_name),states:groups(a=>a.state),
   recurrence:groups(a=>a.advisor_id,null,a=>a.advisor_name).filter(x=>x.value>=recurrence),
   hours:chronological(groups(a=>lima(a.created_at,false).slice(0,2)+':00')),
   regularization:groups(a=>a.supervisor_id,items=>{const sample=items.filter(a=>a.regularized_at&&regularization(a)>=0);return sample.length?avg(sample.map(regularization)):null;},a=>a.supervisor_name).filter(x=>x.value!==null)
  },statistical_note:'Incidencias detectadas. No representan el universo de leads ni una tasa global de cumplimiento SLA.'};
}
module.exports={STATES,TYPES,TEMPLATE,ALLOWED,fail,text,instant,sla,duration,lima,observation,validateTemplate,message,canSee,transition,fingerprint,dashboard};
