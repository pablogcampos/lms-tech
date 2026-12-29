const crypto=require('node:crypto');
const sanitize=require('sanitize-html');
const AppError=require('../utils/AppError');
const ZONE='America/Lima';
function fail(message,status=400){throw new AppError(message,status);}
function text(value,label,max=500,required=true){
  const cleaned=sanitize(String(value??''),{allowedTags:[],allowedAttributes:{}}).trim().replace(/\s+/g,' ');
  if((required&&!cleaned)||cleaned.length>max||/[\u0000-\u001f\u007f]/.test(cleaned))fail(`Revisa el campo ${label}.`);
  return cleaned;
}
function email(value,domain){const v=text(value,'correo corporativo',180).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))fail('Ingresa un correo corporativo válido.');if(domain&&!v.endsWith('@'+domain.toLowerCase()))fail(`Usa tu correo @${domain}.`);return v;}
function date(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))fail('Selecciona una fecha válida.');const parsed=new Date(value+'T12:00:00Z');if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==value)fail('Selecciona una fecha válida.');return value;}
function clock(value){if(typeof value!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))fail('Selecciona una hora válida.');const minute=Number(value.slice(3));if(minute%5)fail('Selecciona una hora en intervalos de cinco minutos.');return value;}
function instant(day,time){return new Date(`${date(day)}T${clock(time)}:00-05:00`);}
function localDay(value){return new Intl.DateTimeFormat('en-CA',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(value);}
function localClock(value){return new Intl.DateTimeFormat('en-GB',{timeZone:ZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(value);}
function addDays(day,n){const d=new Date(date(day)+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function weekday(day){const n=new Date(date(day)+'T12:00:00Z').getUTCDay();return n===0?7:n;}
function minClock(time){return Number(time.slice(0,2))*60+Number(time.slice(3,5));}
function slotData(room,day,start,end,now=new Date(),admin=false){
  if(!room?.active)fail('Este ambiente no está disponible.');
  const startDate=instant(day,start),endDate=instant(day,end);
  const duration=(endDate-startDate)/60000,interval=Number(room.slot_minutes);
  if(duration<=0||duration<Number(room.min_minutes)||duration>Number(room.max_minutes)||duration%interval||minClock(start)%interval||minClock(end)%interval)fail('Selecciona un horario y duración permitidos.');
  if(startDate.getTime()<now.getTime()+Number(room.min_notice_minutes)*60000)fail('Selecciona un horario con mayor anticipación.');
  if(startDate.getTime()>now.getTime()+Number(room.max_notice_days)*86400000)fail('La fecha supera la anticipación permitida.');
  const allowed=(room.weekdays||[]).includes(weekday(day))&&minClock(start)>=minClock(room.open_time)&&minClock(end)<=minClock(room.close_time);
  if(!allowed&&!room.allow_outside_hours_request&&!admin)fail('El horario está fuera de la atención configurada.');
  return {starts_at:startDate.toISOString(),ends_at:endDate.toISOString(),exception:!allowed};
}
function bookingInput(input,room,now=new Date(),admin=false){
  if(!input||typeof input!=='object'||Array.isArray(input))fail('Completa los datos de la reserva.');
  const slot=slotData(room,input.date,input.start,input.end,now,admin);
  if(input.commitment!==true)fail('Acepta el compromiso de uso del ambiente.');
  const participants=Number(input.participants);
  if(!Number.isInteger(participants)||participants<1||participants>1000)fail('Indica una cantidad válida de participantes.');
  if(room.capacity&&participants>Number(room.capacity))fail(`El aforo máximo de ${room.name} es ${room.capacity} personas.`);
  const area=text(input.area,'área',100);
  if(!admin&&room.areas?.length&&!room.areas.includes(area))fail('Selecciona un área de la lista.');
  return {...slot,space_id:room.id,requester_name:text(input.name,'nombres y apellidos',120),area,email:email(input.email,room.email_domain),participants,purpose:text(input.purpose,'motivo',500),commitment:true,status:slot.exception||room.approval_required?'Pendiente':'Confirmada',exception_reason:slot.exception?'Horario fuera de la atención habitual':room.approval_required?'Requiere autorización según la configuración':null};
}
function configuration(input,current){
  if(!input||typeof input!=='object'||Array.isArray(input))fail('Configuración inválida.');
  const int=(v,label,min,max)=>{const n=Number(v);if(!Number.isInteger(n)||n<min||n>max)fail(`Revisa ${label}.`);return n;};
  const weekdays=Array.isArray(input.weekdays)?[...new Set(input.weekdays.map(Number))].sort((a,b)=>a-b):[];
  if(!weekdays.length||weekdays.some(n=>!Number.isInteger(n)||n<1||n>7))fail('Selecciona los días habilitados.');
  const open=clock(input.open_time),close=clock(input.close_time);
  if(minClock(open)>=minClock(close))fail('La hora de cierre debe ser posterior a la apertura.');
  const slot=int(input.slot_minutes,'intervalo',15,60);if(![15,30,60].includes(slot))fail('El intervalo debe ser de 15, 30 o 60 minutos.');
  const min=int(input.min_minutes,'duración mínima',15,480),max=int(input.max_minutes,'duración máxima',15,720);
  if(min>max||min%slot||max%slot)fail('Las duraciones deben respetar el intervalo configurado.');
  const domain=text(input.email_domain,'dominio corporativo',100,false).toLowerCase();
  if(domain&&!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain))fail('El dominio corporativo es inválido.');
  const list=(value,label)=>{if(!Array.isArray(value)||value.length>30)fail(`Revisa ${label}.`);return [...new Set(value.map(item=>text(item,label,100)))];};
  return {name:text(input.name,'nombre del ambiente',100),capacity:input.capacity===''||input.capacity==null?null:int(input.capacity,'capacidad',1,1000),equipment:list(input.equipment||[],'equipamiento'),areas:list(input.areas||[],'áreas'),active:input.active===true,open_time:open,close_time:close,weekdays,slot_minutes:slot,min_minutes:min,max_minutes:max,min_notice_minutes:int(input.min_notice_minutes,'anticipación mínima',0,10080),max_notice_days:int(input.max_notice_days,'anticipación máxima',1,365),approval_required:input.approval_required===true,allow_outside_hours_request:input.allow_outside_hours_request===true,email_domain:domain||null,priority_note:text(input.priority_note,'prioridad',300,false),use_rules:text(input.use_rules,'normas de uso',2000,false),updated_at:new Date().toISOString()};
}
function publicRoom(room){return {id:room.id,name:room.name,capacity:room.capacity,equipment:room.equipment||[],areas:room.areas||[],photo_url:room.photo_type?`/api/rooms/public/rooms/${encodeURIComponent(room.id)}/photo?v=${encodeURIComponent(new Date(room.updated_at).getTime())}`:`/rooms/${room.id}.webp`,active:room.active,approval_required:room.approval_required,open_time:room.open_time,close_time:room.close_time,weekdays:room.weekdays,slot_minutes:room.slot_minutes,min_minutes:room.min_minutes,max_minutes:room.max_minutes,min_notice_minutes:room.min_notice_minutes,max_notice_days:room.max_notice_days,allow_outside_hours_request:room.allow_outside_hours_request,priority_note:room.priority_note,use_rules:room.use_rules};}
function code(){return 'RA-'+crypto.randomBytes(5).toString('hex').toUpperCase();}
function token(){return crypto.randomBytes(32).toString('base64url');}
function hash(value){return crypto.createHash('sha256').update(value).digest('hex');}
function rateKey(value,secret){return crypto.createHmac('sha256',secret).update(value).digest('hex');}
module.exports={ZONE,fail,text,email,date,clock,instant,localDay,localClock,addDays,weekday,minClock,slotData,bookingInput,configuration,publicRoom,code,token,hash,rateKey};
