const crypto=require('node:crypto');
const sanitize=require('sanitize-html');
const db=require('./supabase.service');
const evaluations=require('./evaluaciones.service');
const gemini=require('./gemini.service');
const AppError=require('../utils/AppError');

function check(error){if(error)throw new AppError('No se pudo consultar la evaluación inmersiva',500,error.message);}
function manager(user){if(!['Administrador','Instructor','Trainer'].includes(user?.rol?.nombre))throw new AppError('No tienes permiso para gestionar retroalimentaciones',403);}
function cleanText(value,max=500){if(typeof value!=='string')throw new AppError('La retroalimentación tiene un formato inválido',400);const text=value.trim();if(!text||text.length>max)throw new AppError('La retroalimentación supera el límite permitido',400);return text;}
const poses=['neutra','explicacion','enfasis','abiertos'];
const visualTypes=['texto','icono','flecha','comparacion','diagrama','ejemplo','imagen'];
const intentions=['felicitacion','pregunta','explicacion','correccion','ejemplo','refuerzo'];
const animations=['aparecer','deslizar','resaltar','conectar','comparar'];
function visual(value,index){
  return {tipo:visualTypes.includes(value?.tipo)?value.tipo:'texto',texto:cleanText(value?.texto,180),url:value?.tipo==='imagen'&&typeof value.url==='string'?value.url.slice(0,1000):null,mencion:typeof value?.mencion==='string'?value.mencion.trim().slice(0,80):null,orden:index+1,pose:poses.includes(value?.pose)?value.pose:'explicacion'};
}
function scene(value,index){
  if(!value||!Array.isArray(value.elementos)||!value.elementos.length||value.elementos.length>4||!Array.isArray(value.conceptos_clave))throw new AppError('Cada escena requiere conceptos y de uno a cuatro elementos visuales',400);
  const narration=cleanText(value.narracion,320);
  return {orden:index+1,narracion:narration,intencion:intentions.includes(value.intencion)?value.intencion:'explicacion',conceptos_clave:value.conceptos_clave.slice(0,4).map(v=>cleanText(v,60)),elementos:value.elementos.map(visual).map(v=>({...v,mencion:v.mencion&&narration.toLocaleLowerCase().includes(v.mencion.toLocaleLowerCase())?v.mencion:null})),animacion:animations.includes(value.animacion)?value.animacion:'aparecer',pose:poses.includes(value.pose)?value.pose:'explicacion'};
}
function validate(value){
  if(!value||typeof value!=='object'||Array.isArray(value))throw new AppError('Retroalimentación inválida',400);
  const scenes=value.escenas===undefined?[]:Array.isArray(value.escenas)&&value.escenas.length>=2&&value.escenas.length<=6?value.escenas.map(scene):null;
  if(scenes===null)throw new AppError('La microlección requiere de dos a seis escenas',400);
  const rawVisuals=scenes.length?scenes.flatMap(s=>s.elementos):Array.isArray(value.elementos)?value.elementos:[];
  if(!Array.isArray(value.palabras_clave)||!rawVisuals.length)throw new AppError('Faltan palabras clave o elementos visuales',400);
  const result={
    resultado:value.resultado==='correcto'?'correcto':value.resultado==='incorrecto'?'incorrecto':null,
    mensaje_inicial:cleanText(value.mensaje_inicial,220),concepto:cleanText(value.concepto,300),narracion:cleanText(scenes.length?scenes.map(s=>s.narracion).join(' '):value.narracion,2000),mensaje_final:cleanText(value.mensaje_final,220),
    palabras_clave:Array.isArray(value.palabras_clave)?value.palabras_clave.slice(0,6).map(v=>cleanText(v,60)):[],
    elementos:rawVisuals.slice(0,6).map(visual),escenas:scenes,
    requiere_revision:Boolean(value.requiere_revision),nota_revision:typeof value.nota_revision==='string'?value.nota_revision.slice(0,300):''
  };
  if(!result.resultado)throw new AppError('Falta el resultado esperado',400);
  return result;
}
function validateImages(content,allowedUrl){if([...content.elementos,...content.escenas.flatMap(s=>s.elementos)].some(e=>e.tipo==='imagen'&&(!allowedUrl||e.url!==allowedUrl)))throw new AppError('La imagen de la pizarra debe ser el recurso visual aprobado de la pregunta',400);}
async function materialFor(evaluation){
  const {data:modules,error:me}=await db.from('modulos').select('id,nombre,descripcion').eq('curso_id',evaluation.curso_id).order('id');check(me);
  const ids=(modules||[]).map(m=>m.id);
  const lessons=ids.length?await db.from('lecciones').select('id,titulo,descripcion,contenido_texto,contenido_html,modulo_id').in('modulo_id',ids).order('id'):{data:[],error:null};check(lessons.error);
  return (lessons.data||[]).map(l=>[l.titulo,l.descripcion,l.contenido_texto,sanitize(l.contenido_html||'',{allowedTags:[],allowedAttributes:{}})].filter(Boolean).join(' — ')).join('\n').slice(0,12000);
}
async function context(user,id){
  manager(user);const evaluation=await evaluations.detail(user,id);
  if(evaluation.modalidad!=='Inmersiva')throw new AppError('Selecciona la modalidad inmersiva',400);
  return {evaluation,material:await materialFor(evaluation)};
}
function sourceHash(evaluation,material,q,o){return crypto.createHash('sha256').update(JSON.stringify({curso:evaluation.curso?.nombre,material,pregunta:q.enunciado,tipo:q.tipo,recurso:q.recurso_url,opciones:q.opciones.slice().sort((a,b)=>a.orden-b.orden).map(x=>[x.texto,x.es_correcta]),alternativa:o.texto,explicacion:q.explicacion})).digest('hex');}
function expanded(content,q,selected){
  if(!content||content.escenas?.length>=2)return content;
  const correct=q?.opciones?.find(x=>x.es_correcta),contrast=selected?.es_correcta?q.opciones.find(x=>!x.es_correcta):selected;
  if(!correct||!contrast)return content;
  const first=content.escenas?.[0]||{narracion:content.narracion,intencion:'explicacion',conceptos_clave:content.palabras_clave||[],elementos:content.elementos||[],animacion:'aparecer',pose:'explicacion'};
  const opening=String(content.mensaje_inicial||'').trim(),base=String(first.narracion||'').trim();
  const firstText=(opening&&!base.toLocaleLowerCase().startsWith(opening.toLocaleLowerCase())?opening+' ':'')+base;
  const selectedText=String(contrast.texto||'').slice(0,70),correctText=String(correct.texto||'').slice(0,70);
  const explanation=String(q.explicacion||'').trim();
  const extra=explanation?' La idea clave: '+explanation.slice(0,100):'';
  const secondText=(`Miremos la diferencia. «${selectedText}» no equivale a «${correctText}».${extra} ¿Cómo lo explicarías con tus palabras?`).slice(0,320);
  const scenes=[{...first,narracion:firstText.slice(0,320),orden:1},{orden:2,narracion:secondText,intencion:'refuerzo',conceptos_clave:['Diferencia clave'],elementos:[{tipo:'texto',texto:'La clave: '+correctText}],animacion:'resaltar',pose:'abiertos'}];
  return {...content,escenas:scenes};
}
async function rows(user,id){
  const {evaluation,material}=await context(user,id);
  const {data,error}=await db.from('evaluacion_feedback_ia').select('*').eq('evaluacion_id',id);check(error);
  return {evaluation,material,items:evaluation.preguntas.flatMap(q=>(q.opciones||[]).map(o=>{const current=(data||[]).find(x=>x.pregunta_orden===q.orden&&x.opcion_orden===o.orden);const hash=sourceHash(evaluation,material,q,o);return {pregunta_orden:q.orden,opcion_orden:o.orden,pregunta:q.enunciado,opcion:o.texto,es_correcta:o.es_correcta,source_hash:hash,estado:current?.estado||'Pendiente',desactualizada:Boolean(current&&current.source_hash!==hash),borrador_pendiente:Boolean(current?.borrador_contenido),borrador_desactualizado:Boolean(current?.borrador_contenido&&current.borrador_source_hash!==hash),contenido:current?.borrador_contenido||current?.contenido||null,contenido_aprobado:current?.estado==='Aprobada'?expanded(current.contenido,q,o):null,historial:Array.isArray(current?.historial)?current.historial:[]};}))};
}
async function assertReady(user,id){const data=await rows(user,id);if(data.evaluation.preguntas.some(q=>!['OpcionUnica','VerdaderoFalso'].includes(q.tipo)||q.opciones.filter(o=>o.es_correcta).length!==1))throw new AppError('La modalidad inmersiva admite preguntas de opción única o verdadero/falso con una respuesta correcta',400);if(!data.items.length||data.items.some(x=>x.estado!=='Aprobada'||x.desactualizada))throw new AppError('Genera, revisa y aprueba todas las retroalimentaciones antes de publicar',409);return true;}
async function generate(user,id,questionOrder,optionOrder){
  const {evaluation,material,items}=await rows(user,id);
  const item=items.find(x=>x.pregunta_orden===Number(questionOrder)&&x.opcion_orden===Number(optionOrder));if(!item)throw new AppError('Alternativa no encontrada',404);
  const q=evaluation.preguntas.find(x=>x.orden===item.pregunta_orden);
  const correct=q.opciones.find(o=>o.es_correcta);
  const prompt={curso:evaluation.curso?.nombre,tipo_actividad:'evaluacion_inmersiva',objetivo_aprendizaje:evaluation.descripcion||q.explicacion||q.enunciado,material_oficial:material||'No hay material textual disponible',explicacion_del_instructor:q.explicacion||null,recurso_visual_aprobado:q.recurso_url||null,pregunta:q.enunciado,alternativas:q.opciones.map(o=>({texto:o.texto,es_correcta:o.es_correcta})),alternativa_elegida:item.opcion,respuesta_correcta:correct?.texto,resultado_esperado:item.es_correcta?'correcto':'incorrecto',instrucciones:(item.es_correcta?'Reconoce el acierto, explica por qué es correcto y ofrece una aplicación concreta solo si está respaldada.':'Identifica la confusión entre la opción elegida y la correcta, explica la diferencia con respeto y usa un ejemplo laboral solo si el material lo permite.')+' Elige elementos visuales breves adecuados al concepto: comparación, secuencia, ejemplo o definición. La pizarra complementa la narración; evita copiar el guion y evita datos no presentes en el material.',schema:{resultado:'correcto|incorrecto',mensaje_inicial:'reacción breve y natural',concepto:'concepto clave, no repetir la pregunta',palabras_clave:['dos a cuatro palabras breves'],escenas:[{orden:1,narracion:'solo palabras para decir en voz alta; máximo 320 caracteres',intencion:'felicitacion|pregunta|explicacion|correccion|ejemplo|refuerzo',conceptos_clave:['conceptos breves'],elementos:[{tipo:'texto|icono|flecha|comparacion|diagrama|ejemplo|imagen',texto:'texto visual breve, no repetir la narración',mencion:'fragmento literal breve del guion cuando debe aparecer el visual',url:'solo recurso_visual_aprobado si tipo imagen'}],animacion:'aparecer|deslizar|resaltar|conectar|comparar',pose:'neutra|explicacion|enfasis|abiertos'}],mensaje_final:'idea clave final',requiere_revision:false,nota_revision:'motivo si falta respaldo'}};
  const raw=await gemini.generateStructured(JSON.stringify(prompt));
  if(!Array.isArray(raw.escenas)||raw.escenas.length<2)throw new AppError('Gemini debe generar una secuencia de escenas revisable',502);
  const output=validate(raw);
  if(!material&&!q.explicacion){output.requiere_revision=true;output.nota_revision='Falta material oficial o explicación del instructor para verificar esta retroalimentación.';}
  validateImages(output,q.recurso_url);
  if(output.resultado!==(item.es_correcta?'correcto':'incorrecto'))throw new AppError('Gemini cambió el resultado esperado; revisa la pregunta',502);
  const filter=query=>query.eq('evaluacion_id',id).eq('pregunta_orden',item.pregunta_orden).eq('opcion_orden',item.opcion_orden);
  const {data:current,error:readError}=await filter(db.from('evaluacion_feedback_ia').select('estado')).maybeSingle();check(readError);
  const updated=current?.estado==='Aprobada'
    ? await filter(db.from('evaluacion_feedback_ia').update({borrador_contenido:output,borrador_source_hash:item.source_hash,updated_at:new Date().toISOString()}))
    : await db.from('evaluacion_feedback_ia').upsert({evaluacion_id:id,pregunta_orden:item.pregunta_orden,opcion_orden:item.opcion_orden,source_hash:item.source_hash,contenido:output,estado:'Borrador',aprobado_por:null,aprobado_at:null,updated_at:new Date().toISOString()},{onConflict:'evaluacion_id,pregunta_orden,opcion_orden'});
  check(updated.error);
  return {contenido:output,estado:'Borrador'};
}
async function save(user,id,questionOrder,optionOrder,payload){
  const {items,evaluation}=await rows(user,id);const item=items.find(x=>x.pregunta_orden===Number(questionOrder)&&x.opcion_orden===Number(optionOrder));if(!item)throw new AppError('Alternativa no encontrada',404);
  const content=validate(payload.contenido);if(content.resultado!==(item.es_correcta?'correcto':'incorrecto'))throw new AppError('El resultado no coincide con la respuesta definida',400);
  validateImages(content,evaluation.preguntas.find(x=>x.orden===item.pregunta_orden)?.recurso_url);
  const approved=payload.estado==='Aprobada';
  if(approved&&content.requiere_revision)throw new AppError('Revisa y corrige la falta de material de referencia antes de aprobar',409);
  const filter=query=>query.eq('evaluacion_id',id).eq('pregunta_orden',item.pregunta_orden).eq('opcion_orden',item.opcion_orden);
  const {data:current,error:readError}=await filter(db.from('evaluacion_feedback_ia').select('*')).maybeSingle();check(readError);
  if(current?.borrador_contenido&&current.borrador_source_hash!==item.source_hash)throw new AppError('El borrador ya no corresponde al material actual; regenera la retroalimentación',409);
  const now=new Date().toISOString();
  let result;
  if(!approved&&current?.estado==='Aprobada'){
    result=await filter(db.from('evaluacion_feedback_ia').update({borrador_contenido:content,borrador_source_hash:item.source_hash,updated_at:now}));
  }else{
    const history=Array.isArray(current?.historial)?current.historial:[];
    if(approved&&current?.estado==='Aprobada'&&current.contenido)history.push({contenido:current.contenido,source_hash:current.source_hash,aprobado_at:current.aprobado_at,aprobado_por:current.aprobado_por});
    result=await db.from('evaluacion_feedback_ia').upsert({evaluacion_id:id,pregunta_orden:item.pregunta_orden,opcion_orden:item.opcion_orden,source_hash:item.source_hash,contenido:content,estado:approved?'Aprobada':'Borrador',aprobado_por:approved?user.id:null,aprobado_at:approved?now:null,borrador_contenido:null,borrador_source_hash:null,historial:history,updated_at:now},{onConflict:'evaluacion_id,pregunta_orden,opcion_orden'});
  }
  check(result.error);
  return {contenido:content,estado:approved?'Aprobada':'Borrador'};
}
async function approvedForAnswers(user,id,answers){
  const evaluation=await evaluations.detail(user,id);
  const [questions,records,material]=await Promise.all([db.from('evaluacion_preguntas').select('*,opciones:evaluacion_opciones(*)').eq('evaluacion_id',id).eq('activo',true),db.from('evaluacion_feedback_ia').select('pregunta_orden,opcion_orden,contenido,estado,source_hash').eq('evaluacion_id',id),materialFor(evaluation)]);
  check(questions.error);check(records.error);
  return answers.map(answer=>{const q=(questions.data||[]).find(x=>Number(x.id)===Number(answer.pregunta_id));const o=q?.opciones?.find(x=>Number(x.id)===Number(answer.opcion_id));if(!o)return {pregunta_id:answer.pregunta_id,contenido:null};const row=(records.data||[]).find(x=>x.pregunta_orden===q.orden&&x.opcion_orden===o.orden);return {pregunta_id:answer.pregunta_id,contenido:row?.estado==='Aprobada'&&row.source_hash===sourceHash(evaluation,material,q,o)?expanded(row.contenido,q,o):null};});
}
async function approvedFeedback(user,id,questionId,optionId){return (await approvedForAnswers(user,id,[{pregunta_id:questionId,opcion_id:optionId}]))[0]?.contenido||null;}
module.exports={rows,assertReady,generate,save,approvedFeedback,approvedForAnswers,validate,sourceHash,expanded};
