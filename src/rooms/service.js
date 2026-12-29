const crypto=require('node:crypto');
const ExcelJS=require('exceljs');
const D=require('./domain');
const database=require('./database');
const AppError=require('../utils/AppError');
const INCIDENT_TYPES=['Falta de limpieza','Mobiliario desordenado','Daño de equipos','Incumplimiento del horario','Ambiente no liberado','Otros'];
const INCIDENT_STATES=['Pendiente','En atención','Resuelta'];
function safe(error){if(error instanceof AppError)return error;if(error.code==='23505'&&String(error.constraint||'').includes('room_occupancy'))return new AppError('Ese horario acaba de ser reservado. Elige otro horario.',409);if(error.code==='23505')return new AppError('Ya existe un registro con esos datos.',409);return error;}
function createService(store=database){
  const rows=async(sql,args=[],client=store)=>(await client.query(sql,args)).rows;
  const one=async(sql,args=[],client=store)=>(await rows(sql,args,client))[0]||null;
  const audit=async(client,type,id,actor,action,before,after)=>client.query('insert into room_history(entity_type,entity_id,actor_id,action,before_data,after_data) values($1,$2,$3,$4,$5,$6)',[type,String(id),actor||null,action,before?JSON.stringify(before):null,after?JSON.stringify(after):null]);
  const room=async(id,client=store)=>{const item=await one('select * from room_spaces where id=$1',[id],client);if(!item)D.fail('Ambiente no encontrado.',404);return item;};
  const current=async()=>rows('select id,name,capacity,active,open_time,close_time,weekdays,slot_minutes,min_minutes,max_minutes,min_notice_minutes,max_notice_days,approval_required,allow_outside_hours_request,email_domain,priority_note,use_rules,equipment,areas,photo_type,updated_at from room_spaces order by id');
  async function photo(id){const item=await room(id);if(!item.photo_bytes)D.fail('Fotografía no encontrada.',404);return {type:item.photo_type,bytes:item.photo_bytes};}
  async function setPhoto(id,bytes,actor){return store.transaction(async client=>{const before=await room(id,client);const record=await one("update room_spaces set photo_type='image/webp',photo_bytes=$2,updated_at=now() where id=$1 returning id,name,updated_at",[id,bytes],client);await audit(client,'space',id,actor,'fotografia_actualizada',{photo_type:before.photo_type},{photo_type:'image/webp'});return record;});}
  async function finishPast(){return store.transaction(async client=>{const ended=await rows("update room_bookings set status='Finalizada',completed_at=now(),updated_at=now() where status='Confirmada' and ends_at<=now() returning *",[],client);for(const booking of ended)await audit(client,'booking',booking.id,null,'finalizada_automatica',{status:'Confirmada'},{status:'Finalizada'});return ended.length;});}
  async function availability(id,from,days=7,now=new Date()){
    const space=await room(id);if(!space.active)D.fail('Este ambiente no está disponible.',404);
    const first=D.date(from),span=Number(days);if(!Number.isInteger(span)||span<1||span>31)D.fail('El rango de consulta no es válido.');
    const today=D.localDay(now);if(first<D.addDays(today,-1)||first>D.addDays(today,365))D.fail('La fecha está fuera del rango disponible.');
    const last=D.addDays(first,span),occupied=await rows('select slot_at,block_id is not null as blocked from room_occupancy where space_id=$1 and slot_at >=$2 and slot_at <$3',[id,D.instant(first,'00:00').toISOString(),D.instant(last,'00:00').toISOString()]);
    const used=new Map(occupied.map(x=>[new Date(x.slot_at).getTime(),x.blocked?'Bloqueado':'Ocupado']));
    const result=[];
    for(let n=0;n<span;n++){
      const day=D.addDays(first,n),weekday=D.weekday(day),enabled=space.weekdays.includes(weekday),slots=[];
      for(let minute=D.minClock(space.open_time);minute<D.minClock(space.close_time);minute+=Number(space.slot_minutes)){
        const end=Math.min(minute+Number(space.slot_minutes),D.minClock(space.close_time));
        const label=m=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
        const at=D.instant(day,label(minute)).getTime();
        let status=!enabled||at<now.getTime()+Number(space.min_notice_minutes)*60000||at>now.getTime()+Number(space.max_notice_days)*86400000?'No disponible':'Disponible';
        for(let t=at;t<at+(end-minute)*60000;t+=300000)if(used.has(t)){status=used.get(t);break;}
        slots.push({start:label(minute),end:label(end),status});
      }
      result.push({date:day,slots});
    }
    return {room:D.publicRoom(space),days:result};
  }
  async function catalog(now=new Date()){
    const rooms=await current();const today=D.localDay(now);const active=[];
    for(const space of rooms.filter(x=>x.active)){
      const view=await availability(space.id,today,14,now);
      const next=view.days.flatMap(day=>day.slots.filter(slot=>slot.status==='Disponible').map(slot=>({date:day.date,start:slot.start}))).find(Boolean)||null;
      const at=D.localClock(now),withinHours=space.weekdays.includes(D.weekday(today))&&D.minClock(at)>=D.minClock(space.open_time)&&D.minClock(at)<D.minClock(space.close_time);
      const occupied=withinHours?await one("select 1 from room_occupancy where space_id=$1 and slot_at<=$2 and slot_at>$2::timestamptz-interval '5 minutes' limit 1",[space.id,now.toISOString()]):null;
      active.push({...D.publicRoom(space),available_now:withinHours&&!occupied,next_available:next});
    }
    return active;
  }
  async function create(input,ip,{actor=null,admin=false,now=new Date()}={}){
    const space=await room(D.text(input?.room,'ambiente',40));
    const data=D.bookingInput(input,space,now,admin),token=D.token(),code=D.code();
    const key=D.rateKey(data.email,process.env.JWT_SECRET||'local-room-preview');
    try{return await store.transaction(async client=>{
      if(!admin){
        const count=await one("select count(*)::integer as total from room_rate_events where key_hash=$1 and created_at>now()-interval '1 hour'",[key],client);
        if(Number(count.total)>=5)D.fail('Has realizado varias solicitudes. Intenta dentro de una hora.',429);
      }
      const busy=await one('select 1 from room_occupancy where space_id=$1 and slot_at >=$2 and slot_at <$3 limit 1',[space.id,data.starts_at,data.ends_at],client);
      if(busy)D.fail('El horario ya está ocupado o bloqueado. Selecciona otro.',409);
      const duplicate=await one("select 1 from room_bookings where lower(email)=$1 and space_id=$2 and starts_at<$4 and ends_at>$3 and status in ('Pendiente','Confirmada') limit 1",[data.email,space.id,data.starts_at,data.ends_at],client);
      if(duplicate)D.fail('Ya tienes una solicitud para ese ambiente y horario.',409);
      const booking=await one('insert into room_bookings(code,space_id,starts_at,ends_at,requester_name,area,email,purpose,participants,commitment,status,auto_confirmed,exception_reason,cancel_token_hash,recurrence_id) values($1,$2,$3,$4,$5,$6,$7,$8,$9,true,$10,$11,$12,$13,$14) returning *',[code,space.id,data.starts_at,data.ends_at,data.requester_name,data.area,data.email,data.purpose,data.participants,data.status,!admin&&data.status==='Confirmada',data.exception_reason,D.hash(token),null],client);
      if(!admin)await client.query('insert into room_rate_events(key_hash) values($1)',[key]);
      await audit(client,'booking',booking.id,actor,'creada',null,{code:booking.code,status:booking.status,starts_at:booking.starts_at,ends_at:booking.ends_at});
      return {booking:publicBooking(booking,space),token};
    });}catch(error){throw safe(error);}
  }
  function publicBooking(booking,space){return {code:booking.code,room:space.name,date:D.localDay(booking.starts_at),start:D.localClock(booking.starts_at),end:D.localClock(booking.ends_at),duration_minutes:(new Date(booking.ends_at)-new Date(booking.starts_at))/60000,participants:booking.participants,status:booking.status};}
  async function byToken(token){if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))D.fail('Enlace de reserva inválido.',404);const booking=await one('select * from room_bookings where cancel_token_hash=$1',[D.hash(token)]);if(!booking)D.fail('Enlace de reserva inválido o vencido.',404);return booking;}
  async function cancellationDetails(token){const booking=await byToken(token);return {booking:publicBooking(booking,await room(booking.space_id)),can_cancel:['Pendiente','Confirmada'].includes(booking.status)};}
  async function cancel(token){try{return await store.transaction(async client=>{if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))D.fail('Enlace de cancelación inválido.',404);const booking=await one('select * from room_bookings where cancel_token_hash=$1 for update',[D.hash(token)],client);if(!booking)D.fail('Enlace de cancelación inválido o utilizado.',404);if(!['Pendiente','Confirmada'].includes(booking.status))D.fail('Esta reserva ya no se puede cancelar.',409);const updated=await one("update room_bookings set status='Cancelada',cancelled_at=now(),cancel_token_hash=null,updated_at=now() where id=$1 returning *",[booking.id],client);await audit(client,'booking',booking.id,null,'cancelada_por_solicitante',{status:booking.status},{status:'Cancelada'});return {booking:publicBooking(updated,await room(booking.space_id,client)),recipient:booking.email};});}catch(error){throw safe(error);}}
  async function calendar(filter){const from=D.date(filter.from),to=D.date(filter.to);if(to<from||to>D.addDays(from,62))D.fail('Consulta como máximo 63 días.');const roomId=filter.room?D.text(filter.room,'ambiente',40):null,status=filter.status?D.text(filter.status,'estado',30):null,area=filter.area?D.text(filter.area,'área',100).toLowerCase():null;
    const start=D.instant(from,'00:00').toISOString(),end=D.instant(D.addDays(to,1),'00:00').toISOString();
    const bookings=await rows('select b.id,b.code,b.space_id,b.starts_at,b.ends_at,b.requester_name,b.area,b.email,b.participants,b.purpose,b.status,b.auto_confirmed,b.created_at,b.exception_reason,b.recurrence_id from room_bookings b where b.starts_at<$2 and b.ends_at>$1 and ($3::text is null or b.space_id=$3) and ($4::text is null or b.status=$4) and ($5::text is null or lower(b.area) like $5) order by b.starts_at',[start,end,roomId,status,area?`%${area}%`:null]);
    const blocks=status||area?[]:await rows('select id,space_id,starts_at,ends_at,reason,recurrence_id from room_blocks where active=true and starts_at<$2 and ends_at>$1 and ($3::text is null or space_id=$3) order by starts_at',[start,end,roomId]);
    const incidents=area?[]:await rows('select id,space_id,booking_id,type,description,assignee,status,occurred_at,created_at,evidence_bytes is not null as has_evidence from room_incidents where occurred_at >=$1 and occurred_at<$2 and ($3::text is null or space_id=$3) order by occurred_at',[start,end,roomId]);
    return {rooms:await current(),bookings,blocks,incidents};
  }
  async function detail(id){const booking=await one('select * from room_bookings where id=$1',[id]);if(!booking)D.fail('Reserva no encontrada.',404);return {booking:{...booking,cancel_token_hash:undefined},history:await rows("select action,actor_id,before_data,after_data,created_at from room_history where entity_type='booking' and entity_id=$1 order by created_at desc",[id]),incidents:await rows('select id,type,description,occurred_at,assignee,status,created_at from room_incidents where booking_id=$1 order by occurred_at desc',[id])};}
  async function updateBooking(id,input,actor){try{return await store.transaction(async client=>{const previous=await one('select * from room_bookings where id=$1 for update',[id],client);if(!previous)D.fail('Reserva no encontrada.',404);let updated=previous;
    if(input.action==='reschedule'){
      if(!['Pendiente','Confirmada'].includes(previous.status))D.fail('Esta reserva ya no puede reprogramarse.',409);
      const space=await room(previous.space_id,client),range=D.slotData(space,input.date,input.start,input.end,new Date(),true);
      updated=await one('update room_bookings set starts_at=$2,ends_at=$3,status=$4,exception_reason=$5,updated_at=now() where id=$1 returning *',[id,range.starts_at,range.ends_at,range.exception?'Pendiente':previous.status,range.exception?'Horario fuera de la atención habitual':previous.exception_reason],client);
    }else if(input.action==='approve'&&previous.status==='Pendiente')updated=await one("update room_bookings set status='Confirmada',exception_reason=null,updated_at=now() where id=$1 returning *",[id],client);
    else if(input.action==='reject'&&previous.status==='Pendiente')updated=await one("update room_bookings set status='Rechazada',cancel_token_hash=null,updated_at=now() where id=$1 returning *",[id],client);
    else if(input.action==='cancel'&&['Pendiente','Confirmada'].includes(previous.status))updated=await one("update room_bookings set status='Cancelada',cancel_token_hash=null,cancelled_at=now(),updated_at=now() where id=$1 returning *",[id],client);
    else if(input.action==='note')updated=await one('update room_bookings set admin_note=$2,updated_at=now() where id=$1 returning *',[id,D.text(input.note,'observación',1000,false)],client);
    else D.fail('La acción no está permitida para el estado actual.',409);
    await audit(client,'booking',id,actor,input.action,{status:previous.status,starts_at:previous.starts_at,ends_at:previous.ends_at,admin_note:previous.admin_note},{status:updated.status,starts_at:updated.starts_at,ends_at:updated.ends_at,admin_note:updated.admin_note});return {...updated,cancel_token_hash:undefined};
  });}catch(error){throw safe(error);}}
  function blockRange(input){const day=D.date(input.date),start=D.instant(day,input.start),end=D.instant(day,input.end);if(end<=start||end-start>86400000||start<=new Date())D.fail('Selecciona un bloqueo futuro de hasta 24 horas.');return {starts_at:start.toISOString(),ends_at:end.toISOString()};}
  async function block(input,actor,recurrenceId=null){const space=await room(D.text(input.room,'ambiente',40));const range=blockRange(input),reason=D.text(input.reason,'motivo del bloqueo',300);try{return await store.transaction(async client=>{const record=await one('insert into room_blocks(space_id,starts_at,ends_at,reason,recurrence_id) values($1,$2,$3,$4,$5) returning *',[space.id,range.starts_at,range.ends_at,reason,recurrenceId],client);await audit(client,'block',record.id,actor,'creado',null,{space_id:space.id,starts_at:record.starts_at,ends_at:record.ends_at,reason});return record;});}catch(error){throw safe(error);}}
  async function unblock(id,actor){return store.transaction(async client=>{const before=await one('select * from room_blocks where id=$1 for update',[id],client);if(!before||!before.active)D.fail('Bloqueo no encontrado.',404);const record=await one('update room_blocks set active=false where id=$1 returning *',[id],client);await audit(client,'block',id,actor,'retirado',{active:true},{active:false});return record;});}
  async function series(input,actor){const count=Number(input.count);if(!Number.isInteger(count)||count<2||count>26||!['booking','block'].includes(input.kind))D.fail('La serie debe tener entre 2 y 26 fechas semanales.');const recurrenceId=crypto.randomUUID(),records=[];
    try{return await store.transaction(async client=>{
      for(let n=0;n<count;n++){
        const part={...input.data,date:D.addDays(input.data.date,n*7)};
        if(input.kind==='block'){
          const space=await room(D.text(part.room,'ambiente',40),client),range=blockRange(part),reason=D.text(part.reason,'motivo',300);
          const record=await one('insert into room_blocks(space_id,starts_at,ends_at,reason,recurrence_id) values($1,$2,$3,$4,$5) returning *',[space.id,range.starts_at,range.ends_at,reason,recurrenceId],client);records.push(record);await audit(client,'block',record.id,actor,'creado_en_serie',null,{recurrence_id:recurrenceId});
        }else{
          const space=await room(D.text(part.room,'ambiente',40),client),data=D.bookingInput(part,space,new Date(),true),token=D.token();
          const record=await one('insert into room_bookings(code,space_id,starts_at,ends_at,requester_name,area,email,purpose,participants,commitment,status,exception_reason,cancel_token_hash,recurrence_id) values($1,$2,$3,$4,$5,$6,$7,$8,$9,true,$10,$11,$12,$13) returning *',[D.code(),space.id,data.starts_at,data.ends_at,data.requester_name,data.area,data.email,data.purpose,data.participants,data.status,data.exception_reason,D.hash(token),recurrenceId],client);records.push(publicBooking(record,space));await audit(client,'booking',record.id,actor,'creada_en_serie',null,{recurrence_id:recurrenceId,code:record.code});
        }
      }
      return {recurrence_id:recurrenceId,records};
    });}catch(error){throw safe(error);}
  }
  async function configure(id,input,actor){return store.transaction(async client=>{const before=await room(id,client),data=D.configuration(input,before);const cols=Object.keys(data);const record=await one(`update room_spaces set ${cols.map((key,i)=>`${key}=$${i+2}`).join(',')} where id=$1 returning *`,[id,...Object.values(data)],client);await audit(client,'space',id,actor,'configurada',before,record);return record;});}
  async function addIncident(input,file,actor){const space=await room(D.text(input.room,'ambiente',40)),type=D.text(input.type,'tipo de incidencia',80);if(!INCIDENT_TYPES.includes(type))D.fail('Selecciona un tipo de incidencia válido.');const description=D.text(input.description,'descripción',2000),occurred=new Date(input.occurred_at);if(!Number.isFinite(occurred.getTime())||occurred>new Date())D.fail('Indica una fecha de incidencia válida.');const bookingId=input.booking_id||null;
    if(bookingId){const booking=await one('select id,space_id from room_bookings where id=$1',[bookingId]);if(!booking||booking.space_id!==space.id)D.fail('La reserva no corresponde al ambiente.',400);}
    if(file&&(!['image/png','image/jpeg','image/webp'].includes(file.mimetype)||file.size>5242880))D.fail('Adjunta una imagen PNG, JPG o WebP de hasta 5 MB.');
    const evidence=file?.buffer||null;if(evidence){const valid=(file.mimetype==='image/png'&&evidence.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))||(file.mimetype==='image/jpeg'&&evidence[0]===0xff&&evidence[1]===0xd8)||(file.mimetype==='image/webp'&&evidence.toString('ascii',0,4)==='RIFF'&&evidence.toString('ascii',8,12)==='WEBP');if(!valid)D.fail('La evidencia no es una imagen válida.');}
    return store.transaction(async client=>{const record=await one('insert into room_incidents(space_id,booking_id,type,description,occurred_at,assignee,evidence_name,evidence_type,evidence_bytes) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id,space_id,booking_id,type,description,occurred_at,assignee,status,created_at',[space.id,bookingId,type,description,occurred.toISOString(),D.text(input.assignee,'responsable',120,false)||null,file?D.text(require('node:path').basename(file.originalname),'nombre de archivo',160):null,file?.mimetype||null,evidence],client);await audit(client,'incident',record.id,actor,'creada',null,record);return record;});
  }
  async function updateIncident(id,input,actor){const status=D.text(input.status,'estado de incidencia',30);if(!INCIDENT_STATES.includes(status))D.fail('Estado de incidencia inválido.');return store.transaction(async client=>{const before=await one('select id,status,assignee from room_incidents where id=$1 for update',[id],client);if(!before)D.fail('Incidencia no encontrada.',404);const record=await one('update room_incidents set status=$2,assignee=$3,updated_at=now() where id=$1 returning id,space_id,booking_id,type,description,occurred_at,assignee,status,created_at',[id,status,D.text(input.assignee,'responsable',120,false)||null],client);await audit(client,'incident',id,actor,'actualizada',before,record);return record;});}
  async function evidence(id){const record=await one('select evidence_name,evidence_type,evidence_bytes from room_incidents where id=$1',[id]);if(!record?.evidence_bytes)D.fail('Evidencia no encontrada.',404);return record;}
  async function dashboard(filter={}){const from=filter.from?D.date(filter.from):D.localDay(new Date()),to=filter.to?D.date(filter.to):from;const data=await calendar({from,to,room:filter.room,status:filter.status,area:filter.area}),all=data.bookings,total=all.length;return {day_bookings:all.filter(x=>D.localDay(x.starts_at)===D.localDay(new Date())).length,confirmed:all.filter(x=>['Confirmada','Finalizada'].includes(x.status)).length,pending:all.filter(x=>x.status==='Pendiente').length,hours_by_room:Object.fromEntries(data.rooms.map(r=>[r.id,Number((all.filter(x=>x.space_id===r.id&&['Confirmada','Finalizada'].includes(x.status)).reduce((sum,x)=>sum+(new Date(x.ends_at)-new Date(x.starts_at))/3600000,0)).toFixed(1))])),incidents:data.incidents.length,cancellation_percent:total?Math.round(all.filter(x=>x.status==='Cancelada').length/total*100):0,automatic_confirmation_percent:total?Math.round(all.filter(x=>x.auto_confirmed).length/total*100):0};}
  async function exportHistory(filter){const data=await calendar(filter),workbook=new ExcelJS.Workbook(),sheet=workbook.addWorksheet('Reservas');sheet.columns=[{header:'Código',key:'code',width:20},{header:'Ambiente',key:'room',width:26},{header:'Inicio (Lima)',key:'start',width:24},{header:'Fin (Lima)',key:'end',width:24},{header:'Solicitante',key:'name',width:30},{header:'Área',key:'area',width:22},{header:'Participantes',key:'participants',width:16},{header:'Correo',key:'email',width:32},{header:'Motivo',key:'purpose',width:40},{header:'Estado',key:'status',width:18}];for(const b of data.bookings)sheet.addRow({code:b.code,room:data.rooms.find(r=>r.id===b.space_id)?.name||b.space_id,start:`${D.localDay(b.starts_at)} ${D.localClock(b.starts_at)}`,end:`${D.localDay(b.ends_at)} ${D.localClock(b.ends_at)}`,name:b.requester_name,area:b.area,participants:b.participants,email:b.email,purpose:b.purpose,status:b.status});sheet.getRow(1).font={bold:true};return workbook.xlsx.writeBuffer();}
  return {room,current,photo,setPhoto,finishPast,availability,catalog,create,cancellationDetails,cancel,calendar,detail,updateBooking,block,unblock,series,configure,addIncident,updateIncident,evidence,dashboard,exportHistory};
}
module.exports={createService};
