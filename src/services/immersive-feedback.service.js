const crypto=require('node:crypto');
const sanitize=require('sanitize-html');
const db=require('./supabase.service');
const evaluations=require('./evaluaciones.service');
const gemini=require('./gemini.service');
const AppError=require('../utils/AppError');

function check(error){if(error)throw new AppError('No se pudo consultar la evaluación inmersiva',500,error.message);}
function manager(user){if(!['Administrador','Instructor','Trainer'].includes(user?.rol?.nombre))throw new AppError('No tienes permiso para gestionar retroalimentaciones',403);}
function cleanText(value,max=500){if(typeof value!=='string')throw new AppError('La retroalimentación tiene un formato inválido',400);const text=value.trim();if(!text||text.length>max)throw new AppError('La retroalimentación supera el límite permitido',400);return text;}
function validate(value){
  if(!value||typeof value!=='object'||Array.isArray(value))throw new AppError('Retroalimentación inválida',400);
  if(!Array.isArray(value.palabras_clave)||!Array.isArray(value.elementos)||!value.elementos.length)throw new AppError('Faltan palabras clave o elementos visuales',400);
  const result={
    resultado:value.resultado==='correcto'?'correcto':value.resultado==='incorrecto'?'incorrecto':null,
    mensaje_inicial:cleanText(value.mensaje_inicial,220),concepto:cleanText(value.concepto,300),narracion:cleanText(value.narracion,1100),mensaje_final:cleanText(value.mensaje_final,220),
    palabras_clave:Array.isArray(value.palabras_clave)?value.palabras_clave.slice(0,6).map(v=>cleanText(v,60)):[],
    elementos:Array.isArray(value.elementos)?value.elementos.slice(0,6).map((v,i)=>({tipo:['texto','icono','flecha','comparacion','diagrama','ejemplo','imagen'].includes(v?.tipo)?v.tipo:'texto',texto:cleanText(v?.texto,180),url:v?.tipo==='imagen'&&typeof v.url==='string'?v.url.slice(0,1000):null,orden:i+1,pose:['neutra','explicacion','enfasis','abiertos'].includes(v?.pose)?v.pose:'explicacion'})):[],
    requiere_revision:Boolean(value.requiere_revision),nota_revision:typeof value.nota_revision==='string'?value.nota_revision.slice(0,300):''
  };
  if(!result.resultado)throw new AppError('Falta el resultado esperado',400);
  return result;
}
function validateImages(content,allowedUrl){if(content.elementos.some(e=>e.tipo==='imagen'&&(!allowedUrl||e.url!==allowedUrl)))throw new AppError('La imagen de la pizarra debe ser el recurso visual aprobado de la pregunta',400);}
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
async function rows(user,id){
  const {evaluation,material}=await context(user,id);
  const {data,error}=await db.from('evaluacion_feedback_ia').select('*').eq('evaluacion_id',id);check(error);
  return {evaluation,material,items:evaluation.preguntas.flatMap(q=>(q.opciones||[]).map(o=>{const current=(data||[]).find(x=>x.pregunta_orden===q.orden&&x.opcion_orden===o.orden);const hash=sourceHash(evaluation,material,q,o);return {pregunta_orden:q.orden,opcion_orden:o.orden,pregunta:q.enunciado,opcion:o.texto,es_correcta:o.es_correcta,source_hash:hash,estado:current?.estado||'Pendiente',desactualizada:Boolean(current&&current.source_hash!==hash),contenido:current?.contenido||null};}))};
}
async function assertReady(user,id){const data=await rows(user,id);if(data.evaluation.preguntas.some(q=>!['OpcionUnica','VerdaderoFalso'].includes(q.tipo)||q.opciones.filter(o=>o.es_correcta).length!==1))throw new AppError('La modalidad inmersiva admite preguntas de opción única o verdadero/falso con una respuesta correcta',400);if(!data.items.length||data.items.some(x=>x.estado!=='Aprobada'||x.desactualizada))throw new AppError('Genera, revisa y aprueba todas las retroalimentaciones antes de publicar',409);return true;}
async function generate(user,id,questionOrder,optionOrder){
  const {evaluation,material,items}=await rows(user,id);
  const item=items.find(x=>x.pregunta_orden===Number(questionOrder)&&x.opcion_orden===Number(optionOrder));if(!item)throw new AppError('Alternativa no encontrada',404);
  const q=evaluation.preguntas.find(x=>x.orden===item.pregunta_orden);
  const output=validate(await gemini.generateStructured(JSON.stringify({curso:evaluation.curso?.nombre,material_oficial:material||'No hay material textual disponible',recurso_visual_aprobado:q.recurso_url||null,pregunta:q.enunciado,alternativas:q.opciones.map(o=>({texto:o.texto,es_correcta:o.es_correcta})),alternativa_elegida:item.opcion,resultado_esperado:item.es_correcta?'correcto':'incorrecto',schema:{resultado:'correcto|incorrecto',mensaje_inicial:'texto',concepto:'texto',narracion:'texto breve',palabras_clave:['texto'],elementos:[{tipo:'texto|icono|flecha|comparacion|diagrama|ejemplo|imagen',texto:'texto',url:'solo recurso_visual_aprobado si tipo imagen',pose:'neutra|explicacion|enfasis|abiertos'}],mensaje_final:'texto',requiere_revision:false,nota_revision:'texto opcional'}})));
  validateImages(output,q.recurso_url);
  if(output.resultado!==(item.es_correcta?'correcto':'incorrecto'))throw new AppError('Gemini cambió el resultado esperado; revisa la pregunta',502);
  const {error}=await db.from('evaluacion_feedback_ia').upsert({evaluacion_id:id,pregunta_orden:item.pregunta_orden,opcion_orden:item.opcion_orden,source_hash:item.source_hash,contenido:output,estado:'Borrador',aprobado_por:null,aprobado_at:null,updated_at:new Date().toISOString()},{onConflict:'evaluacion_id,pregunta_orden,opcion_orden'});check(error);
  return {contenido:output,estado:'Borrador'};
}
async function save(user,id,questionOrder,optionOrder,payload){
  const {items,evaluation}=await rows(user,id);const item=items.find(x=>x.pregunta_orden===Number(questionOrder)&&x.opcion_orden===Number(optionOrder));if(!item)throw new AppError('Alternativa no encontrada',404);
  const content=validate(payload.contenido);if(content.resultado!==(item.es_correcta?'correcto':'incorrecto'))throw new AppError('El resultado no coincide con la respuesta definida',400);
  validateImages(content,evaluation.preguntas.find(x=>x.orden===item.pregunta_orden)?.recurso_url);
  const approved=payload.estado==='Aprobada';
  if(approved&&content.requiere_revision)throw new AppError('Revisa y corrige la falta de material de referencia antes de aprobar',409);
  const {error}=await db.from('evaluacion_feedback_ia').upsert({evaluacion_id:id,pregunta_orden:item.pregunta_orden,opcion_orden:item.opcion_orden,source_hash:item.source_hash,contenido:content,estado:approved?'Aprobada':'Borrador',aprobado_por:approved?user.id:null,aprobado_at:approved?new Date().toISOString():null,updated_at:new Date().toISOString()},{onConflict:'evaluacion_id,pregunta_orden,opcion_orden'});check(error);
  return {contenido:content,estado:approved?'Aprobada':'Borrador'};
}
async function approvedForAnswers(user,id,answers){
  const evaluation=await evaluations.detail(user,id);
  const [questions,records,material]=await Promise.all([db.from('evaluacion_preguntas').select('*,opciones:evaluacion_opciones(*)').eq('evaluacion_id',id).eq('activo',true),db.from('evaluacion_feedback_ia').select('pregunta_orden,opcion_orden,contenido,estado,source_hash').eq('evaluacion_id',id),materialFor(evaluation)]);
  check(questions.error);check(records.error);
  return answers.map(answer=>{const q=(questions.data||[]).find(x=>Number(x.id)===Number(answer.pregunta_id));const o=q?.opciones?.find(x=>Number(x.id)===Number(answer.opcion_id));if(!o)return {pregunta_id:answer.pregunta_id,contenido:null};const row=(records.data||[]).find(x=>x.pregunta_orden===q.orden&&x.opcion_orden===o.orden);return {pregunta_id:answer.pregunta_id,contenido:row?.estado==='Aprobada'&&row.source_hash===sourceHash(evaluation,material,q,o)?row.contenido:null};});
}
async function approvedFeedback(user,id,questionId,optionId){return (await approvedForAnswers(user,id,[{pregunta_id:questionId,opcion_id:optionId}]))[0]?.contenido||null;}
module.exports={rows,assertReady,generate,save,approvedFeedback,approvedForAnswers,validate,sourceHash};
