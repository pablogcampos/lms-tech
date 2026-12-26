const db=require('./supabase.service');
const evaluations=require('./evaluaciones.service');
const feedback=require('./immersive-feedback.service');
const AppError=require('../utils/AppError');
function check(error){if(error)throw new AppError(error.message||'No se pudo registrar la respuesta',409);}
async function state(user,id,attemptId){
  const evaluation=await evaluations.detail(user,id);
  if(user?.rol?.nombre!=='Estudiante'||evaluation.modalidad!=='Inmersiva')throw new AppError('Evaluación inmersiva no disponible',403);
  const {data:attempt,error}=await db.from('evaluacion_intentos').select('*').eq('id',attemptId).eq('evaluacion_id',id).eq('usuario_id',user.id).maybeSingle();check(error);
  if(!attempt)throw new AppError('Intento no encontrado',404);
  const {data:answers,error:ae}=await db.from('evaluacion_respuestas').select('pregunta_id,opcion_id,opciones_ids,respuesta_texto').eq('intento_id',attemptId);check(ae);
  const feedbacks=attempt.estado!=='EnProgreso'&&evaluation.permitir_retroalimentacion?await feedback.approvedForAnswers(user,id,answers):[];
  return {intento:attempt,respuestas:answers,retroalimentaciones:feedbacks};
}
async function confirm(user,id,attemptId,payload){
  const current=await state(user,id,attemptId);
  if(current.intento.estado!=='EnProgreso')throw new AppError('El intento ya terminó',409);
  const {data,error}=await db.rpc('evaluacion_immersive_confirm',{p_user_id:user.id,p_evaluation_id:Number(id),p_attempt_id:Number(attemptId),p_question_id:Number(payload.pregunta_id),p_option_id:payload.opcion_id?Number(payload.opcion_id):null,p_option_ids:Array.isArray(payload.opciones_ids)?payload.opciones_ids.map(Number):[],p_text:payload.respuesta_texto||null});check(error);
  const evaluation=await evaluations.detail(user,id);
  const immediate=evaluation.retroalimentacion_momento==='Inmediata'&&evaluation.permitir_retroalimentacion;
  const content=immediate&&data.opcion_id?await feedback.approvedFeedback(user,id,data.pregunta_id,data.opcion_id):null;
  return {pregunta_id:data.pregunta_id,confirmada:true,correcta:immediate?data.correcta:null,retroalimentacion:content};
}
async function finish(user,id,attemptId){
  const current=await state(user,id,attemptId);
  const {error}=await db.rpc('evaluacion_immersive_finish',{p_user_id:user.id,p_evaluation_id:Number(id),p_attempt_id:Number(attemptId)});check(error);
  const result=await evaluations.recalculateAttempt(attemptId);
  const evaluation=await evaluations.detail(user,id);
  const feedbacks=evaluation.permitir_retroalimentacion&&evaluation.retroalimentacion_momento==='AlFinal'?await feedback.approvedForAnswers(user,id,current.respuestas):[];
  return {intento:result,retroalimentaciones:feedbacks};
}
module.exports={state,confirm,finish};
