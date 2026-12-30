const assert=require('node:assert/strict');
process.env.GEMINI_API_KEY='test-only-key';
const voice=require('../src/services/immersive-voice.service');

(async()=>{
  assert.deepEqual(voice.scene({escenas:[{narracion:'Una explicación breve.',intencion:'ejemplo'}]},0),{text:'Una explicación breve.',intention:'ejemplo'});
  assert.throws(()=>voice.scene({escenas:[{narracion:'Hola'}]},1),/Escena no encontrada/);
  const oldFetch=global.fetch;
  let calls=0;
  global.fetch=async(url,options)=>{
    calls++;
    assert.match(url,/\/v1beta\/interactions$/);
    assert.equal(options.headers['x-goog-api-key'],'test-only-key');
    const body=JSON.parse(options.body);
    assert.equal(body.model,'gemini-3.8-flash-tts');
    assert.equal(body.generation_config.speech_config[0].voice,'Sulafat');
    assert.equal(body.response_format.type,'audio');
    assert.match(body.input[0].content[0].annotations[0].style,/cálida/);
    return {ok:true,json:async()=>({steps:[{type:'model_output',content:[{type:'audio',data:Buffer.alloc(2000).toString('base64')}]}]})};
  };
  try {
    const narration={text:'Explicación que se reutiliza.',intention:'felicitacion'};
    const [first,second]=await Promise.all([voice.synthesize(narration),voice.synthesize(narration)]);
    assert.equal(first.audio.length,2000);assert.equal(first.mime,'audio/wav');assert.equal(first,second);
    assert.equal((await voice.synthesize(narration)).audio.length,2000);
    assert.equal(calls,1,'concurrent and repeated requests share one synthesis');
    await voice.synthesize({text:narration.text,intention:'correccion'});
    assert.equal(calls,2,'speaking style has its own cached audio');
    const tried=[];
    global.fetch=async(_url,options)=>{
      const model=JSON.parse(options.body).model;tried.push(model);
      if(model==='gemini-3.8-flash-tts')return {ok:false,status:502};
      return {ok:true,json:async()=>({steps:[{type:'model_output',content:[{type:'audio',data:Buffer.alloc(2000).toString('base64')}]}]})};
    };
    assert.equal((await voice.synthesize({text:'Otra explicación',intention:'ejemplo'})).audio.length,2000);
    assert.deepEqual(tried,['gemini-3.8-flash-tts','gemini-3.8-flash-lite-tts']);
    global.fetch=async()=>({ok:false,status:429});
    await assert.rejects(voice.synthesize({text:'Otra escena',intention:'ejemplo'}),/no está disponible/);
  } finally {global.fetch=oldFetch;}
  const attempts=require('../src/services/immersive-attempt.service');
  const evaluations=require('../src/services/evaluaciones.service');
  const feedback=require('../src/services/immersive-feedback.service');
  const originals=[attempts.state,evaluations.detail,feedback.approvedFeedback,feedback.rows,feedback.approvedForAnswers];
  try {
    attempts.state=async()=>({intento:{estado:'EnProgreso'},respuestas:[{pregunta_id:7,opcion_id:3}]});
    evaluations.detail=async()=>({permitir_retroalimentacion:true,retroalimentacion_momento:'Inmediata'});
    feedback.approvedFeedback=async()=>({escenas:[{narracion:'Narración autorizada.',intencion:'refuerzo'}]});
    assert.deepEqual(await voice.studentScene({id:1},9,11,7,0),{text:'Narración autorizada.',intention:'refuerzo'});
    await assert.rejects(voice.studentScene({id:1},9,11,8,0),/aún no está disponible/);
    evaluations.detail=async()=>({permitir_retroalimentacion:true,retroalimentacion_momento:'AlFinal'});
    await assert.rejects(voice.studentScene({id:1},9,11,7,0),/aún no está disponible/);
    feedback.rows=async()=>({items:[]});
    assert.deepEqual(await voice.previewScene({rol:{nombre:'Administrador'}},9,{text:'Vista previa.',intention:'pregunta'}),{text:'Vista previa.',intention:'pregunta'});
    let firstChoice=null,prewarmCalls=0;
    evaluations.detail=async()=>({permitir_retroalimentacion:true,retroalimentacion_momento:'Inmediata',preguntas:[{id:7,opciones:[{id:1,es_correcta:false},{id:2,es_correcta:true}]}]});
    feedback.approvedForAnswers=async(_user,_id,choices)=>{firstChoice=choices[0].opcion_id;return [{contenido:{escenas:[{narracion:'Narración precalentada.',intencion:'explicacion'}]}}]};
    global.fetch=async()=>{prewarmCalls++;return {ok:true,json:async()=>({steps:[{type:'model_output',content:[{type:'audio',data:Buffer.alloc(2000).toString('base64')}]}]})};};
    await voice.prewarmNext({id:1},9,{intento:{estado:'EnProgreso'},respuestas:[]});
    assert.equal(firstChoice,2,'prewarm prioritizes the correct option');assert.equal(prewarmCalls,1);
  } finally {attempts.state=originals[0];evaluations.detail=originals[1];feedback.approvedFeedback=originals[2];feedback.rows=originals[3];feedback.approvedForAnswers=originals[4];global.fetch=oldFetch;}
  console.log('Immersive voice TTS request, cache, scene validation and failure handling OK');
})().catch(error=>{console.error(error);process.exitCode=1;});
