const crypto = require('node:crypto');
const AppError = require('../utils/AppError');
const evaluations = require('./evaluaciones.service');
const attempts = require('./immersive-attempt.service');
const feedback = require('./immersive-feedback.service');

const MODEL = process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-tts';
const VOICE = 'Sulafat';
const cache = new Map();
const pending = new Map();
const styles = {
  felicitacion: 'Voz cálida, alegre y natural en español latinoamericano. Celebra el acierto sin exagerar; habla como un docente cercano.',
  correccion: 'Voz cálida y paciente en español latinoamericano. Explica el error con empatía, claridad y una pausa natural.',
  pregunta: 'Voz curiosa y conversacional en español latinoamericano. Invita a pensar con una entonación natural.',
  ejemplo: 'Voz dinámica y conversacional en español latinoamericano. Cuenta el ejemplo con claridad y entusiasmo moderado.',
  explicacion: 'Voz natural, cercana y didáctica en español latinoamericano. Explica con ritmo fluido y pausas naturales.',
  refuerzo: 'Voz clara, segura y alentadora en español latinoamericano. Recalca la idea clave sin sonar mecánica.'
};

function scene(content,index) {
  const scenes = Array.isArray(content?.escenas) && content.escenas.length ? content.escenas : [{narracion:content?.narracion,intencion:'explicacion'}];
  if (!Number.isInteger(index) || index < 0 || index >= scenes.length) throw new AppError('Escena no encontrada',404);
  const selected = scenes[index];
  const text = String(selected.narracion || '').trim();
  if (!text || text.length > 320) throw new AppError('La escena no tiene una narración válida',400);
  return {text,intention:styles[selected.intencion] ? selected.intencion : 'explicacion'};
}

async function studentScene(user,id,attemptId,questionId,index) {
  const current = await attempts.state(user,id,attemptId);
  const evaluation = await evaluations.detail(user,id);
  const answer = current.respuestas.find(item=>Number(item.pregunta_id)===Number(questionId));
  if (!answer || !answer.opcion_id || !evaluation.permitir_retroalimentacion ||
      (evaluation.retroalimentacion_momento !== 'Inmediata' && current.intento.estado === 'EnProgreso')) {
    throw new AppError('La narración aún no está disponible',403);
  }
  const approved = await feedback.approvedFeedback(user,id,questionId,answer.opcion_id);
  if (!approved) throw new AppError('La narración aprobada no está disponible',404);
  return scene(approved,index);
}

async function previewScene(user,id,payload) {
  await feedback.rows(user,id); // Verify manager access and the evaluation.
  return scene({escenas:[{narracion:payload?.text,intencion:payload?.intention}]},0);
}

async function prewarmNext(user,id,current){
  if(!process.env.GEMINI_API_KEY||current.intento.estado!=='EnProgreso')return;
  const evaluation=await evaluations.detail(user,id);
  if(!evaluation.permitir_retroalimentacion||evaluation.retroalimentacion_momento!=='Inmediata')return;
  const answered=new Set(current.respuestas.map(x=>Number(x.pregunta_id)));
  const question=evaluation.preguntas.find(x=>!answered.has(Number(x.id)));
  if(!question||!Array.isArray(question.opciones))return;
  const choices=question.opciones.slice().sort((a,b)=>Number(b.es_correcta)-Number(a.es_correcta)).slice(0,5).map(x=>({pregunta_id:question.id,opcion_id:x.id}));
  const approved=await feedback.approvedForAnswers(user,id,choices);
  const ready=approved.filter(x=>x.contenido);
  for(let i=0;i<ready.length;i+=2)await Promise.allSettled(ready.slice(i,i+2).map(x=>synthesize(scene(x.contenido,0))));
}

async function generateAudio(model,style,text){
  let response;
  try {
    response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions',{
      method:'POST', signal:AbortSignal.timeout(30000),
      headers:{'Content-Type':'application/json','x-goog-api-key':process.env.GEMINI_API_KEY},
      body:JSON.stringify({model,input:[{type:'user_input',content:[{type:'text',text,annotations:[{type:'speech_metadata',style}]}]}],response_format:{type:'audio'},generation_config:{speech_config:[{voice:VOICE}]}})
    });
  } catch { throw new AppError('La voz natural no respondió a tiempo',502); }
  if (!response.ok) throw new AppError('La voz natural no está disponible en este momento',response.status===429?429:502);
  const body = await response.json().catch(()=>({}));
  const output = body.steps?.flatMap(item=>item.type==='model_output'?item.content||[]:[]).find(item=>item.type==='audio' && item.data);
  const audio = output?.data ? Buffer.from(output.data,'base64') : null;
  if (!audio || audio.length < 1000 || audio.length > 5*1024*1024) throw new AppError('La voz natural devolvió audio inválido',502);
  return {audio,mime:'audio/wav'};
}

async function synthesize({text,intention}) {
  if (!process.env.GEMINI_API_KEY) throw new AppError('La voz natural no está configurada',503);
  const style = styles[intention] || styles.explicacion;
  const key = crypto.createHash('sha256').update(JSON.stringify([MODEL,VOICE,style,text])).digest('hex');
  const saved = cache.get(key);
  if (saved) { cache.delete(key); cache.set(key,saved); return saved; }
  if (pending.has(key)) return pending.get(key);
  const task = (async()=>{
    let result;
    try { result=await generateAudio(MODEL,style,text); }
    catch(error){if(MODEL==='gemini-3.8-flash-lite-tts')throw error;result=await generateAudio('gemini-3.8-flash-lite-tts',style,text);}
    cache.set(key,result);
    while (cache.size > 80 || [...cache.values()].reduce((bytes,item)=>bytes+item.audio.length,0) > 32*1024*1024) cache.delete(cache.keys().next().value);
    return result;
  })();
  pending.set(key,task);
  try { return await task; } finally { pending.delete(key); }
}

module.exports={scene,studentScene,previewScene,prewarmNext,synthesize};
