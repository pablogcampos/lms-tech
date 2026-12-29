const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
function configured(){return process.env.PILOT_MODE!=='true'&&!!(process.env.RESEND_API_KEY&&process.env.RESEND_FROM_EMAIL&&process.env.ROOM_PUBLIC_BASE_URL);}
async function send(to,subject,lines){
  if(!configured())return false;
  const response=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(8000),headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({from:process.env.RESEND_FROM_EMAIL,to:[to],subject,html:`<div style="font-family:Arial,sans-serif;color:#092341"><h2>Techcenter+ · Reserva de Ambientes</h2>${lines.map(line=>`<p>${escape(line)}</p>`).join('')}</div>`})});
  if(!response.ok)throw new Error(`Servicio de correo respondió ${response.status}`);
  return true;
}
async function booking(to,details,token){
  const base=new URL(process.env.ROOM_PUBLIC_BASE_URL||'http://127.0.0.1:3001');
  const cancel=new URL('/reservar-ambiente/cancelar',base);cancel.hash=new URLSearchParams({token}).toString();
  return send(to,details.status==='Confirmada'?'Reserva confirmada':'Solicitud de reserva recibida',[`Código: ${details.code}`,`Ambiente: ${details.room}`,`Fecha: ${details.date}`,`Horario: ${details.start}–${details.end} (Lima)`,`Estado: ${details.status}`,`Cancelar: ${cancel.href}`]);
}
async function change(to,details,action){const labels={approve:'Reserva aprobada',reject:'Solicitud rechazada',cancel:'Reserva cancelada',reschedule:'Reserva reprogramada',note:'Observación registrada'};return send(to,labels[action]||'Actualización de reserva',[`Código: ${details.code}`,`Fecha y horario: ${details.date} ${details.start}–${details.end} (Lima)`,`Estado: ${details.status}`]);}
module.exports={configured,booking,change};
