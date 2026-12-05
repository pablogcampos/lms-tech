/* Pure, configurable extraction rules. OCR text is data, never executable instructions. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.Mantra=factory();})(typeof globalThis!=='undefined'?globalThis:this,()=>{
 'use strict';
 const normalize=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
 const labels={advisor:['asesor','asesor asignado','agente asignado','asignado a'],identifier:['id asesor','identificador del asesor','codigo asesor'],lead_id:['id lead','lead id','id del lead'],campaign:['campaña','campana'],assigned_at:['asignación','asignacion','fecha y hora de asignacion','asignado el'],assigned_date:['fecha de asignacion'],assigned_time:['hora de asignacion'],responded_at:['primera respuesta humana','fecha y hora de primera respuesta','primera respuesta del asesor'],response_date:['fecha de primera respuesta'],response_time:['hora de primera respuesta'],conversation:['estado','estado de conversacion','estado de la conversacion']};
 function localDate(value){
  const s=String(value).trim(),m=s.match(/^(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}))[T,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(a\.?\s*m\.?|p\.?\s*m\.?)?$/i);
  if(!m)return null;
  const y=+(m[1]||m[6]),mo=+(m[2]||m[5]),d=+(m[3]||m[4]);let h=+m[7];const min=+m[8],sec=+(m[9]||0),ampm=m[10]?.toLowerCase();
  if(ampm){if(h<1||h>12)return null;h=h%12+(ampm.startsWith('p')?12:0);}
  const date=new Date(Date.UTC(y,mo-1,d));if(y<2000||h>23||min>59||sec>59||date.getUTCFullYear()!==y||date.getUTCMonth()!==mo-1||date.getUTCDate()!==d)return null;
  return `${y}-${String(mo).padStart(2,'0')}-${String(d).padStart(2,'0')}T${String(h).padStart(2,'0')}:${String(min).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
 }
 function extract(text,config=labels){
  const fields={},conflicts=[],warnings=[],raw={},lines=String(text||'').slice(0,50000).split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const map=new Map(Object.entries(config).flatMap(([key,values])=>values.map(v=>[normalize(v),key])));
  const put=(k,v)=>{if(!v)return;if(raw[k]&&normalize(raw[k])!==normalize(v)){conflicts.push(k);return;}raw[k]=v.slice(0,150);};
  for(let i=0;i<lines.length;i++){
   const line=lines[i],match=line.match(/^([^:]{2,60})\s*:\s*(.*)$/);
   if(match&&map.has(normalize(match[1]))){const next=match[2]||(!lines[i+1]?.includes(':')?lines[i+1]:'');put(map.get(normalize(match[1])),next);}
   else if(map.has(normalize(line))&&lines[i+1]&&!map.has(normalize(lines[i+1]))&&!map.has(normalize(lines[i+1].split(':')[0])))put(map.get(normalize(line)),lines[i+1]);
  }
  for(const k of ['advisor','identifier','campaign','conversation'])if(raw[k])fields[k]=raw[k];
  if(raw.lead_id&&/^[\w-]{1,100}$/.test(raw.lead_id))fields.lead_id=raw.lead_id;
  for(const [key,prefix] of [['assigned_at','assigned'],['responded_at','response']]){
   const value=raw[key]||(raw[prefix+'_date']&&raw[prefix+'_time']?raw[prefix+'_date']+' '+raw[prefix+'_time']:'');
   if(value){const date=localDate(value);if(date)fields[key]=date;else warnings.push('Revisa la fecha y hora de '+(key==='assigned_at'?'asignación':'primera respuesta')+'.');}
  }
  const no=lines.some(l=>/^(?:estado(?: de (?:la )?conversacion)?\s*:\s*)?(?:sin primera respuesta|sin respuesta humana|pendiente de primera respuesta)[.!]?$/i.test(normalize(l)));
  const yes=!!fields.responded_at||lines.some(l=>/^(?:estado(?: de (?:la )?conversacion)?\s*:\s*)?(?:primera respuesta realizada|primera respuesta humana realizada)[.!]?$/i.test(normalize(l)));
  if(no&&yes)conflicts.push('response_state');else if(yes)fields.response_state='responded';else if(no)fields.response_state='unanswered';
  for(const k of conflicts){delete fields[k];if(k==='assigned_date'||k==='assigned_time')delete fields.assigned_at;if(k==='response_date'||k==='response_time')delete fields.responded_at;}
  return {fields,conflicts:[...new Set(conflicts)],warnings};
 }
 function distance(a,b){const row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){let prev=row[0];row[0]=i;for(let j=1;j<=b.length;j++){const old=row[j];row[j]=Math.min(row[j]+1,row[j-1]+1,prev+(a[i-1]===b[j-1]?0:1));prev=old;}}return row[b.length];}
 function matchAdvisors(query,people){
  const q=normalize(query);if(!q)return {exact:null,options:[]};
  const active=people.filter(p=>p.active),ids=active.filter(p=>normalize(p.identifier)===q),names=active.filter(p=>normalize(p.name)===q),exact=ids.length?ids:names;
  if(exact.length)return {exact:exact.length===1?exact[0]:null,options:exact};
  const terms=q.split(' '),options=active.filter(p=>{const n=normalize(p.name),id=normalize(p.identifier);return n.includes(q)||id.includes(q)||terms.every(t=>n.split(' ').some(w=>w.startsWith(t)))||(q.length>=5&&distance(q,n)<=Math.max(1,Math.floor(q.length*.12)));});
  // Approximate matches are suggestions only, even if there is only one.
  return {exact:null,options:options.slice(0,30)};
 }
 function merge(current,value,source='ocr'){
  if(current?.confirmed)return {...current,ignored:current.value!==value};
  if(current?.value&&current.value!==value)return {...current,conflict:true,suggested:value};
  return {value,source,confirmed:source==='catalog',conflict:false};
 }
 return {normalize,labels,localDate,extract,matchAdvisors,merge};
});
