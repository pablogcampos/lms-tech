const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');

(async()=>{
  const html=fs.readFileSync(path.join(__dirname,'../frontend-gas/immersive_evaluation.html'),'utf8');
  const script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script,'Immersive script exists');
  new Function(script);
  const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:900}});
    await page.route('http://localhost/assets/tutor-panda-poses.png',route=>route.fulfill({body:fs.readFileSync(path.join(__dirname,'../frontend-gas/assets/tutor-panda-poses.png')),contentType:'image/png'}));
    await page.setContent(`<base href="http://localhost/"><script>function escapeHtml(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}</script>${html}`);
    await page.evaluate(()=>{
      window.spoken=[];
      window.SpeechSynthesisUtterance=function(text){this.text=text;};
      Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{paused:false,getVoices:()=>[{name:'Latina',lang:'es-MX'},{name:'Perú',lang:'es-PE'}],speak(u){window.spoken.push(u);},cancel(){},pause(){this.paused=true;},resume(){this.paused=false;}}});
      ImmersiveEvaluation.data={evaluacion:{titulo:'Curso',preguntas:[{id:1}],intentos_permitidos:1},intento:{numero_intento:1,estado:'EnProgreso'}};
      ImmersiveEvaluation.feedback={concepto:'Un concepto',mensaje_final:'Idea clave',escenas:[
        {narracion:'Primera explicación.',intencion:'correccion',conceptos_clave:['Diferencia'],elementos:[{tipo:'texto',texto:'Opción elegida'},{tipo:'flecha',texto:'Opción correcta',mencion:'explicación'}],animacion:'deslizar',pose:'explicacion'},
        {narracion:'Segunda aplicación.',intencion:'ejemplo',conceptos_clave:['Aplicación'],elementos:[{tipo:'diagrama',texto:'Inicio → Acción → Resultado'}],animacion:'resaltar',pose:'enfasis'}]};
      ImmersiveEvaluation.root.hidden=false;ImmersiveEvaluation.phase='board';ImmersiveEvaluation.render();
    });
    assert.equal(await page.locator('#ieSceneCaption').textContent(),'Primera explicación.');
    assert.equal(await page.locator('.ie-board-item.visible').count(),2);
    assert.equal(await page.locator('.ie-board-item strong').count(),0);
    await page.waitForFunction(()=>document.querySelector('#ieRetryVoice')?.hidden===false);
    assert.equal(await page.evaluate(()=>window.spoken.length),0,'never use the robotic browser voice');
    assert.equal(await page.locator('#ieVoiceStatus').textContent(),'La voz natural no está disponible. Lee la explicación o reintenta.');
    await page.evaluate(()=>ImmersiveEvaluation.nextScene());
    assert.equal(await page.locator('#ieSceneCaption').textContent(),'Segunda aplicación.');
    assert.equal(await page.locator('.ie-avatar').getAttribute('data-pose'),'enfasis');
    await page.evaluate(()=>ImmersiveEvaluation.replay());
    assert.equal(await page.locator('#ieSceneCaption').textContent(),'Primera explicación.');
    await page.waitForFunction(()=>document.querySelector('#ieRetryVoice')?.hidden===false);
    assert.equal(await page.locator('.ie-board-item.visible').count(),2);
    await page.evaluate(()=>{ImmersiveEvaluation.mute();ImmersiveEvaluation.nextScene();});
    assert.equal(await page.locator('#ieSceneCaption').textContent(),'Segunda aplicación.');
    assert.equal(await page.locator('.ie-board-item.visible').count(),1);
    await page.evaluate(()=>ImmersiveEvaluation.replay());
    await page.waitForTimeout(1000);
    assert.equal(await page.locator('.ie-board-item.visible').count(),2);
    assert.equal(await page.evaluate(()=>window.spoken.length),0);
    assert.equal(await page.locator('.ie-board-item.visible').first().evaluate(el=>getComputedStyle(el).opacity),'1');
    fs.mkdirSync(path.join(__dirname,'../data'),{recursive:true});
    await page.screenshot({path:path.join(__dirname,'../data/immersive-feedback-preview.png')});
    await page.evaluate(async()=>{
      window.EvaluacionesService={feedback:async()=>({items:[{pregunta:'Pregunta piloto',opcion:'Opción elegida',pregunta_orden:1,opcion_orden:1,es_correcta:false,estado:'Aprobada',borrador_pendiente:true,contenido:ImmersiveEvaluation.feedback,historial:[{aprobado_at:'2026-01-01',contenido:{narracion:'Versión anterior'}}]}]})};
      await ImmersiveEvaluation.refreshFeedbackAdmin(10);
    });
    assert.equal(await page.locator('#ie-scenes-0').count(),1);
    assert.match(await page.locator('.ie-admin-card summary').first().textContent(),/borrador pendiente/);
    assert.equal(await page.evaluate(()=>ImmersiveEvaluation.editorContent(0).escenas.length),2);
    await page.evaluate(()=>ImmersiveEvaluation.previewFeedbackItem(0));
    assert.equal(await page.locator('#ieSceneCaption').textContent(),'Primera explicación.');
    await page.evaluate(()=>{
      window.API_URL='';window.ApiService={getToken:()=> 'test-token'};
      window.audioRequests=[];window.audioPlayed=0;window.audioPaused=0;
      window.fetch=async(path,options)=>{window.audioRequests.push({path,method:options.method,body:options.body});return {ok:true,blob:async()=>new Blob([new Uint8Array(2000)],{type:'audio/wav'})};};
      window.Audio=function(){this.duration=2;this.currentTime=0;this.play=()=>{window.audioPlayed++;return Promise.resolve();};this.pause=()=>{window.audioPaused++;};};
      ImmersiveEvaluation.data.evaluacion.id=10;
      ImmersiveEvaluation.muted=false;
      ImmersiveEvaluation.animateBoard();
    });
    await page.waitForFunction(()=>document.querySelector('#ieVoiceStatus')?.textContent==='Voz natural');
    assert.equal(await page.evaluate(()=>window.audioRequests[0].path),'/api/evaluaciones/10/inmersivo/preview-audio');
    assert.equal(await page.evaluate(()=>window.audioRequests[0].method),'POST');
    assert.equal(await page.evaluate(()=>window.audioPlayed),1);
    await page.evaluate(()=>{ImmersiveEvaluation.toggleSpeech();ImmersiveEvaluation.toggleSpeech();ImmersiveEvaluation.audio.currentTime=2;ImmersiveEvaluation.audio.ontimeupdate();});
    assert.equal(await page.locator('.ie-board-item.visible').count(),2);
    await page.evaluate(()=>ImmersiveEvaluation.audio.onended());
    await page.waitForFunction(()=>document.querySelector('#ieSceneCaption')?.textContent==='Segunda aplicación.'&&window.audioPlayed===3);
    await page.evaluate(()=>ImmersiveEvaluation.clean());
    assert.ok(await page.evaluate(()=>window.audioPaused)>=2);
    await page.evaluate(async()=>{
      const content=ImmersiveEvaluation.feedback;
      ImmersiveEvaluation.audioBlobs.clear();window.audioRequests=[];window.audioPlayed=0;
      ImmersiveEvaluation.preview=true;ImmersiveEvaluation.muted=false;
      ImmersiveEvaluation.data={evaluacion:{id:10,titulo:'Evaluación piloto',intentos_permitidos:1,preguntas:[{id:1,orden:1,enunciado:'Pregunta piloto',tipo:'OpcionUnica',opciones:[{id:11,orden:1,texto:'Respuesta',es_correcta:true}]}]},intento:{id:0,numero_intento:1,estado:'EnProgreso'}};
      ImmersiveEvaluation.previewFeedbacks=[{pregunta_orden:1,opcion_orden:1,contenido:content}];
      ImmersiveEvaluation.index=0;ImmersiveEvaluation.phase='question';ImmersiveEvaluation.render();
      document.querySelector('input[name=ieOption]').checked=true;
      await ImmersiveEvaluation.confirm();
    });
    assert.equal(await page.evaluate(()=>ImmersiveEvaluation.phase),'board','the explanation opens directly after the answer');
    assert.equal(await page.getByRole('button',{name:'Ver explicación'}).count(),0);
    await page.waitForFunction(()=>document.querySelector('#ieVoiceStatus')?.textContent==='Voz natural');
    assert.equal(await page.evaluate(()=>window.audioRequests.filter(x=>x.path.endsWith('/preview-audio')&&JSON.parse(x.body).text==='Primera explicación.').length),1,'the prefetched first scene is reused');
    assert.equal(await page.evaluate(()=>window.spoken.length),0);
    assert.ok((await page.locator('.ie-avatar').boundingBox()).width>=300,'the desktop tutor is prominent');
    await page.screenshot({path:path.join(__dirname,'../data/immersive-feedback-desktop.png')});
    await page.setViewportSize({width:390,height:844});
    assert.ok((await page.locator('.ie-avatar').boundingBox()).width>=160,'the mobile tutor remains visible');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'no horizontal mobile overflow');
    await page.screenshot({path:path.join(__dirname,'../data/immersive-feedback-mobile.png')});
    await page.close();
    console.log('Immersive feedback scene, voice, pause, replay UI OK');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
